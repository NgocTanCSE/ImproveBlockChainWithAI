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

"""Verify a compliance evidence export (JSON) independently of the backend.

The export contract is documented in
``backend/app/phase4_reporting.py::compliance_export``:

* ``rows`` is sorted by ``tx_hash`` ascending.
* ``row_hashes[i] = sha256(canonical_json(rows[i]))``
* ``file_hash   = sha256(canonical_json(rows))`` -- rows only, never chain_head.
* ``signature   = HMAC-SHA256(AUDIT_SIGNING_KEY, file_hash)`` when a key exists.

``canonical_json`` is ``json.dumps(value, sort_keys=True, separators=(",", ":"),
default=str)`` encoded as UTF-8.

Usage::

    backend/.venv_verify/bin/python scripts/verify_export.py evidence.json
    AUDIT_SIGNING_KEY=... backend/.venv_verify/bin/python scripts/verify_export.py evidence.json

Exit code 0 = every check passed, 1 = a mismatch, 2 = bad input.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import sys
from typing import Any

CANONICAL_SEPARATORS = (",", ":")


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=CANONICAL_SEPARATORS, default=str)


def sha256_hex(value: Any) -> str:
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def unwrap_envelope(document: dict[str, Any]) -> dict[str, Any]:
    """Accept either the bare export payload or the ``api_success`` envelope."""
    data = document.get("data")
    if isinstance(data, dict) and "rows" in data and "file_hash" in data:
        return data
    return document


def verify_export(
    document: dict[str, Any],
    signing_key: str | None = None,
) -> dict[str, Any]:
    payload = unwrap_envelope(document)
    rows = payload.get("rows")
    row_hashes = payload.get("row_hashes")
    file_hash = payload.get("file_hash")

    if not isinstance(rows, list) or not isinstance(row_hashes, list):
        return {"valid": False, "reason": "rows/row_hashes missing or not lists"}
    if len(rows) != len(row_hashes):
        return {
            "valid": False,
            "reason": "row_hashes length does not match rows",
            "rows": len(rows),
            "row_hashes": len(row_hashes),
        }
    if not isinstance(file_hash, str):
        return {"valid": False, "reason": "file_hash missing"}

    for index, (row, stored) in enumerate(zip(rows, row_hashes)):
        computed = sha256_hex(row)
        if not hmac.compare_digest(computed, str(stored)):
            return {
                "valid": False,
                "reason": "row_hash_mismatch",
                "row_index": index,
                "expected": computed,
                "stored": stored,
            }

    computed_file_hash = sha256_hex(rows)
    if not hmac.compare_digest(computed_file_hash, file_hash):
        return {
            "valid": False,
            "reason": "file_hash_mismatch",
            "expected": computed_file_hash,
            "stored": file_hash,
        }

    sorted_by_tx_hash = [row.get("tx_hash") for row in rows] == sorted(
        row.get("tx_hash") for row in rows
    )
    if not sorted_by_tx_hash:
        return {"valid": False, "reason": "rows_not_sorted_by_tx_hash"}

    signature = payload.get("signature")
    signature_valid: bool | None = None
    if signing_key:
        if not signature:
            return {"valid": False, "reason": "signature_required_but_missing"}
        expected_signature = hmac.new(
            signing_key.encode("utf-8"), file_hash.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        signature_valid = hmac.compare_digest(expected_signature, str(signature))
        if not signature_valid:
            return {"valid": False, "reason": "signature_mismatch"}

    return {
        "valid": True,
        "rows": len(rows),
        "file_hash": file_hash,
        "signature_verified": signature_valid,
        "reason": None,
    }


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 1:
        print("usage: verify_export.py <export.json>", file=sys.stderr)
        return 2
    try:
        with open(args[0], "r", encoding="utf-8") as handle:
            document = json.load(handle)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"cannot read export: {exc}", file=sys.stderr)
        return 2
    if not isinstance(document, dict):
        print("export must be a JSON object", file=sys.stderr)
        return 2

    result = verify_export(document, os.getenv("AUDIT_SIGNING_KEY") or None)
    print(json.dumps(result, indent=2))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
