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

"""Synthetic load/endurance test for the wallet engine.

Seeds a deterministic wallet/transaction universe under a `scenario_id`, then
samples real scans to measure latency and errors. Synthetic data only.

Usage:
    PYTHONPATH=backend:. python scripts/load_engine.py --wallets 10000 --tx-per-wallet 10
    PYTHONPATH=backend:. python scripts/load_engine.py --wallets 100000 --tx-per-wallet 10 --scan-sample 50
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import resource
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT))

from sqlalchemy import text  # noqa: E402


def _address(scenario: str, index: int) -> str:
    digest = hashlib.sha256(f"{scenario}:{index}".encode("utf-8")).hexdigest()
    return "0x" + digest[:40]


def _tx_hash(scenario: str, index: int) -> str:
    return "0x" + hashlib.sha256(f"{scenario}:tx:{index}".encode("utf-8")).hexdigest()


def _percentile(values: List[float], fraction: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(fraction * len(ordered)) - 1))
    return round(ordered[index], 2)


def seed(session, *, scenario: str, wallets: int, tx_per_wallet: int) -> Dict[str, Any]:
    from app.models.models import Transaction, Wallet

    started = time.perf_counter()
    rng = random.Random(42)
    addresses = [_address(scenario, index) for index in range(wallets)]
    now = datetime.now(timezone.utc)

    wallet_rows = [
        {
            "id": uuid.uuid4(),
            "address": address,
            "label": f"Load wallet {index}",
            "entity_type": "Load Test",
            "risk_score": round(rng.uniform(0.0, 100.0), 1),
            "account_status": "active",
            "scenario_id": scenario,
            "chain_id": "ethereum",
        }
        for index, address in enumerate(addresses)
    ]
    session.bulk_insert_mappings(Wallet, wallet_rows)
    session.commit()
    wallet_ms = int((time.perf_counter() - started) * 1000)

    tx_started = time.perf_counter()
    tx_rows: List[Dict[str, Any]] = []
    created = 0
    for index in range(wallets * tx_per_wallet):
        source = addresses[rng.randrange(wallets)]
        target = addresses[rng.randrange(wallets)]
        if source == target:
            target = addresses[(addresses.index(source) + 1) % wallets]
        value = Decimal(str(round(rng.uniform(0.001, 25.0), 6))) * Decimal(10**18)
        tx_rows.append(
            {
                "id": uuid.uuid4(),
                "tx_hash": _tx_hash(scenario, index),
                "from_address": source,
                "to_address": target,
                "value": int(value),
                "timestamp": now - timedelta(seconds=index),
                "status": 1,
                "chain_id": "ethereum",
                "scenario_id": scenario,
                "case_status": "PENDING",
            }
        )
        if len(tx_rows) >= 5000:
            session.bulk_insert_mappings(Transaction, tx_rows)
            session.commit()
            created += len(tx_rows)
            tx_rows = []
    if tx_rows:
        session.bulk_insert_mappings(Transaction, tx_rows)
        session.commit()
        created += len(tx_rows)

    return {
        "scenario_id": scenario,
        "wallet_count": wallets,
        "transaction_count": created,
        "wallet_seed_ms": wallet_ms,
        "transaction_seed_ms": int((time.perf_counter() - tx_started) * 1000),
        "total_seed_ms": int((time.perf_counter() - started) * 1000),
    }


def scan_sample(session, *, scenario: str, sample: int) -> Dict[str, Any]:
    from app.models.models import Wallet
    from app.wallet_intelligence import scan_wallet

    addresses = [
        row.address
        for row in session.query(Wallet.address)
        .filter(Wallet.scenario_id == scenario)
        .limit(sample)
        .all()
    ]
    latencies: List[float] = []
    errors: List[str] = []
    for address in addresses:
        started = time.perf_counter()
        try:
            scan_wallet(
                session,
                address,
                persist=True,
                force=True,
                tx_limit=50,
                window_days=365,
            )
        except Exception as error:  # noqa: BLE001
            errors.append(f"{address}: {error}")
        latencies.append((time.perf_counter() - started) * 1000)

    return {
        "sample": len(addresses),
        "errors": len(errors),
        "error_rate": round(len(errors) / len(addresses), 4) if addresses else 0.0,
        "latency_ms": {
            "p50": _percentile(latencies, 0.50),
            "p95": _percentile(latencies, 0.95),
            "p99": _percentile(latencies, 0.99),
            "max": round(max(latencies), 2) if latencies else 0.0,
        },
        "error_samples": errors[:5],
    }


def ingestion_section(session, *, limit: int = 200) -> Dict[str, Any]:
    """Pipeline processing latency and chain-follow lag, measured separately.

    The scan numbers above answer "how fast does the engine score a wallet".
    This answers two different questions: how long the ingester spends turning a
    block into rows, and how far behind the chain head the index currently is.
    """
    from app.coverage_report import ingestion_lag_report

    lag = ingestion_lag_report(session, limit=limit)
    return {
        "processing": lag["processing"],
        "lag": {
            "chain_reachable": lag["chain_reachable"],
            "chain_head_block": lag["chain_head_block"],
            "indexed_head_block": lag["indexed_head_block"],
            "cursor_source": lag["cursor_source"],
            "lag_blocks": lag["lag_blocks"],
            "lag_seconds": lag["lag_seconds"],
            "comparable": lag["comparable"],
            "verdict": lag["verdict"],
        },
    }


def db_size_bytes(session) -> int:
    try:
        return int(session.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0)
    except Exception:
        return 0


def cleanup(session, scenario: str) -> Dict[str, int]:
    from app.scenario_loader import reset_scenario

    return reset_scenario(session, scenario)


def _fmt(value: Any, suffix: str = "") -> str:
    if value is None:
        return "not measured"
    if isinstance(value, float):
        return f"{value:,.2f}{suffix}"
    return f"{value:,}{suffix}"


def markdown(report: Dict[str, Any]) -> str:
    seed_info = report["seed"]
    scan_info = report["scan"]
    ingestion = report.get("ingestion") or {}
    processing = ingestion.get("processing") or {}
    lag = ingestion.get("lag") or {}
    lines = [
        "# Sentinel load test",
        "",
        f"- Generated: {report['generated_at']}",
        f"- Scenario: `{seed_info['scenario_id']}`",
        f"- Wallets: {seed_info['wallet_count']:,}",
        f"- Transactions: {seed_info['transaction_count']:,}",
        f"- DB size: {report['db_size_mb']:.1f} MB",
        f"- Peak RSS: {report['peak_rss_mb']:.1f} MB",
        "",
        "## Seed",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Seed total | {seed_info['total_seed_ms']:,} ms |",
        f"| Wallet seed | {seed_info['wallet_seed_ms']:,} ms |",
        f"| Transaction seed | {seed_info['transaction_seed_ms']:,} ms |",
        "",
        "## Scan latency",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Scan sample | {scan_info['sample']} |",
        f"| p50 | {scan_info['latency_ms']['p50']} ms |",
        f"| p95 | {scan_info['latency_ms']['p95']} ms |",
        f"| p99 | {scan_info['latency_ms']['p99']} ms |",
        f"| Error rate | {scan_info['error_rate']} |",
        "",
        "## Ingestion",
        "",
        "Processing latency is the ingester's own block-to-rows time. Lag is how far",
        "the index trails the chain head — a different measurement, reported apart.",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Pipeline samples | {_fmt(processing.get('samples'))} |",
        f"| Ingest p50 | {_fmt(processing.get('ingest_p50_ms'), ' ms')} |",
        f"| Ingest p95 | {_fmt(processing.get('ingest_p95_ms'), ' ms')} |",
        f"| Decode p50 | {_fmt(processing.get('decode_p50_ms'), ' ms')} |",
        f"| Decode p95 | {_fmt(processing.get('decode_p95_ms'), ' ms')} |",
        f"| Chain head | {_fmt(lag.get('chain_head_block'))} |",
        f"| Indexed head | {_fmt(lag.get('indexed_head_block'))} |",
        f"| Cursor source | {lag.get('cursor_source') or 'none'} |",
        f"| Lag (blocks) | {_fmt(lag.get('lag_blocks'))} |",
        f"| Lag (seconds) | {_fmt(lag.get('lag_seconds'))} |",
        f"| Chain reachable | {lag.get('chain_reachable')} |",
        f"| Lag comparable | {lag.get('comparable')} |",
        f"| Lag verdict | {lag.get('verdict') or 'not measured'} |",
        "",
        "Synthetic fixtures; not production AML evidence.",
        "",
        f"Verdict: **{report['verdict']}**",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wallets", type=int, default=10000)
    parser.add_argument("--tx-per-wallet", type=int, default=10)
    parser.add_argument("--scan-sample", type=int, default=50)
    parser.add_argument("--scenario-id", default=None)
    parser.add_argument("--max-error-rate", type=float, default=0.05)
    parser.add_argument("--max-p95-ms", type=float, default=5000.0)
    parser.add_argument("--cleanup", action="store_true")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "docs" / "reports")
    args = parser.parse_args()

    scenario = args.scenario_id or datetime.now(timezone.utc).strftime("load-%Y%m%dT%H%M%SZ")
    from app.core.database import SessionLocal, ensure_schema

    ensure_schema()
    session = SessionLocal()
    try:
        seed_info = seed(
            session,
            scenario=scenario,
            wallets=args.wallets,
            tx_per_wallet=args.tx_per_wallet,
        )
        scan_info = scan_sample(session, scenario=scenario, sample=args.scan_sample)
        size_mb = db_size_bytes(session) / (1024 * 1024)
        peak_rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
        ingestion_info = ingestion_section(session)
        cleanup_info = cleanup(session, scenario) if args.cleanup else None
    finally:
        session.close()

    failed = (
        scan_info["error_rate"] > args.max_error_rate
        or scan_info["latency_ms"]["p95"] > args.max_p95_ms
    )
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "seed": seed_info,
        "scan": scan_info,
        "ingestion": ingestion_info,
        "db_size_mb": round(size_mb, 1),
        "peak_rss_mb": round(peak_rss_mb, 1),
        "cleanup": cleanup_info,
        "thresholds": {
            "max_error_rate": args.max_error_rate,
            "max_p95_ms": args.max_p95_ms,
        },
        "verdict": "PASS" if not failed else "FAIL",
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    json_path = args.output_dir / f"load-{stamp}.json"
    md_path = args.output_dir / f"load-{stamp}.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(markdown(report), encoding="utf-8")
    print(json.dumps(report, indent=2))
    print(f"JSON: {json_path}")
    print(f"MD:   {md_path}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
