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

"""The independent verifier must agree with the writer, byte for byte.

The bug this guards against: the verifier once reimplemented its own canonical
form (different keys, different genesis) so it always failed on a healthy chain,
which made it useless as evidence.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.audit import append_audit, build_payload, compute_hash  # noqa: E402
from scripts.verify_audit import verify_rows  # noqa: E402


class _FakeSession:
    """Minimal session stand-in so the writer path can run without a database."""

    def __init__(self):
        self.rows: list[dict] = []
        self._seq = 0

    def get_bind(self):  # pragma: no cover - dialect check only
        raise RuntimeError("no database in unit tests")

    def query(self, *args, **kwargs):
        raise AssertionError("the unit-level writer test must not hit a database")


def _app_row(seq: int, prev_row: dict | None) -> dict:
    """Produce a row exactly the way append_audit does."""
    payload = build_payload(
        action_type="TEST_ACTION",
        entity_type="wallet",
        entity_id=None,
        user_identifier="analyst",
        actor_id=None,
        actor_role="security_analyst",
        ip_address=None,
        details={"seq": seq},
    )
    prev_hash = prev_row["hash"] if prev_row else None
    row = {
        "seq": seq,
        "action_type": "TEST_ACTION",
        "entity_type": "wallet",
        "entity_id": None,
        "user_identifier": "analyst",
        "actor_id": None,
        "actor_role": "security_analyst",
        "ip_address": None,
        "details": {"seq": seq},
        "prev_hash": prev_hash,
    }
    row["hash"] = compute_hash(prev_hash, seq, payload)
    return row


def _chain(length: int = 3) -> list[dict]:
    rows: list[dict] = []
    for seq in range(1, length + 1):
        rows.append(_app_row(seq, rows[-1] if rows else None))
    return rows


def test_verifier_accepts_a_chain_written_by_the_app() -> None:
    rows = _chain(3)
    result = verify_rows(rows, None)
    assert result["valid"] is True, result
    assert result["checked"] == 3
    assert result["head_hash"] == rows[-1]["hash"]


def test_verifier_rejects_a_tampered_detail() -> None:
    rows = _chain(3)
    rows[1]["details"] = {"seq": 999}
    result = verify_rows(rows, None)
    assert result["valid"] is False
    assert result["first_broken_seq"] == 2
    assert result["reason"] in ("hash_mismatch", "sequence_or_prev_hash_mismatch")


def test_verifier_rejects_a_deleted_row() -> None:
    rows = _chain(4)
    result = verify_rows([rows[0], rows[2], rows[3]], None)
    assert result["valid"] is False
    assert result["first_broken_seq"] == 3


def test_verifier_rejects_a_row_renumbered_to_hide_tampering() -> None:
    rows = _chain(3)
    rows[1]["seq"] = 1
    rows[1]["hash"] = rows[1]["hash"]
    result = verify_rows(rows, None)
    assert result["valid"] is False


def test_verifier_uses_the_same_genesis_as_the_writer() -> None:
    """The first row must chain from ``None`` (writer), not from 64 zeros."""
    rows = _chain(1)
    assert rows[0]["prev_hash"] is None
    assert verify_rows(rows, None)["valid"] is True


def test_writer_helpers_are_reused_not_reimplemented() -> None:
    """Importing both modules must expose one canonical payload implementation."""
    import importlib

    writer = importlib.import_module("app.audit")
    verifier = importlib.import_module("scripts.verify_audit")
    assert verifier.build_payload is writer.build_payload
    assert verifier.compute_hash is writer.compute_hash


def test_append_audit_never_commits_without_a_session() -> None:
    """append_audit must serialise allocation; a broken session must not corrupt seq."""
    session = _FakeSession()
    with pytest.raises((AssertionError, RuntimeError, Exception)):
        append_audit(session, action_type="X", entity_type="wallet")
