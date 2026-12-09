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

"""Import wallet fixtures from CSV or JSON (test/demo only).

CSV headers: address,label,entity_type,risk_score,risk_category,account_status,is_blacklisted,notes
JSON: either a list or {"wallets": [...]}. Existing addresses are updated;
unknown fields are ignored and every address/score is validated before write.

Usage:
    PYTHONPATH=backend DATABASE_URL=... python scripts/import_wallets.py \
        --file wallets.csv --scenario-id manual-import
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

ADDRESS_RE = re.compile(r"^0x[a-f0-9]{40}$")
STATUSES = {"active", "suspended", "frozen", "under_review"}


def _normalize(row: dict, index: int) -> dict:
    address = str(row.get("address") or "").strip().lower()
    if not ADDRESS_RE.match(address):
        raise ValueError(f"row {index}: invalid address {address!r}")
    try:
        score = float(row.get("risk_score") or 0.0)
    except (TypeError, ValueError) as error:
        raise ValueError(f"row {index}: invalid risk_score") from error
    if not 0.0 <= score <= 100.0:
        raise ValueError(f"row {index}: risk_score must be 0..100")
    status = str(row.get("account_status") or "active").strip().lower()
    if status not in STATUSES:
        raise ValueError(f"row {index}: invalid account_status {status!r}")
    blacklisted = row.get("is_blacklisted")
    if isinstance(blacklisted, str):
        blacklisted = blacklisted.strip().lower() in {"1", "true", "yes", "y"}
    return {
        "address": address,
        "label": (str(row.get("label")).strip() if row.get("label") else None),
        "entity_type": str(row.get("entity_type") or "Unknown").strip(),
        "risk_score": score,
        "risk_category": (
            str(row.get("risk_category")).strip() if row.get("risk_category") else None
        ),
        "account_status": status,
        "is_blacklisted": bool(blacklisted),
        "notes": (str(row.get("notes")).strip() if row.get("notes") else None),
    }


def _read(path: Path) -> list[dict]:
    if path.suffix.lower() == ".csv":
        with path.open(newline="", encoding="utf-8") as handle:
            return list(csv.DictReader(handle))
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        data = data.get("wallets") or []
    if not isinstance(data, list):
        raise ValueError("JSON must be a list or {\"wallets\": [...]}")
    return data


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", required=True, type=Path)
    parser.add_argument("--scenario-id", default=None)
    args = parser.parse_args()

    try:
        rows = [_normalize(row, index) for index, row in enumerate(_read(args.file))]
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    from app.core.database import SessionLocal, ensure_schema
    from app.models.models import Wallet

    ensure_schema()
    session = SessionLocal()
    created = 0
    updated = 0
    try:
        for row in rows:
            wallet = session.query(Wallet).filter(Wallet.address == row["address"]).first()
            if wallet is None:
                wallet = Wallet(address=row["address"])
                session.add(wallet)
                created += 1
            else:
                updated += 1
            for field, value in row.items():
                if field != "address":
                    setattr(wallet, field, value)
            if args.scenario_id:
                wallet.scenario_id = args.scenario_id
        session.commit()
    finally:
        session.close()

    print(
        json.dumps(
            {
                "file": str(args.file),
                "rows": len(rows),
                "created": created,
                "updated": updated,
                "scenario_id": args.scenario_id,
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
