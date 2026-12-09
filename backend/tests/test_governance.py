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

"""Four-eyes control, retention, evidence export and diagnostics archiving."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from .conftest import auth_headers, make_user


@pytest.fixture()
def flagged_case(db, cleanup):
    from app.models.models import Transaction

    tx = Transaction(
        tx_hash="0x" + "c" * 64,
        from_address="0x" + "7" * 40,
        to_address="0x" + "8" * 40,
        value=Decimal(5 * 10**18),
        status=1,
        case_status="PENDING",
        normalized_risk_score=Decimal("0.92"),
        is_flagged=True,
        flag_reason="test",
    )
    db.add(tx)
    db.commit()
    return tx.tx_hash


def test_confirm_fraud_requires_a_second_person(client, db, flagged_case):
    from app.models.models import Transaction, User

    requester = make_user(db, "admin")
    reviewer = make_user(db, "admin")

    requested = client.post(
        f"/cases/{flagged_case}/action",
        json={"action": "CONFIRM_FRAUD", "note": "looks fraudulent"},
        headers=auth_headers(requester),
    )
    assert requested.status_code == 202

    db.expire_all()
    tx = db.query(Transaction).filter(Transaction.tx_hash == flagged_case).one()
    assert tx.case_status == "PENDING", "state must not change before approval"

    self_approve = client.post(
        f"/cases/{flagged_case}/approve",
        json={"note": "self approve"},
        headers=auth_headers(requester),
    )
    assert self_approve.status_code == 403

    approved = client.post(
        f"/cases/{flagged_case}/approve",
        json={"note": "independent review"},
        headers=auth_headers(reviewer),
    )
    assert approved.status_code == 200

    db.expire_all()
    tx = db.query(Transaction).filter(Transaction.tx_hash == flagged_case).one()
    assert tx.case_status == "FRAUD"
    assert tx.decided_by == reviewer.id

    duplicate = client.post(
        f"/cases/{flagged_case}/approve",
        json={"note": "again"},
        headers=auth_headers(reviewer),
    )
    assert duplicate.status_code in (404, 409)


def test_audit_records_both_people(client, db, flagged_case):
    from app.models.models import AuditLog

    requester = make_user(db, "admin")
    reviewer = make_user(db, "admin")

    client.post(
        f"/cases/{flagged_case}/action",
        json={"action": "CONFIRM_FRAUD"},
        headers=auth_headers(requester),
    )
    client.post(
        f"/cases/{flagged_case}/approve",
        json={},
        headers=auth_headers(reviewer),
    )

    actors = {
        row.actor_id
        for row in db.query(AuditLog)
        .filter(AuditLog.action_type.in_(["CASE_CONFIRM_FRAUD_REQUEST", "CASE_CONFIRM_FRAUD"]))
        .all()
    }
    assert requester.id in actors
    assert reviewer.id in actors


def test_retention_keeps_recent_and_prunes_expired(client, db, cleanup):
    from app.models.models import RiskAssessment, Wallet
    from app.wallet_intelligence import _prune_assessment_history

    wallet = Wallet(address="0x" + "9" * 40, risk_score=10.0)
    db.add(wallet)
    db.commit()

    now = datetime.now(timezone.utc)
    db.add_all(
        [
            RiskAssessment(wallet_id=wallet.id, score=10, risk_level="LOW", assessed_at=now - timedelta(days=1)),
            RiskAssessment(wallet_id=wallet.id, score=90, risk_level="HIGH", assessed_at=now - timedelta(days=2000)),
        ]
    )
    db.commit()

    deleted = _prune_assessment_history(db, wallet)
    db.commit()

    remaining = db.query(RiskAssessment).filter(RiskAssessment.wallet_id == wallet.id).all()
    assert deleted == 1
    assert len(remaining) == 1
    assert remaining[0].score == 10

    from app.models.models import AuditLog

    prune = (
        db.query(AuditLog)
        .filter(AuditLog.action_type == "RISK_ASSESSMENT_PRUNE")
        .order_by(AuditLog.seq.desc())
        .first()
    )
    assert prune is not None
    assert prune.details["deleted_rows"] == 1


def test_export_evidence_contains_rows_hashes_and_disclaimer(client, db, flagged_case):
    import hashlib
    import json

    admin = make_user(db, "admin")
    response = client.get(
        "/ops/compliance/reporting/export?days=30",
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    payload = response.json().get("data", response.json())

    assert payload["format"] == "evidence"
    assert len(payload["rows"]) >= 1
    assert payload["disclaimer"]
    assert len(payload["row_hashes"]) == len(payload["rows"])

    recomputed = hashlib.sha256(
        json.dumps(payload["rows"], sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()
    assert recomputed == payload["file_hash"]

    for row, row_hash in zip(payload["rows"], payload["row_hashes"]):
        assert row_hash == hashlib.sha256(
            json.dumps(row, sort_keys=True, separators=(",", ":"), default=str).encode()
        ).hexdigest()

    assert "chain_head" in payload and "chain_valid" in payload
    assert isinstance(payload["chain_valid"], bool)

    from scripts.verify_export import verify_export

    result = verify_export(response.json())
    assert result["valid"] is True, result


def test_export_requires_authentication(client):
    assert client.get("/ops/compliance/reporting/export").status_code == 401


def test_diagnostics_delete_archives_instead_of_dropping_evidence(client, db, cleanup):
    from app.models.models import DiagnosticEvent

    admin = make_user(db, "admin")
    db.add(
        DiagnosticEvent(
            log_type="error",
            message="keep me",
            details={},
            source="test",
        )
    )
    db.commit()

    response = client.delete("/admin/diagnostics/logs", headers=auth_headers(admin))
    assert response.status_code == 200

    db.expire_all()
    rows = db.query(DiagnosticEvent).filter(DiagnosticEvent.message == "keep me").all()
    assert len(rows) == 1
    assert rows[0].is_archived is True

    visible = client.get(
        "/admin/diagnostics/logs?limit=100", headers=auth_headers(admin)
    ).json()
    payload = visible.get("data", visible)
    assert all(item["message"] != "keep me" for item in payload["logs"])


def test_diagnostics_clear_refuses_hard_delete(client, db, cleanup):
    admin = make_user(db, "admin")

    response = client.delete(
        "/admin/diagnostics/logs?hard_delete=true", headers=auth_headers(admin)
    )
    assert response.status_code == 403
    assert "not permitted" in response.json()["message"]


def test_archived_diagnostics_visible_with_include_archived(client, db, cleanup):
    import uuid

    from app.models.models import DiagnosticEvent

    admin = make_user(db, "admin")
    marker = f"archive-visible-{uuid.uuid4().hex}"
    db.add(DiagnosticEvent(log_type="error", message=marker, details={}, source="test"))
    db.commit()

    cleared = client.delete("/admin/diagnostics/logs", headers=auth_headers(admin))
    assert cleared.status_code == 200
    body = cleared.json()["data"]
    assert body["status"] == "archived"
    assert isinstance(body["archived_rows"], int) and body["archived_rows"] >= 1
    assert body["timestamp"]

    hidden = client.get(
        "/admin/diagnostics/logs?limit=1000", headers=auth_headers(admin)
    ).json()["data"]
    assert all(item["message"] != marker for item in hidden["logs"])

    shown = client.get(
        "/admin/diagnostics/logs?limit=1000&include_archived=true",
        headers=auth_headers(admin),
    ).json()["data"]
    matched = [item for item in shown["logs"] if item["message"] == marker]
    assert matched, "archived row must be visible with include_archived=true"
    assert matched[0]["is_archived"] is True

