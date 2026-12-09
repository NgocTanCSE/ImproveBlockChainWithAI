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

"""Decision events are idempotent, hash-verifiable audit rows."""

from __future__ import annotations

from .conftest import auth_headers, make_user


def test_decision_event_is_idempotent_and_verifiable(client, db):
    from app.decision_events import (
        append_decision_event,
        latest_event_for_wallet,
        verify_decision_event,
    )
    from app.models.models import AuditLog, Wallet

    wallet = Wallet(address="0x" + "d" * 40, account_status="active", risk_score=0.0)
    db.add(wallet)
    db.commit()
    admin = make_user(db, "admin")

    first = append_decision_event(
        db,
        wallet=wallet.address,
        decision="MONITOR",
        risk=12.5,
        model_version="test-model",
        policy_version="test-policy",
        input_payload={"wallet": wallet.address},
        output_payload={"risk": 12.5},
        latency_ms=7,
        wallet_id=wallet.id,
    )
    assert first["event_id"]
    assert first["hash"]
    assert first["prev_hash"] is not None or first["seq"] == 1

    second = append_decision_event(
        db,
        wallet=wallet.address,
        decision="MONITOR",
        risk=12.5,
        model_version="test-model",
        policy_version="test-policy",
        input_payload={"wallet": wallet.address},
        output_payload={"risk": 12.5},
        latency_ms=7,
        event_id=first["event_id"],
        wallet_id=wallet.id,
    )
    assert second["event_id"] == first["event_id"]
    assert second["hash"] == first["hash"]

    count = (
        db.query(AuditLog)
        .filter(
            AuditLog.action_type == "DECISION_EVENT",
            AuditLog.details["event_id"].as_string() == first["event_id"],
        )
        .count()
    )
    assert count == 1

    verified = verify_decision_event(db, first["event_id"])
    assert verified is not None
    assert verified["valid"] is True
    assert latest_event_for_wallet(db, wallet.address)["event_id"] == first["event_id"]
    db.commit()

    response = client.get(
        f"/evidence/{first['event_id']}", headers=auth_headers(admin)
    )
    assert response.status_code == 200, response.text
    assert response.json()["data"]["valid"] is True
