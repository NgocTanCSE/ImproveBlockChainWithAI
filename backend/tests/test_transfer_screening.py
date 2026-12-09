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

"""Transfer screening is shared, fail-closed, and not bypassable via batch."""

from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from sqlalchemy.exc import OperationalError

from .conftest import auth_headers, make_user


@pytest.fixture()
def wallet_pair(db, cleanup):
    from app.models.models import Transaction, Wallet

    sender = Wallet(address="0x" + "1" * 40, account_status="active", risk_score=0.0)
    receiver = Wallet(address="0x" + "2" * 40, account_status="active", risk_score=0.0)
    db.add_all([sender, receiver])
    db.commit()
    db.add(
        Transaction(
            tx_hash="0x" + "a" * 64,
            from_address="0x" + "f" * 40,
            to_address=sender.address,
            value=Decimal(100 * 10**18),
            status=1,
        )
    )
    db.commit()
    return sender.address, receiver.address


@pytest.fixture()
def admin(db):
    return make_user(db, "admin")


def _count_transactions(db) -> int:
    from app.models.models import Transaction

    db.expire_all()
    return db.query(Transaction).count()


def test_send_rejects_blacklisted_receiver(client, db, wallet_pair, admin):
    from app.models.models import Blacklist

    sender, receiver = wallet_pair
    db.add(Blacklist(address=receiver, is_active=True, category="mixer"))
    db.commit()
    before = _count_transactions(db)

    response = client.post(
        "/send",
        json={"sender": sender, "receiver": receiver, "amount": 1},
        headers=auth_headers(admin),
    )

    assert response.status_code == 403
    assert _count_transactions(db) == before


def test_batch_rejects_blacklisted_receiver_without_writing(client, db, wallet_pair, admin):
    from app.models.models import Blacklist

    sender, receiver = wallet_pair
    db.add(Blacklist(address=receiver, is_active=True, category="mixer"))
    db.commit()
    before = _count_transactions(db)

    response = client.post(
        "/transfers/batch",
        json={"transfers": [{"from_address": sender, "to_address": receiver, "amount_eth": 1}]},
        headers=auth_headers(admin),
    )

    assert response.status_code == 400
    assert response.json()["success_count"] == 0
    assert _count_transactions(db) == before


def test_batch_is_all_or_nothing(client, db, wallet_pair, admin):
    from app.models.models import Blacklist, Wallet

    sender, receiver = wallet_pair
    safe = Wallet(address="0x" + "3" * 40, account_status="active", risk_score=0.0)
    db.add(safe)
    db.add(Blacklist(address=receiver, is_active=True, category="mixer"))
    db.commit()
    before = _count_transactions(db)

    response = client.post(
        "/transfers/batch",
        json={
            "transfers": [
                {"from_address": sender, "to_address": safe.address, "amount_eth": 1},
                {"from_address": sender, "to_address": receiver, "amount_eth": 1},
            ]
        },
        headers=auth_headers(admin),
    )

    assert response.status_code == 400
    assert _count_transactions(db) == before


def test_policy_threshold_controls_transfer_verdict(client, db, wallet_pair):
    from app.main import screen_verdict
    from app.models.models import PolicyRule, Wallet

    sender, receiver = wallet_pair
    wallet = db.query(Wallet).filter(Wallet.address == receiver).one()
    wallet.risk_score = 60.0
    db.commit()

    rule = PolicyRule(
        rule_name=f"test-policy-{uuid.uuid4().hex[:8]}",
        min_risk_score=50.0,
        block_blacklisted=True,
        block_suspended=True,
        priority=1,
        is_active=True,
    )
    db.add(rule)
    db.commit()

    strict = screen_verdict(db, sender, receiver, 1.0, record_blocked=False)
    assert strict["action"] == "block"
    assert strict["threshold"] == 50.0
    assert strict["policy_rule"] == rule.rule_name
    assert strict["policy_version"].startswith(rule.rule_name)

    rule.min_risk_score = 90.0
    db.commit()
    relaxed = screen_verdict(db, sender, receiver, 1.0, record_blocked=False)
    assert relaxed["action"] != "block"
    assert relaxed["threshold"] == 90.0

    db.delete(rule)
    db.commit()


def test_batch_requires_admin(client, db, wallet_pair):
    sender, receiver = wallet_pair
    analyst = make_user(db, "security_analyst")
    response = client.post(
        "/transfers/batch",
        json={"transfers": [{"from_address": sender, "to_address": receiver, "amount_eth": 1}]},
        headers=auth_headers(analyst),
    )
    assert response.status_code == 403


def test_read_wallet_risk_db_failure_is_503_not_zero(client, db, wallet_pair, admin, monkeypatch):
    sender, receiver = wallet_pair

    import app.main as main
    from fastapi import HTTPException

    class BrokenSession:
        def query(self, *args, **kwargs):
            raise OperationalError("SELECT", {}, Exception("db down"))

    try:
        main._read_wallet_risk(BrokenSession(), receiver)
    except HTTPException as error:
        assert error.status_code == 503
    else:  # pragma: no cover - fail-open regression
        raise AssertionError("_read_wallet_risk must raise 503, not return 0.0")

    def unavailable(session, address):
        raise HTTPException(status_code=503, detail="Risk service unavailable")

    before = _count_transactions(db)
    monkeypatch.setattr(main, "_read_wallet_risk", unavailable)

    response = client.post(
        "/send",
        json={"sender": sender, "receiver": receiver, "amount": 1},
        headers=auth_headers(admin),
    )

    assert response.status_code == 503
    assert _count_transactions(db) == before


def test_send_and_batch_share_the_same_verdict(client, db, wallet_pair, admin):
    from app.models.models import Wallet

    sender, receiver = wallet_pair
    risky = db.query(Wallet).filter(Wallet.address == receiver).one()
    risky.risk_score = 85.0
    db.commit()

    single = client.post(
        "/send",
        json={"sender": sender, "receiver": receiver, "amount": 1},
        headers=auth_headers(admin),
    )
    batch = client.post(
        "/transfers/batch",
        json={"transfers": [{"from_address": sender, "to_address": receiver, "amount_eth": 1}]},
        headers=auth_headers(admin),
    )

    assert single.status_code == 403
    assert batch.status_code == 400
    assert "blocked" in str(batch.json()).lower()


def test_rescanning_a_flagged_wallet_keeps_screening_it_as_flagged(
    client, db, wallet_pair, admin
):
    """A quiet scan window must not clear a standing external verdict.

    The wallet row carries ``intel_risk_score`` (scenario seed, import or an
    analyst override). A later scan can legitimately score 0; screening still
    has to see the standing 99, otherwise re-scanning silently unblocks a known
    mixer.
    """
    from app.main import screen_verdict
    from app.models.models import Wallet

    sender, receiver = wallet_pair
    wallet = db.query(Wallet).filter(Wallet.address == receiver).one()
    wallet.risk_score = 0.0
    wallet.intel_risk_score = 99.0
    db.commit()

    verdict = screen_verdict(db, sender, receiver, 1.0, record_blocked=False)
    assert verdict["risk"] == 99.0
    assert verdict["action"] == "block"
