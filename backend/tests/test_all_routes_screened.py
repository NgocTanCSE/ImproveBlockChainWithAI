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

"""Every transfer entry point shares one screening verdict (no fail-open route)."""

from __future__ import annotations

from decimal import Decimal

import pytest

from .conftest import auth_headers, make_user


@pytest.fixture()
def setup(db, cleanup):
    """A funded sender, a clean receiver, and an active high-risk alert on it."""
    from app.models.models import Alert, Transaction, Wallet

    sender = "0x" + "1" * 40
    receiver = "0x" + "2" * 40
    db.add_all([
        Wallet(address=sender, account_status="active", risk_score=0.0),
        Wallet(address=receiver, account_status="active", risk_score=0.0),
    ])
    db.commit()
    db.add(
        Transaction(
            tx_hash="0x" + "a" * 64,
            from_address="0x" + "f" * 40,
            to_address=sender,
            value=Decimal(100 * 10**18),
            status=1,
        )
    )
    db.add(
        Alert(
            wallet_address=receiver,
            alert_type="MONEY_LAUNDERING",
            severity="HIGH",
            message="suspicious",
            risk_score=95.0,
        )
    )
    db.commit()
    admin = make_user(db, "admin")
    return sender, receiver, admin


def _count(db) -> int:
    from app.models.models import Transaction

    db.expire_all()
    return db.query(Transaction).count()


def test_send_is_blocked_by_alert_risk(client, db, setup):
    sender, receiver, admin = setup
    before = _count(db)
    response = client.post(
        "/send",
        json={"sender": sender, "receiver": receiver, "amount": 1},
        headers=auth_headers(admin),
    )
    assert response.status_code == 403
    assert _count(db) == before


def test_send_with_warning_is_blocked_by_alert_risk(client, db, setup):
    sender, receiver, admin = setup
    before = _count(db)
    response = client.post(
        "/send-with-warning",
        json={"sender": sender, "receiver": receiver, "amount": 1, "force_proceed": True},
        headers=auth_headers(admin),
    )
    assert response.status_code == 403
    assert _count(db) == before, "force_proceed must not bypass the block"


def test_protected_transfer_is_blocked_by_alert_risk(client, db, setup):
    sender, receiver, admin = setup
    before = _count(db)
    response = client.post(
        "/transfer/protected",
        json={
            "from_wallet_id": sender,
            "to_wallet_id": receiver,
            "to_address": receiver,
            "amount_eth": 1,
            "confirm_risk": True,
        },
        headers=auth_headers(admin),
    )
    assert response.status_code == 403
    body = response.json()
    detail = body.get("error", {}).get("details") or body.get("detail") or {}
    assert detail.get("blocked") is True
    assert _count(db) == before


def test_protected_transfer_blacklist_returns_403_not_200(client, db, setup):
    from app.models.models import Blacklist

    sender, receiver, admin = setup
    db.add(Blacklist(address=receiver, is_active=True, category="mixer"))
    db.commit()
    before = _count(db)

    response = client.post(
        "/transfer/protected",
        json={
            "from_wallet_id": sender,
            "to_wallet_id": receiver,
            "to_address": receiver,
            "amount_eth": 1,
        },
        headers=auth_headers(admin),
    )
    assert response.status_code == 403
    assert _count(db) == before


def test_db_failure_fails_closed_on_every_endpoint(client, db, setup, monkeypatch):
    """A risk lookup outage must never become a silent allow."""
    from fastapi import HTTPException

    import app.main as main

    sender, receiver, admin = setup
    before = _count(db)

    def unavailable(session, address):
        raise HTTPException(status_code=503, detail="Risk service unavailable")

    monkeypatch.setattr(main, "_read_wallet_risk", unavailable)

    for path, body in (
        ("/send", {"sender": sender, "receiver": receiver, "amount": 1}),
        ("/send-with-warning", {"sender": sender, "receiver": receiver, "amount": 1}),
    ):
        response = client.post(path, json=body, headers=auth_headers(admin))
        assert response.status_code == 503, f"{path} must fail closed, got {response.status_code}"

    assert _count(db) == before


def test_all_four_routes_agree_on_a_blocked_receiver(client, db, setup):
    sender, receiver, admin = setup
    verdicts = []
    for body in (
        {"sender": sender, "receiver": receiver, "amount": 1},
        {"sender": sender, "receiver": receiver, "amount": 1, "force_proceed": True},
    ):
        verdicts.append(client.post("/send", json=body, headers=auth_headers(admin)).status_code)
        verdicts.append(client.post("/send-with-warning", json=body, headers=auth_headers(admin)).status_code)
    verdicts.append(
        client.post(
            "/transfer/protected",
            json={"from_wallet_id": sender, "to_wallet_id": receiver,
                  "to_address": receiver, "amount_eth": 1},
            headers=auth_headers(admin),
        ).status_code
    )
    assert verdicts == [403, 403, 403, 403, 403]
