#!/usr/bin/env python3
# Copyright 2026 Blockchain AI Sentinel contributors
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Backfill wallet risk scores with the corrected v2.1 engine.

The Decimal/scoring fixes can move a wallet from LOW to HIGH. This script is
the safety valve required by the rollout plan:

    python scripts/backfill_wallet_scores.py --dry-run        # default
    python scripts/backfill_wallet_scores.py --apply

Dry-run never writes. Apply writes one RiskAssessment per wallet and updates
``wallets.risk_score = <fresh assessment score>`` using the same service the API
uses. Durable external intelligence lives in ``wallets.intel_risk_score`` and is
never overwritten by a scan.

Run it inside the app container (where the DB and model artifacts are):

    docker exec -it blockchain-ai python /app/scripts/backfill_wallet_scores.py --dry-run
"""

from __future__ import annotations

import argparse
import logging
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[1]
for candidate in (ROOT, ROOT / "backend"):
    if str(candidate) not in sys.path:
        sys.path.insert(0, str(candidate))

from sqlalchemy import or_  # noqa: E402

from app.core.database import SessionLocal  # noqa: E402
from app.models.models import Transaction, Wallet  # noqa: E402
from app.wallet_intelligence import (  # noqa: E402
    BURN_ADDRESSES,
    scan_wallet,
    persist_scan_result,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(message)s",
)
logger = logging.getLogger("backfill")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Score wallets and print the distribution without writing (default).",
    )
    mode.add_argument(
        "--apply",
        action="store_true",
        help="Persist RiskAssessment rows and update wallets.risk_score.",
    )
    parser.add_argument("--limit", type=int, default=100, help="Maximum wallets to process.")
    parser.add_argument(
        "--min-tx",
        type=int,
        default=1,
        help="Only wallets with at least this many transactions.",
    )
    parser.add_argument("--address", type=str, default=None, help="Backfill one address only.")
    parser.add_argument(
        "--chain",
        type=str,
        default="ethereum",
        help="Chain id used for the transaction window.",
    )
    parser.add_argument(
        "--top",
        type=int,
        default=20,
        help="How many top-scoring wallets to print.",
    )
    return parser.parse_args()


def candidate_wallets(session, args: argparse.Namespace) -> List[Wallet]:
    query = session.query(Wallet)
    if args.address:
        query = query.filter(Wallet.address == args.address.lower().strip())
    if args.min_tx > 0:
        query = query.filter(Wallet.total_transactions >= args.min_tx)
    return (
        query.order_by(Wallet.total_transactions.desc().nullslast(), Wallet.risk_score.desc().nullslast())
        .limit(max(1, args.limit))
        .all()
    )


def score_wallet(session, wallet: Wallet, chain: str) -> Dict[str, Any]:
    if wallet.address in BURN_ADDRESSES:
        return {"skipped": True, "reason": "sink address", "tx_count": 0}
    tx_count = (
        session.query(Transaction)
        .filter(
            Transaction.chain_id == chain,
            or_(
                Transaction.from_address == wallet.address,
                Transaction.to_address == wallet.address,
            ),
        )
        .count()
    )
    if tx_count == 0:
        return {"skipped": True, "reason": "no transactions on chain", "tx_count": 0}
    return scan_wallet(
        session,
        wallet.address,
        persist=False,
        force=True,
        chain=chain,
    )


def apply_score(session, wallet: Wallet, payload: Dict[str, Any]) -> None:
    details = {
        **(payload.get("details") or {}),
        "model_health": payload.get("model_health"),
        "engine_actions": payload.get("suggested_actions") or [],
    }
    result = {
        # Use the fresh assessment, never the decision score: the latter can be
        # a retained external verdict and would re-write the same number forever.
        "total_score": payload.get("assessment_score", payload.get("risk_score")),
        "risk_level": payload.get("assessment_level")
        or payload.get("risk_level")
        or payload.get("headline_level"),
        "model": payload.get("model"),
    }
    persist_scan_result(
        session,
        wallet,
        result,
        details,
        confidence=float(payload.get("confidence") or 0.0),
        feature_count=int(payload.get("feature_count") or 0),
    )


def main() -> int:
    args = parse_args()
    apply = bool(args.apply)
    logger.info(
        "BACKFILL_START | mode=%s | limit=%s | min_tx=%s | chain=%s | address=%s",
        "APPLY" if apply else "DRY-RUN",
        args.limit,
        args.min_tx,
        args.chain,
        args.address or "all",
    )
    if apply:
        logger.warning(
            "APPLY mode writes RiskAssessment rows and may raise wallet scores. "
            "Ensure a DB backup exists and the scanner gates are set as intended."
        )

    session = SessionLocal()
    processed = 0
    skipped = 0
    errors = 0
    distribution: Counter[str] = Counter()
    top_rows: List[tuple[float, str, str, float, float]] = []

    try:
        wallets = candidate_wallets(session, args)
        logger.info("Candidates: %s", len(wallets))
        for index, wallet in enumerate(wallets, start=1):
            try:
                payload = score_wallet(session, wallet, args.chain)
                if payload.get("skipped"):
                    skipped += 1
                    continue
                score = float(payload.get("assessment_score") or payload.get("risk_score") or 0.0)
                level = str(payload.get("assessment_level") or payload.get("risk_level") or "LOW")
                model = str(payload.get("model") or "unknown")
                stored = float(wallet.risk_score or 0.0)
                distribution[level] += 1
                top_rows.append((score, wallet.address, level, model, stored))
                processed += 1

                if apply:
                    apply_score(session, wallet, payload)

                if index % 25 == 0:
                    logger.info("Progress %s/%s (skipped=%s errors=%s)", index, len(wallets), skipped, errors)
            except Exception as exc:  # keep going; one bad wallet must not stop the batch
                errors += 1
                session.rollback()
                logger.error("BACKFILL_WALLET_FAILED | %s | %s", wallet.address, exc)

        top_rows.sort(key=lambda row: row[0], reverse=True)
        print("\n=== SCORE DISTRIBUTION ===")
        for level in ("CRITICAL", "HIGH", "MEDIUM", "LOW"):
            print(f"{level:9s} {distribution.get(level, 0):6d}")

        print(f"\n=== TOP {min(args.top, len(top_rows))} WALLETS ===")
        print(f"{'score':>7}  {'level':9s} {'stored':>7}  {'model':22s} address")
        for score, address, level, model, stored in top_rows[: args.top]:
            print(f"{score:7.2f}  {level:9s} {stored:7.2f}  {model:22s} {address}")

        print("\n=== SUMMARY ===")
        print(f"mode       : {'APPLY' if apply else 'DRY-RUN'}")
        print(f"processed  : {processed}")
        print(f"skipped    : {skipped}")
        print(f"errors     : {errors}")
        print(f"high+      : {distribution.get('HIGH', 0) + distribution.get('CRITICAL', 0)}")
        if not apply:
            print("\nNo rows were written. Re-run with --apply after reviewing this distribution.")

        return 0 if errors == 0 else 1
    finally:
        session.close()


if __name__ == "__main__":
    raise SystemExit(main())