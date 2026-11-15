"""Unit tests for `ai/ai_engine.py` (MLRiskPredictor, MultiAgentDetectionEngine)."""
import os
import sys
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

import ai.ai_engine
from ai.ai_engine import MLRiskPredictor, MultiAgentDetectionEngine
from ai.feature_extractor import extract_transaction_features
from app.core.config import MODEL_DIRECTORY


def _fresh_predictor():
    MLRiskPredictor._initialized = False
    MLRiskPredictor._instance = None
    return MLRiskPredictor()


def _sample_transactions():
    base = datetime(2025, 1, 1, tzinfo=timezone.utc)
    txn = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"
    peer = "0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890"
    sent, received = [], []
    base2 = base + timedelta(hours=1)
    for i in range(20):
        sent.append({
            "tx_hash": f"0x{i:064x}", "from_address": txn, "to_address": peer,
            "value": 1.5, "category": "external", "timestamp": (base + timedelta(hours=i)).isoformat(),
        })
        received.append({
            "tx_hash": f"0x{i:064x}", "from_address": peer, "to_address": txn,
            "value": 2.0, "category": "external",
            "timestamp": (base2 + timedelta(minutes=3 * i)).isoformat(),
        })
    for i in range(5):
        sent.append({
            "tx_hash": f"0x{1000 + i:064x}", "from_address": txn, "to_address": peer,
            "value": 10.0, "category": "erc20",
            "timestamp": (base + timedelta(hours=i)).isoformat(),
        })
    return sent + received


def _wallet():
    return "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"


class TestMLRiskPredictor:

    def test_singleton_pattern(self):
        first = MLRiskPredictor()
        second = MLRiskPredictor()
        assert first is second

    def test_artifacts_load_without_artifacts(self):
        ai.ai_engine.MODEL_DIRECTORY = "v_nonexistent_dir"
        try:
            predictor = _fresh_predictor()
            assert predictor.is_available is False
            assert predictor.model is None
            assert predictor.scaler is None
        finally:
            ai.ai_engine.MODEL_DIRECTORY = MODEL_DIRECTORY

    def test_artifacts_load_committed_model(self):
        predictor = _fresh_predictor()
        assert predictor.is_available is True
        assert predictor.model is not None
        assert predictor.scaler is not None
        assert predictor.feature_names is not None

    def test_model_has_43_features(self):
        predictor = _fresh_predictor()
        assert isinstance(predictor.feature_names, (list, tuple))
        assert len(predictor.feature_names) == 43

    def test_decision_threshold_in_range(self):
        predictor = _fresh_predictor()
        assert isinstance(predictor.decision_threshold, float)
        assert 0.0 <= predictor.decision_threshold <= 1.0

    def test_predict_risk_with_transactions(self):
        predictor = _fresh_predictor()
        transactions = _sample_transactions()
        result = predictor.predict_risk(_wallet(), transactions)
        assert result["ml_available"] is True
        assert 0.0 <= result["ml_score"] <= 100.0
        assert 0.0 <= result["ml_confidence"] <= 1.0
        assert isinstance(result["ml_reason"], str)

    def test_predict_risk_without_transactions(self):
        predictor = _fresh_predictor()
        result = predictor.predict_risk(_wallet(), [])
        assert result["ml_available"] is False
        assert result["ml_score"] == 0.0
        assert result["ml_confidence"] == 0.0
        assert "no transactions" in result["ml_reason"].lower()

    def test_predict_risk_features_match_training(self):
        predictor = _fresh_predictor()
        transactions = _sample_transactions()
        features_df = extract_transaction_features(_wallet(), transactions)
        aligned = predictor._align_features(features_df)
        assert list(aligned.columns) == predictor.feature_names
        assert aligned.shape == (1, 43)

    def test_predict_risk_is_float_serializable(self):
        predictor = _fresh_predictor()
        result = predictor.predict_risk(_wallet(), _sample_transactions())
        assert isinstance(result["ml_score"], (int, float))
        assert isinstance(result["ml_confidence"], (int, float))

    def test_predict_risk_after_reload(self):
        predictor = _fresh_predictor()
        transactions = _sample_transactions()
        before = predictor.predict_risk(_wallet(), transactions)
        predictor.reload()
        assert predictor.is_available is True
        after = predictor.predict_risk(_wallet(), transactions)
        assert before["ml_score"] == pytest.approx(after["ml_score"], abs=1e-9)


class TestMultiAgentDetectionEngine:

    def test_analyze_wallet_returns_full_structure(self):
        engine = MultiAgentDetectionEngine(database_session=None)
        result = engine.analyze_wallet(_wallet(), _sample_transactions())
        assert isinstance(result["total_score"], (int, float))
        assert result["risk_level"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
        assert isinstance(result["breakdown"], dict)
        assert isinstance(result["breakdown"]["ml_prediction"], dict)
        assert isinstance(result["detection_count"], int)
        assert isinstance(result["ai_insight"], str)
        assert isinstance(result["suggested_actions"], list)

    def test_analyze_wallet_no_address(self):
        engine = MultiAgentDetectionEngine(database_session=None)
        result = engine.analyze_wallet(None, _sample_transactions())
        assert result["total_score"] == 0.0
        assert result["risk_level"] == "LOW"
        assert isinstance(result["breakdown"]["ml_prediction"], dict)

    def test_engine_ml_fallback(self):
        ai.ai_engine.MODEL_DIRECTORY = "v_nonexistent_dir"
        try:
            MLRiskPredictor._initialized = False
            MLRiskPredictor._instance = None
            engine = MultiAgentDetectionEngine(database_session=None)
            assert engine.ml_predictor.is_available is False
            result = engine.analyze_wallet(_wallet(), _sample_transactions())
            assert isinstance(result["total_score"], (int, float))
            assert 0.0 <= result["total_score"] <= 99.0
            assert result["risk_level"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
        finally:
            ai.ai_engine.MODEL_DIRECTORY = MODEL_DIRECTORY

    def test_total_score_bounded_0_99(self):
        engine = MultiAgentDetectionEngine(database_session=None)
        result = engine.analyze_wallet(_wallet(), _sample_transactions())
        assert 0.0 <= result["total_score"] <= 99.0

    def test_agent_detection_categories(self):
        engine = MultiAgentDetectionEngine(database_session=None)
        result = engine.analyze_wallet(_wallet(), _sample_transactions())
        for category in ("money_laundering", "wash_trading", "scam"):
            assert category in result["breakdown"]
            assert isinstance(result["breakdown"][category], dict)
            assert "detected" in result["breakdown"][category]

    def test_agent_weathers_deep_scan_when_low(self):
        engine = MultiAgentDetectionEngine(database_session=None)
        low_risk = _sample_transactions()[:4]
        result = engine.analyze_wallet(_wallet(), low_risk)
        assert isinstance(result["total_score"], (int, float))
        assert result["risk_level"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
