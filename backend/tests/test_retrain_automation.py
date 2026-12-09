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

"""Retrain automation: gate, promotion atomicity, and analyst-decision auth."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from .conftest import auth_headers, make_user


@pytest.fixture()
def feedback_cleanup(db):
    """Empty the tables the retrain loop consumes before and after a test.

    Wallets and transactions are wiped too: the tests seed short-lived wallets,
    and leaving them behind made the address collide with fixtures in other test
    modules when the whole suite ran in one process.
    """
    from app.models.models import FeedbackLabel, ModelRegistry, Transaction, Wallet

    def _wipe():
        db.query(FeedbackLabel).delete()
        db.query(ModelRegistry).delete()
        db.query(Transaction).delete()
        db.query(Wallet).delete()
        db.commit()

    _wipe()
    yield
    db.rollback()
    _wipe()


def _seed_label(db, address: str, label: str = "fraud") -> None:
    from app.models.models import FeedbackLabel

    db.add(
        FeedbackLabel(
            wallet_address=address,
            ai_score=0.0,
            ai_risk_level="LOW",
            admin_label=label,
            admin_username="seed_actor",
            used_for_training=False,
        )
    )
    db.commit()


def _seed_wallet_with_transactions(db, address: str) -> None:
    from decimal import Decimal

    from app.models.models import Transaction, Wallet

    db.add(Wallet(address=address, account_status="active", risk_score=0.0))
    # tx_hash must be unique per address: two tests seed different wallets with
    # the same synthetic hashes otherwise, and the second insert fails on the
    # unique index instead of exercising the retrain path.
    suffix = address[-8:]
    db.add_all(
        [
            Transaction(
                tx_hash=f"0x{suffix}{index:056x}",
                from_address="0x" + "9" * 40,
                to_address=address,
                value=Decimal(2 * 10**18),
                status=1,
            )
            for index in range(3)
        ]
    )
    db.commit()


def _artifact_root(tmp_path: Path) -> Path:
    """A disposable copy of the served artifact tree (no repo writes)."""
    source = Path(__file__).resolve().parents[2] / "ai"
    root = tmp_path / "ai"
    root.mkdir()
    shutil.copytree(source / "v_behaviour_20261208", root / "v_behaviour_20261208")
    (root / "current").symlink_to("v_behaviour_20261208")
    return root


def _served_state(root: Path) -> dict:
    link = root / "current"
    target = link.resolve()
    metrics = json.loads((target / "model_metrics.json").read_text(encoding="utf-8"))
    return {
        "target": target.name,
        "version_dirs": sorted(
            item.name for item in root.iterdir()
            if item.is_dir() and item.name.startswith("v_")
        ),
        "auc": metrics.get("benchmark_validation", {}).get("auc_wallet"),
    }


def test_no_pending_labels_is_a_noop(db, tmp_path, feedback_cleanup):
    from ai.retrain_from_feedback import retrain

    root = _artifact_root(tmp_path)
    before = _served_state(root)

    result = retrain(session=db, artifact_root=root, train_seeds=1, eval_seeds=1)

    assert result["promoted"] is False
    assert "no new feedback labels" in result["reason"]
    assert _served_state(root) == before


def test_failed_gate_does_not_promote_or_touch_the_artifact(
    db, tmp_path, feedback_cleanup, monkeypatch
):
    import ai.retrain_from_feedback as retrain_mod

    address = "0x" + "b" * 40
    _seed_wallet_with_transactions(db, address)
    _seed_label(db, address, "fraud")

    def failing_operating_point(probabilities, labels, fp_budget):
        return 0.99, {
            "fp_budget": fp_budget,
            "budget_met": False,
            "recall": 0.5,
            "false_positive_rate": 0.40,
            "precision": 0.6,
        }

    monkeypatch.setattr(retrain_mod, "_operating_point", failing_operating_point)

    root = _artifact_root(tmp_path)
    before = _served_state(root)
    result = retrain_mod.retrain(
        session=db, artifact_root=root, train_seeds=4, eval_seeds=2
    )

    assert result["promoted"] is False
    assert "gate failed" in result["reason"]
    assert _served_state(root) == before

    from app.models.models import FeedbackLabel

    assert (
        db.query(FeedbackLabel)
        .filter(FeedbackLabel.used_for_training.is_(True))
        .count()
        == 0
    )


def test_successful_retrain_promotes_with_benchmark_validation(
    db, tmp_path, feedback_cleanup, monkeypatch
):
    import ai.retrain_from_feedback as retrain_mod

    address = "0x" + "c" * 40
    _seed_wallet_with_transactions(db, address)
    _seed_label(db, address, "safe")

    # Keep the gate honest but fast: the real AUC is still computed from the
    # behaviour benchmark; only the operating point is pinned to a budget-safe one.
    def safe_operating_point(probabilities, labels, fp_budget):
        return 0.99, {
            "fp_budget": fp_budget,
            "budget_met": True,
            "recall": 0.7,
            "false_positive_rate": 0.0,
            "precision": 0.99,
        }

    monkeypatch.setattr(retrain_mod, "_operating_point", safe_operating_point)
    monkeypatch.setattr(retrain_mod, "_reload_predictor", lambda: None)

    root = _artifact_root(tmp_path)
    result = retrain_mod.retrain(
        session=db, artifact_root=root, train_seeds=10, eval_seeds=4
    )

    assert result["promoted"] is True, result["reason"]
    version = result["version"]
    promoted_dir = root / version
    assert promoted_dir.is_dir()
    assert (root / "current").resolve() == promoted_dir.resolve()

    metrics = json.loads(
        (promoted_dir / "model_metrics.json").read_text(encoding="utf-8")
    )
    validation = metrics["benchmark_validation"]
    assert validation["auc_wallet"] >= validation["min_auc"]
    assert validation["false_positive_rate"] <= validation["fp_budget"]
    assert metrics["intended_use"].startswith("synthetic behaviour")

    from ai.ai_engine import MLRiskPredictor

    predictor = MLRiskPredictor()
    assert predictor.decision_threshold is not None

    from app.models.models import FeedbackLabel, ModelRegistry

    used = db.query(FeedbackLabel).filter(FeedbackLabel.used_for_training.is_(True)).all()
    assert len(used) == 1
    assert used[0].training_batch_id == version
    active = (
        db.query(ModelRegistry)
        .filter(ModelRegistry.model_name == "risk_predictor", ModelRegistry.is_active)
        .all()
    )
    assert [row.version for row in active] == [version]


def test_decision_endpoint_requires_auth(client, db, feedback_cleanup):
    address = "0x" + "d" * 40
    response = client.post(
        "/feedback/decision", json={"wallet_address": address, "label": "fraud"}
    )
    assert response.status_code == 401


def test_decision_endpoint_rejects_bad_address_and_label(client, db, feedback_cleanup):
    admin = make_user(db, "admin")
    headers = auth_headers(admin)

    bad_address = client.post(
        "/feedback/decision",
        json={"wallet_address": "nope", "label": "fraud"},
        headers=headers,
    )
    assert bad_address.status_code == 400

    bad_label = client.post(
        "/feedback/decision",
        json={"wallet_address": "0x" + "e" * 40, "label": "maybe"},
        headers=headers,
    )
    assert bad_label.status_code == 400


def test_decision_endpoint_records_the_token_actor(client, db, feedback_cleanup):
    from app.models.models import FeedbackLabel

    admin = make_user(db, "admin")
    address = "0x" + "f" * 40
    response = client.post(
        "/feedback/decision",
        json={
            "wallet_address": address.upper().replace("0X", "0x"),
            "label": "fraud",
            "category": "structuring",
            "notes": "ring hub",
            # Must be ignored: identity comes from the token, never the body.
            "admin_username": "forged_actor",
            "actor": "forged_actor",
        },
        headers=auth_headers(admin),
    )
    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
    assert response.json()["pending"] == 1

    row = db.query(FeedbackLabel).filter(FeedbackLabel.wallet_address == address).one()
    assert row.admin_username == admin.username
    assert row.admin_username != "forged_actor"
    assert row.admin_label == "fraud"

    # Same wallet + label while unused is idempotent, not a duplicate.
    again = client.post(
        "/feedback/decision",
        json={"wallet_address": address, "label": "fraud", "notes": "updated"},
        headers=auth_headers(admin),
    )
    assert again.status_code == 200
    assert again.json()["pending"] == 1
    assert db.query(FeedbackLabel).filter(FeedbackLabel.wallet_address == address).count() == 1


def test_labels_endpoint_reports_counts_and_served_validation(
    client, db, feedback_cleanup
):
    admin = make_user(db, "admin")
    address = "0x" + "a" * 40
    _seed_label(db, address, "safe")

    response = client.get("/feedback/labels", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["pending"] == 1
    assert body["used"] == 0
    assert body["total"] == 1
    assert body["labels"][0]["wallet_address"] == address
    # Served artifact exposes its benchmark validation to the console.
    assert body["last_retrain"] is not None
    assert body["last_retrain"]["benchmark_validation"]["auc_wallet"] >= 0.85


def test_manual_retrain_endpoint_is_admin_only(client, db, feedback_cleanup, monkeypatch):
    import ai.retrain_from_feedback as retrain_mod

    analyst = make_user(db, "analyst")
    denied = client.post("/ops/model/retrain", headers=auth_headers(analyst))
    assert denied.status_code == 403

    admin = make_user(db, "admin")
    monkeypatch.setattr(
        retrain_mod,
        "retrain",
        lambda **kwargs: {"promoted": False, "reason": "no new feedback labels", "metrics": {}},
    )
    allowed = client.post("/ops/model/retrain", headers=auth_headers(admin))
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["data"]["promoted"] is False
