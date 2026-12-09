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

"""Detector, ML-gate and metrics regression tests for ai_engine / train_model."""
import copy
import json
import os
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AI_DIR = os.path.join(PROJECT_ROOT, "ai")
METRICS_PATH = os.path.join(AI_DIR, "model_metrics.json")
# The served artifact is the behaviour-trained one; the legacy synthetic
# artifact is kept on disk for the leakage diagnostics and must stay honest.
LEGACY_METRICS_PATH = os.path.join(AI_DIR, "v_20261009_025204", "model_metrics.json")
VERSION_METRICS_PATH = os.path.join(AI_DIR, "v_behaviour_20261208", "model_metrics.json")


def _hours_ago(hours: float) -> datetime:
    return datetime.now(timezone.utc) - timedelta(hours=hours)


def _tx(from_address, to_address, value, hours_ago=0.0, **extra):
    payload = {
        "from_address": from_address,
        "to_address": to_address,
        "value": value,
        "timestamp": _hours_ago(hours_ago),
    }
    payload.update(extra)
    return payload


@pytest.fixture
def engine():
    from ai.ai_engine import MultiAgentDetectionEngine

    return MultiAgentDetectionEngine(database_session=None)


def _empty_result(detected=False, reasons=None):
    return {"detected": detected, "confidence": 1.0 if detected else 0.0,
            "reasons": reasons or []}


class _FakePredictor:
    def __init__(self, **overrides):
        from ai.ai_engine import MLRiskPredictor

        self._real = MLRiskPredictor
        self.is_available = overrides.get("is_available", True)
        self.metrics = overrides.get("metrics", {})

    def validation_status(self):
        return self._real().validation_status()

    def predict_risk(self, wallet_address, transactions):
        from ai.ai_engine import MLRiskPredictor

        if self.metrics:
            self._real._instance.model_metrics = self.metrics
            self._real._instance.decision_threshold = self.metrics.get("threshold", 0.44)
        return self._real().predict_risk(wallet_address, transactions)


# ---------------------------------------------------------------- A4 confidence


def _predictor_with(probability: float, threshold: float):
    """Build an MLRiskPredictor stub whose model returns ``probability``."""
    from ai.ai_engine import MLRiskPredictor

    predictor = MLRiskPredictor.__new__(MLRiskPredictor)
    predictor.model = _ConstantModel(probability)
    predictor.scaler = _IdentityScaler()
    predictor.feature_names = ["dummy"]
    predictor.decision_threshold = threshold
    predictor.is_available = True
    predictor.model_dir = "test"
    predictor.model_metrics = {"validation": {"non_leak_auc": 0.479, "leak_columns": []}}
    predictor.artifact_sklearn = None
    predictor.artifact_warnings = []
    return predictor


class _ConstantModel:
    def __init__(self, probability):
        self.probability = probability

    def predict_proba(self, features):
        return np.array([[1.0 - self.probability, self.probability]])


class _IdentityScaler:
    def transform(self, features):
        return np.asarray(features, dtype=float)


def _aligned_predict(predictor, monkeypatch):
    monkeypatch.setattr(predictor, "_align_features", lambda frame: np.zeros((1, 1)))
    return predictor.predict_risk("0x" + "1" * 40, [_tx("0x" + "1" * 40, "0x" + "2" * 40, 1.0)])


def test_confidence_is_zero_at_threshold(monkeypatch):
    predictor = _predictor_with(0.44, 0.44)
    result = _aligned_predict(predictor, monkeypatch)
    assert result["ml_confidence"] == pytest.approx(0.0)
    assert result["ml_direction"] == "fraud"


def test_confidence_uses_margin_for_zero_probability(monkeypatch):
    predictor = _predictor_with(0.0, 0.44)
    result = _aligned_predict(predictor, monkeypatch)
    assert result["ml_confidence"] == pytest.approx(0.44 / 0.56)
    assert result["ml_direction"] == "legit"


def test_confidence_is_one_for_probability_one(monkeypatch):
    predictor = _predictor_with(1.0, 0.44)
    result = _aligned_predict(predictor, monkeypatch)
    assert result["ml_confidence"] == pytest.approx(1.0)
    assert result["ml_direction"] == "fraud"


# --------------------------------------------------------------- A5 structuring


def test_structuring_ignores_payroll_to_different_recipients(engine):
    target = "0x" + "a" * 40
    transactions = [
        _tx(target, f"0x{index:040x}", 1.5, hours_ago=0.1)
        for index in range(1, 6)
    ]
    assert engine._detect_structuring(transactions) is False


def test_structuring_detects_same_recipient_across_hour_boundary(engine):
    target = "0x" + "a" * 40
    recipient = "0x" + "b" * 40
    now = datetime.now(timezone.utc).replace(hour=9, minute=55, second=0, microsecond=0)
    transactions = [
        {"from_address": target, "to_address": recipient, "value": 1.0,
         "timestamp": now + timedelta(minutes=offset)}
        for offset in (0, 1, 2, 3, 5)
    ]
    assert engine._detect_structuring(transactions) is True


def test_structuring_requires_same_recipient_in_window(engine):
    target = "0x" + "a" * 40
    now = datetime.now(timezone.utc).replace(hour=9, minute=55, second=0, microsecond=0)
    transactions = [
        {"from_address": target, "to_address": f"0x{index:040x}", "value": 1.0,
         "timestamp": now + timedelta(minutes=offset)}
        for index, offset in enumerate((0, 1, 2, 3, 5))
    ]
    assert engine._detect_structuring(transactions) is False


# ------------------------------------------------------------------- A6 cycles


def test_cycle_ignores_dust_return(engine):
    target = "0x" + "a" * 40
    counterparty = "0x" + "b" * 40
    transactions = [
        _tx(target, counterparty, 1 * 10**18, hours_ago=1),
        _tx(counterparty, target, 1, hours_ago=0.5),
    ]
    assert engine._detect_cycles(transactions, target) is False


def test_cycle_detects_matching_round_trip(engine):
    target = "0x" + "a" * 40
    counterparty = "0x" + "b" * 40
    one_eth = int(1 * 10**18)
    transactions = [
        _tx(target, counterparty, one_eth, hours_ago=1),
        _tx(counterparty, target, int(0.99 * 10**18), hours_ago=0.5),
    ]
    assert engine._detect_cycles(transactions, target) is True


def test_cycle_ignores_self_transfer(engine):
    target = "0x" + "a" * 40
    transactions = [
        _tx(target, target, 1 * 10**18, hours_ago=1),
        _tx(target, target, 1 * 10**18, hours_ago=0.5),
    ]
    assert engine._detect_cycles(transactions, target) is False


# ----------------------------------------------------------------- A7 honeypot


def test_honeypot_ignores_wei_dust(engine):
    target = "0x" + "a" * 40
    transactions = [_tx("0x" + "b" * 40, target, 999, hours_ago=1)]
    assert engine._detect_honeypot(transactions, target, wallet_age_days=0) is False


def test_honeypot_detects_large_incoming_eth(engine):
    target = "0x" + "a" * 40
    transactions = [_tx("0x" + "b" * 40, target, 11 * 10**18, hours_ago=1)]
    assert engine._detect_honeypot(transactions, target, wallet_age_days=0) is True


def test_honeypot_accepts_legacy_eth_values(engine):
    target = "0x" + "a" * 40
    transactions = [_tx("0x" + "b" * 40, target, 1.001, hours_ago=1)]
    assert engine._detect_honeypot(transactions, target, wallet_age_days=3) is False


# ---------------------------------------------------------------- A8 wallet age


def test_wallet_age_zero_is_preserved(engine):
    target = "0x" + "a" * 40
    transactions = [_tx("0x" + "b" * 40, target, 1.0, hours_ago=0.1)]
    assert engine._calculate_wallet_age(transactions) == 0


def test_wallet_age_future_timestamp_is_not_negative(engine):
    target = "0x" + "a" * 40
    future = datetime.now(timezone.utc) + timedelta(days=5)
    transactions = [{"from_address": "0x" + "b" * 40, "to_address": target,
                     "value": 1.0, "timestamp": future}]
    assert engine._calculate_wallet_age(transactions) == 0


def test_analyze_wallet_forwards_zero_age_to_honeypot(monkeypatch, engine):
    seen = {}

    def fake_detect_scam(transactions, target, wallet_age_days):
        seen["age"] = wallet_age_days
        return _empty_result()

    monkeypatch.setattr(engine, "detect_scam_behavior", fake_detect_scam)
    monkeypatch.setattr(engine, "detect_money_laundering",
                        lambda *args, **kwargs: _empty_result())
    monkeypatch.setattr(engine, "detect_wash_trading",
                        lambda *args, **kwargs: _empty_result())
    monkeypatch.setattr(engine.ml_predictor, "predict_risk", lambda *args: {
        "ml_available": False, "ml_score": 0.0, "ml_probability": 0.0,
        "ml_threshold": 0.44, "ml_confidence": 0.0, "ml_direction": "legit",
        "ml_decision_eligible": False, "ml_validation": {},
    })

    engine.analyze_wallet("0x" + "a" * 40, [], wallet_age_days=0)
    assert seen["age"] == 0


# ------------------------------------------------------------ A9 chain hopping


def test_chain_hopping_ignores_spread_multi_chain_treasury(engine):
    target = "0x" + "a" * 40
    transactions = []
    for index in range(100):
        chain = "ethereum" if index % 2 else "bsc"
        transactions.append(_tx(target, f"0x{index:040x}", 2.0,
                                hours_ago=index * 7.0, chain_id=chain))
    assert engine._detect_chain_hopping(transactions, target) is False


def test_chain_hopping_detects_rapid_cross_chain_burst(engine):
    target = "0x" + "a" * 40
    transactions = [
        _tx(target, "0x" + "b" * 40, 1.0, hours_ago=0.30, chain_id="ethereum"),
        _tx("0x" + "b" * 40, "0x" + "c" * 40, 1.0, hours_ago=0.25, chain_id="bsc"),
        _tx("0x" + "c" * 40, target, 1.0, hours_ago=0.20, chain_id="polygon"),
    ]
    assert engine._detect_chain_hopping(transactions, target) is True


# ------------------------------------------------------------------ A10 mixer


class _FakeQuery:
    def __init__(self, hit):
        self._hit = hit

    def filter(self, *args, **kwargs):
        return self

    def first(self):
        return self._hit


class _FakeSession:
    def __init__(self, hit):
        self._hit = hit

    def query(self, *args, **kwargs):
        return _FakeQuery(self._hit)


def test_mixer_flags_db_category_hit(engine):
    from ai.ai_engine import MultiAgentDetectionEngine

    hit = object()
    db_engine = MultiAgentDetectionEngine(database_session=_FakeSession(hit))
    transactions = [_tx("0x" + "a" * 40, "0x" + "d" * 40, 1.0)]
    assert db_engine._detect_mixer_usage(transactions) is True


def test_mixer_does_not_flag_unknown_address_without_db(engine):
    transactions = [_tx("0x" + "a" * 40, "0x" + "d" * 40, 1.0)]
    assert engine._detect_mixer_usage(transactions) is False
    assert "Tornado" not in json.dumps(engine.detect_money_laundering(
        transactions, "0x" + "a" * 40))


# ------------------------------------------------------------- A11 ML gate


def _ml_prediction(probability=0.99, available=True, eligible=None, validation=None):
    from ai.ai_engine import MultiAgentDetectionEngine

    engine = MultiAgentDetectionEngine(database_session=None)
    prediction = {
        "ml_available": available,
        "ml_score": probability * 100.0,
        "ml_probability": probability,
        "ml_threshold": 0.44,
        "ml_confidence": 0.0,
        "ml_direction": "fraud" if probability >= 0.44 else "legit",
        "ml_decision_eligible": eligible,
        "ml_validation": validation if validation is not None else {"ok": False},
    }
    return engine, prediction


def test_shadow_mode_ignores_confident_ml(monkeypatch):
    monkeypatch.delenv("ML_SCORING_MODE", raising=False)
    engine, prediction = _ml_prediction(probability=1.0)
    result = engine.aggregate_risk(_empty_result(), _empty_result(), _empty_result(), prediction)
    assert result["total_score"] == 0
    assert result["model"] == "Hybrid-ML-shadow"
    assert result["ml_decision_eligible"] is False


def test_live_mode_requires_validation_to_raise_score(monkeypatch):
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    engine, prediction = _ml_prediction(
        probability=0.99, eligible=None,
        validation={"ok": False, "non_leak_auc": 0.479},
    )
    result = engine.aggregate_risk(_empty_result(), _empty_result(), _empty_result(), prediction)
    assert result["total_score"] == 0
    assert result["ml_decision_eligible"] is False


def test_live_mode_never_lowers_heuristic(monkeypatch):
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    engine, prediction = _ml_prediction(
        probability=0.99, eligible=True, validation={"ok": True, "non_leak_auc": 0.9}
    )
    laundering = _empty_result(True, ["Mixer interaction: address category=mixer"])
    result = engine.aggregate_risk(laundering, _empty_result(), _empty_result(), prediction)
    assert result["total_score"] == 99.0
    assert result["total_score"] >= 95.0


def test_live_mode_does_not_add_below_threshold_probability(monkeypatch):
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    engine, prediction = _ml_prediction(
        probability=0.43, eligible=True, validation={"ok": True, "non_leak_auc": 0.9}
    )
    result = engine.aggregate_risk(_empty_result(), _empty_result(), _empty_result(), prediction)
    assert result["total_score"] == 0
    assert result["ml_decision_eligible"] is False


# ----------------------------------------------------------- metrics contract


def _load_metrics():
    with open(METRICS_PATH, encoding="utf-8") as handle:
        return json.load(handle)


def test_served_metrics_match_the_versioned_artifact():
    top = _load_metrics()
    versioned = json.load(open(VERSION_METRICS_PATH, encoding="utf-8"))
    assert top == versioned
    assert top["generated_at"].endswith("+00:00")


def test_served_metrics_describe_an_operating_point_not_a_leaky_dataset():
    metrics = _load_metrics()
    assert metrics["intended_use"].startswith("synthetic behaviour")
    operating = metrics["operating_point"]
    # The threshold is chosen under a false-positive budget; a report that
    # maximises F1 alone would flag roughly half of all clean wallets.
    assert operating["budget_met"] is True
    assert operating["false_positive_rate"] <= operating["fp_budget"]
    assert metrics["threshold"] == pytest.approx(operating.get("threshold", metrics["threshold"]), abs=0.02)
    assert metrics["metrics"]["auc_wallet"] >= 0.85
    assert metrics["benchmark_validation"]["auc_wallet"] >= metrics["benchmark_validation"]["min_auc"]


def test_legacy_artifact_still_reports_its_leakage_honestly():
    metrics = json.load(open(LEGACY_METRICS_PATH, encoding="utf-8"))
    assert metrics["auc_rest30"] < 0.55
    assert metrics["auc_leak13"] > 0.8
    assert metrics["validation"]["is_leakage_free"] is False
    assert metrics["validation"]["production_ready"] is False
    assert metrics["validation"]["live_eligible"] is False
    assert len(metrics["validation"]["leak_columns"]) == 13


def test_live_gate_defaults_to_shadow(monkeypatch):
    from ai.ai_engine import MLRiskPredictor

    monkeypatch.delenv("ML_SCORING_MODE", raising=False)
    predictor = MLRiskPredictor()
    assert predictor.scoring_mode() == "shadow"


def test_live_gate_rejects_failing_validation(monkeypatch):
    from ai.ai_engine import MLRiskPredictor

    predictor = MLRiskPredictor()
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    predictor.model_metrics = {"validation": {"non_leak_auc": 0.4792}}
    predictor._validation_cache = None
    status = predictor.validation_status()
    assert status["ok"] is False
    assert predictor.model_metrics["validation"]["non_leak_auc"] < 0.7


def test_live_gate_rejects_a_benchmark_that_misses_its_fp_budget(monkeypatch):
    from ai.ai_engine import MLRiskPredictor

    predictor = MLRiskPredictor()
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    predictor.model_metrics = {
        "threshold": 0.9,
        "benchmark_validation": {
            "auc_wallet": 0.95,
            "false_positive_rate": 0.40,
            "fp_budget": 0.02,
            "min_auc": 0.85,
        },
    }
    predictor._validation_cache = None
    status = predictor.validation_status()
    assert status["source"] == "behaviour_benchmark"
    assert status["ok"] is False


def test_live_gate_accepts_a_benchmark_within_budget(monkeypatch):
    from ai.ai_engine import MLRiskPredictor

    predictor = MLRiskPredictor()
    monkeypatch.setenv("ML_SCORING_MODE", "live")
    predictor.model_metrics = {
        "threshold": 0.99,
        "benchmark_validation": {
            "auc_wallet": 0.95,
            "false_positive_rate": 0.02,
            "fp_budget": 0.02,
            "min_auc": 0.85,
        },
    }
    predictor._validation_cache = None
    status = predictor.validation_status()
    assert status["ok"] is True
    assert status["source"] == "behaviour_benchmark"


# ------------------------------------------------- B-PRF-9 units + coverage


def test_pipeline_confidence_is_always_unit_interval(db=None):
    from backend.app.wallet_intelligence import _confidence

    assert _confidence({}, 1000) <= 1.0
    assert _confidence({"breakdown": {"money_laundering": {"detected": True}}}, 50) <= 1.0
    # Confidence belongs to the layer that decided. With no rule fired and an
    # eligible ML fraud verdict, the ML margin is the honest number.
    eligible = {
        "breakdown": {
            "ml_prediction": {"ml_available": True, "ml_decision_eligible": True,
                              "ml_direction": "fraud", "ml_confidence": 0.42}
        }
    }
    assert _confidence(eligible, 0) == 0.42
    # A rules verdict does not borrow the ML margin: that produced "confidence
    # 6%" on a 78% rule-based score.
    rules = {
        "breakdown": {
            "money_laundering": {"detected": True, "confidence": 0.8},
            "ml_prediction": {"ml_available": True, "ml_decision_eligible": True,
                              "ml_direction": "legit", "ml_confidence": 0.05},
        }
    }
    assert _confidence(rules, 5) > 0.5
