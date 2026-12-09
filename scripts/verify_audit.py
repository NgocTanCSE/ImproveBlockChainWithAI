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

"""Verify the audit hash chain on a live database, independently of the API.

This tool deliberately does NOT reimplement the hashing rules: it imports
``app.audit`` (the same module the writer uses) so a drift between writer and
verifier is impossible. It only does its own DB read and its own traversal, so an
attacker who edited rows through the API cannot also control how they are read
back.

Usage:
    DATABASE_URL=... PYTHONPATH=backend:. backend/.venv_verify/bin/python scripts/verify_audit.py

Exit codes: 0 valid, 1 broken chain, 2 usage error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from sqlalchemy import create_engine, text  # noqa: E402

from app.audit import build_payload, compute_hash, compute_signature, verify_audit_chain  # noqa: E402


def verify_rows(rows: list[dict], signing_key: str | None) -> dict:
    """Walk rows oldest-first and recompute every link."""
    prev_hash: str | None = None
    expected_seq = 1
    checked = 0

    for row in rows:
        seq = int(row.get("seq") or 0)
        payload = build_payload(
            action_type=row.get("action_type"),
            entity_type=row.get("entity_type"),
            entity_id=str(row["entity_id"]) if row.get("entity_id") else None,
            user_identifier=row.get("user_identifier"),
            actor_id=str(row["actor_id"]) if row.get("actor_id") else None,
            actor_role=row.get("actor_role"),
            ip_address=str(row["ip_address"]) if row.get("ip_address") else None,
            details=row.get("details") or {},
        )
        expected_hash = compute_hash(prev_hash, seq, payload)

        if seq != expected_seq or (row.get("prev_hash") or None) != prev_hash:
            return {
                "valid": False,
                "checked": checked,
                "first_broken_seq": seq,
                "head_hash": prev_hash,
                "reason": "sequence_or_prev_hash_mismatch",
            }
        if (row.get("hash") or None) != expected_hash:
            return {
                "valid": False,
                "checked": checked,
                "first_broken_seq": seq,
                "head_hash": prev_hash,
                "reason": "hash_mismatch",
            }
        if signing_key:
            stored = row.get("signature")
            expected_signature = compute_signature(prev_hash, seq, payload)
            if expected_signature is not None and stored is not None:
                import hmac as _hmac

                if not _hmac.compare_digest(stored, expected_signature):
                    return {
                        "valid": False,
                        "checked": checked,
                        "first_broken_seq": seq,
                        "head_hash": prev_hash,
                        "reason": "signature_mismatch",
                    }
        prev_hash = expected_hash
        checked += 1
        expected_seq += 1

    return {
        "valid": True,
        "checked": checked,
        "first_broken_seq": None,
        "head_hash": prev_hash,
        "reason": None,
    }


def _read_rows(engine) -> list[dict]:
    with engine.connect() as connection:
        return [
            dict(result)
            for result in connection.execute(
                text(
                    """
                    SELECT seq, action_type, entity_type, entity_id, user_identifier,
                           ip_address, details, timestamp, prev_hash, hash, signature,
                           actor_id, actor_role
                    FROM audit_logs
                    ORDER BY seq ASC NULLS LAST, timestamp ASC
                    """
                )
            ).mappings()
        ]


def main() -> int:
    database_url = os.getenv("DATABASE_URL", "")
    if not database_url:
        print("DATABASE_URL is required", file=sys.stderr)
        return 2

    signing_key = os.getenv("AUDIT_SIGNING_KEY") or None
    engine = create_engine(database_url)
    rows = _read_rows(engine)

    standalone = verify_rows(rows, signing_key)
    print(json.dumps(standalone, indent=2, default=str))
    if not standalone["valid"]:
        return 1

    # Second opinion: the application's own verifier over the same rows.
    from sqlalchemy.orm import Session

    with Session(engine) as session:
        in_app = verify_audit_chain(session)
    if not in_app.get("valid"):
        print(
            "app verify_audit_chain disagrees with the standalone walk",
            json.dumps(in_app, default=str),
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
