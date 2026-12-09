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

"""Contract tests for the compliance evidence export verifier.

The backend computes ``file_hash`` over ``rows`` only and ``row_hashes`` per row.
These tests pin that contract with an independent implementation, so a change in
the export format breaks them without needing a live database.
"""

from __future__ import annotations

import hashlib
import hmac
import json

import pytest

from scripts.verify_export import canonical_json, sha256_hex, verify_export

ROWS = [
    {
        "tx_hash": "0x" + "a" * 64,
        "case_status": "FRAUD",
        "risk_score": 0.92,
        "assigned_to": None,
        "decided_by": None,
        "updated_at": "2026-12-02T10:00:00+00:00",
    },
    {
        "tx_hash": "0x" + "b" * 64,
        "case_status": "PENDING",
        "risk_score": None,
        "assigned_to": None,
        "decided_by": None,
        "updated_at": "2026-12-02T11:00:00+00:00",
    },
]


def _payload(**overrides):
    row_hashes = [sha256_hex(row) for row in ROWS]
    payload = {
        "generated_at": "2026-12-02T12:00:00+00:00",
        "format": "evidence",
        "chain_head": {"seq": 7, "hash": "f" * 64},
        "chain_valid": True,
        "rows": ROWS,
        "row_hashes": row_hashes,
        "file_hash": sha256_hex(ROWS),
        "signature": None,
        "disclaimer": "Synthetic dataset: not for regulatory decisions.",
    }
    payload.update(overrides)
    return payload


def test_file_hash_covers_rows_only_and_not_chain_head():
    payload = _payload()
    expected = hashlib.sha256(
        json.dumps(ROWS, sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()

    assert payload["file_hash"] == expected
    # Folding chain_head in (the old bug) must not reproduce file_hash.
    folded = hashlib.sha256(
        canonical_json({"rows": ROWS, "chain_head": payload["chain_head"]}).encode()
    ).hexdigest()
    assert folded != payload["file_hash"]

    assert verify_export(payload)["valid"] is True


def test_each_row_hash_matches_canonical_row():
    payload = _payload()
    for row, stored in zip(payload["rows"], payload["row_hashes"]):
        assert stored == hashlib.sha256(canonical_json(row).encode()).hexdigest()


def test_verify_export_detects_tampered_row():
    payload = _payload()
    payload["rows"][0]["case_status"] = "DISMISSED"
    result = verify_export(payload)
    assert result["valid"] is False
    assert result["reason"] == "row_hash_mismatch"


def test_verify_export_detects_tampered_file_hash():
    payload = _payload()
    payload["file_hash"] = "0" * 64
    assert verify_export(payload)["valid"] is False


def test_verify_export_accepts_api_envelope():
    assert verify_export({"status": "success", "data": _payload()})["valid"] is True


def test_verify_export_checks_signature_when_key_present():
    key = "test-signing-key"
    file_hash = sha256_hex(ROWS)
    signature = hmac.new(key.encode(), file_hash.encode(), hashlib.sha256).hexdigest()

    payload = _payload(file_hash=file_hash, signature=signature)
    assert verify_export(payload, signing_key=key)["signature_verified"] is True

    tampered = _payload(file_hash=file_hash, signature="0" * 64)
    result = verify_export(tampered, signing_key=key)
    assert result["valid"] is False
    assert result["reason"] == "signature_mismatch"
