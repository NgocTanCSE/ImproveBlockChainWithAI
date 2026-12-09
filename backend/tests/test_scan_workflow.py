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

"""Scan behaviour that real operators depend on.

These lock in four bugs that made the scan console unusable in practice:

1. An unknown address was a 404 even though the UI promises "any wallet".
2. A wallet with a scenario-seeded score could never be re-scored, because the
   persisted column was written with ``max(old, new)``; every later scan
   reported the stale 99 with zero detections.
3. ``risk_score`` (the fresh model output) and the decision score were mixed, so
   a scan could display a number the scan never produced.
4. ``suggested_actions`` and ``recommended_action`` could contradict each other
   ("MONITOR" next to "BLOCK_WALLET").
"""

from __future__ import annotations

from .conftest import auth_headers, make_user


def _wallet(db, address: str, score: float = 0.0, scenario: str | None = None):
    from app.models.models import Wallet

    wallet = Wallet(
        address=address,
        account_status="active",
        risk_score=score,
        scenario_id=scenario,
        intel_risk_score=score if scenario else None,
    )
    db.add(wallet)
    db.commit()
    return wallet


def _scan(client, address: str, admin):
    return client.post(
        f"/wallets/{address}/scan",
        json={"force": True, "tx_limit": 50, "window_days": 365, "chain": "ethereum"},
        headers=auth_headers(admin),
    )


def test_scan_creates_an_unknown_wallet_instead_of_404(client, db, cleanup):
    admin = make_user(db, "admin")
    address = "0x" + "7" * 40

    response = _scan(client, address, admin)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["wallet_created"] is True
    assert data["address"] == address
    assert data["evidence_id"], "scanning a new wallet still writes evidence"

    from app.models.models import Wallet

    wallet = db.query(Wallet).filter(Wallet.address == address).one_or_none()
    assert wallet is not None, "the scanned wallet must exist for later screening"

    # A second scan finds the wallet it created the first time.
    again = _scan(client, address, admin)
    assert again.status_code == 200, again.text
    assert again.json()["data"]["wallet_created"] is False


def test_risk_lookup_for_unknown_wallet_is_never_scanned_not_404(client, db, cleanup):
    admin = make_user(db, "admin")
    address = "0x" + "8" * 40

    response = client.get(f"/wallets/{address}/risk", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["status"] == "never_scanned"
    assert data["risk_score"] == 0.0


def test_rescan_replaces_the_assessment_score(client, db, cleanup):
    admin = make_user(db, "admin")
    address = "0x" + "9" * 40
    _wallet(db, address)

    first = _scan(client, address, admin)
    assert first.status_code == 200, first.text
    first_score = first.json()["data"]["assessment_score"]

    second = _scan(client, address, admin)
    assert second.status_code == 200, second.text
    second_data = second.json()["data"]

    # The persisted column follows the latest run; no max() ratchet.
    from app.models.models import Wallet

    db.expire_all()
    wallet = db.query(Wallet).filter(Wallet.address == address).one()
    assert wallet.risk_score == second_data["assessment_score"]
    assert second_data["assessment_score"] == second_data["model_score"]
    assert second_data["assessment_score"] >= 0.0
    assert first_score >= 0.0


def test_scenario_score_is_retained_but_fresh_score_stays_visible(client, db, cleanup):
    admin = make_user(db, "admin")
    address = "0x" + "a" * 40
    _wallet(db, address, score=99.0, scenario="mixer-gateway")

    response = _scan(client, address, admin)
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    # The scan's own verdict is what the operator asked for...
    assert data["assessment_score"] < 99.0
    assert data["model_score"] == data["assessment_score"]
    # ...but the standing verdict is not lost for screening.
    assert data["headline_score"] == 99.0
    assert data["score_retained"] is True
    assert data["score_source"] == "scenario"
    assert data["retained_score"] == 99.0
    assert data["risk_score"] == data["headline_score"], (
        "canonical risk_score is the decision score that screening uses"
    )

    # The scan must not overwrite the cached column with the standing score
    # either: a later explicit audit should still see the fresh value.
    from app.models.models import Wallet

    db.expire_all()
    wallet = db.query(Wallet).filter(Wallet.address == address).one()
    assert wallet.risk_score == data["assessment_score"]
    assert wallet.intel_risk_score == 99.0


def test_suggested_actions_never_contradict_the_policy_action(client, db, cleanup):
    admin = make_user(db, "admin")
    address = "0x" + "b" * 40
    _wallet(db, address)

    response = _scan(client, address, admin)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["recommended_action"] in data["suggested_actions"] or (
        data["suggested_actions"][0] == "MONITOR"
        and data["recommended_action"] == "MONITOR"
    )


def test_alert_acknowledge_records_actor_and_is_idempotent(client, db, cleanup):
    admin = make_user(db, "admin")
    from app.models.models import Alert

    alert = Alert(
        wallet_address="0x" + "c" * 40,
        alert_type="HIGH_RISK_TRANSFER",
        severity="HIGH",
        message="Test alert",
        risk_score=88.0,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    first = client.post(
        f"/alerts/{alert.id}/acknowledge", headers=auth_headers(admin)
    )
    assert first.status_code == 200, first.text
    payload = first.json()["data"]
    assert payload["acknowledged"] is True
    assert payload["already_acknowledged"] is False
    assert payload["acknowledged_by"] == admin.username

    second = client.post(
        f"/alerts/{alert.id}/acknowledge", headers=auth_headers(admin)
    )
    assert second.status_code == 200, second.text
    assert second.json()["data"]["already_acknowledged"] is True
    assert second.json()["data"]["acknowledged_by"] == admin.username

    listed = client.get(
        "/alerts/recent?limit=10&chain=ethereum", headers=auth_headers(admin)
    )
    assert listed.status_code == 200, listed.text
    rows = listed.json()["alerts"]
    row = next(item for item in rows if item["alert_id"] == str(alert.id))
    assert row["acknowledged"] is True
    assert row["acknowledged_by"] == admin.username
    assert row["acknowledged_at"]


def test_alert_acknowledge_rejects_a_missing_alert(client, db, cleanup):
    admin = make_user(db, "admin")
    import uuid

    response = client.post(
        f"/alerts/{uuid.uuid4()}/acknowledge", headers=auth_headers(admin)
    )
    assert response.status_code == 404


def test_eval_fails_a_detector_that_returns_zero(monkeypatch, db, cleanup):
    """Eval must measure the detector, not read back the seeded fixture label.

    Before this, a scenario wallet's curated `risk_score` (near its label) was
    compared, so a detector returning 0 for every ring still produced PASS.
    Breaking the engine must now produce a FAIL.
    """
    from scripts import eval_engine

    class BrokenEngine:
        def __init__(self, *args, **kwargs):
            self.ml_predictor = type("P", (), {"health": staticmethod(lambda: {})})()

        def analyze_wallet(self, wallet_address, transactions, wallet_age_days=None):
            return {
                "total_score": 0.0,
                "risk_level": "LOW",
                "detection_count": 0,
                "breakdown": {},
                "model": "broken",
            }

    import ai.ai_engine

    monkeypatch.setattr(ai.ai_engine, "MultiAgentDetectionEngine", BrokenEngine)
    report = eval_engine.evaluate_scenario(
        db, "structuring-ring", threshold=70.0, reset=True
    )
    assert report["wallet_metrics"]["recall"] == 0.0
    assert report["wallet_metrics"]["f1"] < 0.5
    # The seeded label is still visible, which is exactly why comparing it was
    # wrong: the seeded scores are high while the fresh assessment is zero.
    assert any(row["seeded_score"] >= 70 for row in report["wallets"])
    assert all(row["model_score"] == 0.0 for row in report["wallets"])
