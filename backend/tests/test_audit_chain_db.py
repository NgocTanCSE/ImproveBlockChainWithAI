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

"""Audit trail is hash-chained, append-only and records the token actor."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

from .conftest import auth_headers, make_user


def test_audit_rows_chain_and_verify(client, db, cleanup):
    from app.audit import append_audit, verify_audit_chain

    admin = make_user(db, "admin")
    for index in range(3):
        append_audit(
            db,
            action_type="TEST_ACTION",
            entity_type="wallet",
            actor=admin,
            details={"index": index},
        )
    db.commit()

    result = verify_audit_chain(db)
    assert result["valid"] is True
    assert result["checked"] >= 3
    assert result["head_hash"]


def test_audit_actor_comes_from_token_not_payload(client, db, cleanup):
    from app.models.models import AuditLog, Wallet

    admin = make_user(db, "admin")
    wallet = Wallet(address="0x" + "4" * 40, account_status="active")
    db.add(wallet)
    db.commit()

    response = client.put(
        f"/wallet/{'0x' + '4' * 40}/status",
        json={"status": "suspended", "reason": "test", "admin_id": "mallory"},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200

    row = (
        db.query(AuditLog)
        .filter(AuditLog.action_type == "WALLET_STATUS_CHANGE")
        .order_by(AuditLog.seq.desc())
        .first()
    )
    assert row is not None
    assert row.user_identifier == admin.username
    assert row.actor_id == admin.id
    assert row.user_identifier != "mallory"


def test_audit_table_rejects_update_and_delete(client, db, cleanup):
    from app.audit import append_audit

    admin = make_user(db, "admin")
    append_audit(db, action_type="IMMUTABLE", entity_type="wallet", actor=admin, details={})
    db.commit()

    with pytest.raises((DBAPIError, IntegrityError)):
        db.execute(text("UPDATE audit_logs SET action_type = 'TAMPERED' WHERE action_type = 'IMMUTABLE'"))
        db.commit()
    db.rollback()

    with pytest.raises((DBAPIError, IntegrityError)):
        db.execute(text("DELETE FROM audit_logs WHERE action_type = 'IMMUTABLE'"))
        db.commit()
    db.rollback()


def test_verify_endpoint_reports_chain(client, db, cleanup):
    from app.audit import append_audit

    admin = make_user(db, "admin")
    append_audit(db, action_type="VERIFY_ME", entity_type="wallet", actor=admin, details={})
    db.commit()

    response = client.get("/ops/system/audit/verify", headers=auth_headers(admin))
    assert response.status_code == 200
    body = response.json()
    payload = body.get("data", body)
    assert payload["valid"] is True
    assert payload["checked"] >= 1
