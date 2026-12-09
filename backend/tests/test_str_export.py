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

"""STR filing template export (evidence layer)."""

from __future__ import annotations

import hashlib
import json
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


def _payload(response):
    return response.json().get("data", response.json())


def test_str_template_requires_authentication(client):
    response = client.get("/ops/compliance/reporting/str?tx_hash=" + "0x" + "c" * 64)
    assert response.status_code == 401


def test_str_template_unknown_tx_returns_404(client, db, cleanup):
    admin = make_user(db, "admin")
    response = client.get(
        "/ops/compliance/reporting/str",
        params={"tx_hash": "0x" + "f" * 64},
        headers=auth_headers(admin),
    )
    assert response.status_code == 404


def test_str_template_returns_all_required_fields(client, db, flagged_case):
    from app.phase4_reporting import SYNTHETIC_DISCLAIMER

    admin = make_user(db, "admin")
    response = client.get(
        "/ops/compliance/reporting/str",
        params={"tx_hash": flagged_case},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    payload = _payload(response)

    required = (
        "template",
        "generated_at",
        "period",
        "disclaimer",
        "reporter",
        "subject",
        "suspicious_activity",
        "evidence",
        "narrative",
        "file_hash",
        "signature",
        "not_legal_advice",
    )
    for key in required:
        assert key in payload, f"missing field: {key}"

    assert payload["template"] == "STR-DRAFT-1"
    assert payload["disclaimer"] == SYNTHETIC_DISCLAIMER
    assert payload["not_legal_advice"] is True

    subject = payload["subject"]
    assert subject["tx_hash"] == flagged_case
    assert subject["from_address"] == "0x" + "7" * 40
    assert subject["to_address"] == "0x" + "8" * 40
    assert subject["value_eth"] == 5.0
    assert subject["case_status"] == "PENDING"
    assert subject["risk_score"] == 0.92
    assert "test" in payload["suspicious_activity"]["reasons"]
    assert flagged_case in payload["narrative"]

    expected_row_hash = hashlib.sha256(
        json.dumps(subject, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    ).hexdigest()
    assert payload["evidence"]["subject_row_hash"] == expected_row_hash

    expected_file_hash = hashlib.sha256(
        json.dumps(
            {"subject": subject, "suspicious_activity": payload["suspicious_activity"]},
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        ).encode("utf-8")
    ).hexdigest()
    assert payload["file_hash"] == expected_file_hash

    audit_chain = payload["evidence"]["audit_chain"]
    assert set(audit_chain) == {"seq", "hash", "valid"}
    assert isinstance(audit_chain["valid"], bool)

    assert payload["reporter"]["name"]
    assert payload["reporter"]["version"]

    alerts = payload["suspicious_activity"]["alerts_captured_7d"]
    assert isinstance(alerts, list)
    assert len(alerts) == 0


def test_str_template_captures_blacklist_category_and_recent_alerts(client, db, cleanup):
    from app.models.models import Alert, Blacklist, Transaction, Wallet

    tx_hash = "0x" + "a" * 64
    from_addr = "0x" + "1" * 40
    to_addr = "0x" + "2" * 40

    db.add(
        Transaction(
            tx_hash=tx_hash,
            from_address=from_addr,
            to_address=to_addr,
            value=Decimal(10**18),
            status=1,
            case_status="VERIFIED",
            normalized_risk_score=None,
        )
    )
    db.add(Wallet(address=from_addr, risk_score=80.0))
    db.add(Blacklist(address=from_addr, category="mixer", is_active=True))
    db.add(
        Alert(
            wallet_address=to_addr,
            alert_type="SANCTION_SCREEN",
            severity="HIGH",
            message="watchlist hit",
            detected_at=datetime.now(timezone.utc) - timedelta(days=1),
        )
    )
    db.add(
        Alert(
            wallet_address=to_addr,
            alert_type="STALE",
            severity="LOW",
            message="older than the 7-day window",
            detected_at=datetime.now(timezone.utc) - timedelta(days=8),
        )
    )
    db.commit()

    admin = make_user(db, "admin")
    response = client.get(
        "/ops/compliance/reporting/str",
        params={"tx_hash": tx_hash},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    payload = _payload(response)

    reasons = payload["suspicious_activity"]["reasons"]
    assert any("mixer" in reason for reason in reasons)

    alerts = payload["suspicious_activity"]["alerts_captured_7d"]
    assert len(alerts) == 1
    assert alerts[0]["wallet_address"] == to_addr
    assert alerts[0]["severity"] == "HIGH"

    subject = payload["subject"]
    assert subject["risk_score"] is None

    narrative = payload["narrative"]
    assert tx_hash in narrative
    assert "0x11..11" in narrative
    assert "0x22..22" in narrative
