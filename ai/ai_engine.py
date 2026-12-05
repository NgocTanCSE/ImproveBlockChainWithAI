"""Multi-Agent AI Detection Engine for blockchain fraud detection."""

import logging
import os
import json
import hashlib
import re
import threading
import warnings
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Any, Tuple, Optional
from collections import defaultdict

import pandas as pd
import numpy as np
import joblib
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ai.feature_extractor import extract_transaction_features
from app.core.config import (
    MODEL_DIRECTORY,
    RISK_MODEL_FILENAME,
    SCALER_FILENAME,
    FEATURES_FILENAME,
    DECISION_THRESHOLD_FILENAME
)

logger = logging.getLogger(__name__)

DUST_WEI = 10**12  # 1e-6 ETH
WEI_PER_ETH = 10**18
ML_LIVE_MIN_NON_LEAK_AUC = 0.70


def _num(value: Any, default: float = 0.0) -> float:
    """Coerce SQLAlchemy ``Decimal`` / numpy scalars / strings to a native float.

    SQLAlchemy returns ``DECIMAL`` columns as :class:`decimal.Decimal`, and the
    detection heuristics used to reject those with ``isinstance(v, (int, float))``
    — silently disabling structuring and honeypot detection in production. This
    helper is the single conversion point so every detector sees a float.
    """
    if value is None:
        return default
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if hasattr(value, "item"):  # numpy scalar (np.float64, np.int64, ...)
        try:
            return float(value.item())
        except (TypeError, ValueError):
            return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _value_wei(tx: Dict[str, Any]) -> float:
    """Return a transaction value in wei.

    DB rows always carry wei. Legacy fixtures carry ETH as a float. The unit is
    derived explicitly: integers are wei, floats at or above ``DUST_WEI`` are wei,
    and smaller floats are ETH. Callers that know the unit can pass ``value_wei``
    or ``value_eth`` to bypass the inference.
    """
    if tx.get("value_wei") is not None:
        return _num(tx.get("value_wei"))
    if tx.get("value_eth") is not None:
        return _num(tx.get("value_eth")) * WEI_PER_ETH
    value = tx.get("value", 0)
    numeric = _num(value)
    if isinstance(value, int) and not isinstance(value, bool):
        return numeric
    if numeric >= DUST_WEI:
        return numeric
    return numeric * WEI_PER_ETH


def _value_eth(tx: Dict[str, Any]) -> float:
    """Return a transaction value in ETH."""
    return _value_wei(tx) / WEI_PER_ETH


class MLRiskPredictor:
    """
    Machine Learning-based risk predictor using trained Random Forest model.
    Thread-safe singleton with atomic reload capability.
    """

    _instance: Optional['MLRiskPredictor'] = None
    _lock: threading.Lock = threading.Lock()
    _initialized: bool = False

    def __new__(cls):
        """Thread-safe singleton pattern."""
        with cls._lock:
            if cls._instance is None:
                cls._instance = super().__new__(cls)
            return cls._instance

    def __init__(self):
        with MLRiskPredictor._lock:
            if MLRiskPredictor._initialized:
                return
            self._init_artifacts()
            MLRiskPredictor._initialized = True

    def _init_artifacts(self) -> None:
        self.model = None
        self.scaler = None
        self.feature_names = None
        self.decision_threshold = 0.5
        self.is_available = False
        self.model_dir = None
        self.model_metrics: Dict[str, Any] = {}
        self.artifact_sklearn = None
        self.artifact_warnings: List[str] = []
        self._load_model_artifacts()

    def health(self) -> Dict[str, Any]:
        """Expose model provenance so the UI can show honest scoring metadata."""
        try:
            import sklearn as _sk
            runtime_version = getattr(_sk, "__version__", None)
        except Exception:
            runtime_version = None

        artifact_version = (
            self.artifact_sklearn
            or self.model_metrics.get("sklearn_version")
            or self.model_metrics.get("runtime_sklearn")
            or None
        )
        metrics = self.model_metrics or {}
        model_version = (
            metrics.get("version")
            or metrics.get("timestamp")
            or (os.path.basename(self.model_dir) if self.model_dir else None)
        )
        feature_names = [str(name) for name in (self.feature_names or [])]
        feature_version = (
            hashlib.sha256("\n".join(feature_names).encode("utf-8")).hexdigest()[:16]
            if feature_names
            else None
        )
        return {
            "available": bool(self.is_available),
            "model_dir": self.model_dir,
            "model_version": model_version,
            "feature_version": feature_version,
            "trained_at": metrics.get("timestamp"),
            "runtime_sklearn": runtime_version,
            "artifact_sklearn": artifact_version,
            "version_mismatch": bool(
                (artifact_version and runtime_version and str(artifact_version) != str(runtime_version))
                or any("InconsistentVersionWarning" in message for message in self.artifact_warnings)
            ),
            "artifact_warnings": self.artifact_warnings,
            "decision_threshold": float(self.decision_threshold or 0.0),
            "n_features": int(metrics.get("n_features") or (len(self.feature_names) if self.feature_names else 0)),
            "metrics": {
                key: metrics.get(key)
                for key in ("accuracy", "precision", "recall", "f1_score", "cv_f1")
                if key in metrics
            },
            "validation": (metrics.get("validation") or {}),
        }

    def reload(self) -> None:
        """Atomically reload model artifacts (thread-safe). Safe to call after retrain."""
        with MLRiskPredictor._lock:
            MLRiskPredictor._initialized = False
            self._init_artifacts()

    def _load_model_artifacts(self) -> None:
        """Attempt to load trained model, scaler, and feature names."""
        try:
            # ai_engine.py now lives in the top-level `ai/` package; model
            # artifacts (.pkl) co-locate in the same directory.
            base_dir = os.path.dirname(os.path.abspath(__file__))
            model_dir = os.path.join(base_dir, MODEL_DIRECTORY)
            active_link = os.path.join(model_dir, "current")
            if os.path.isdir(active_link) or os.path.islink(active_link):
                model_dir = os.path.realpath(active_link)

            model_path = os.path.join(model_dir, RISK_MODEL_FILENAME)
            scaler_path = os.path.join(model_dir, SCALER_FILENAME)
            features_path = os.path.join(model_dir, FEATURES_FILENAME)
            threshold_path = os.path.join(model_dir, DECISION_THRESHOLD_FILENAME)

            if not all(os.path.exists(p) for p in [model_path, scaler_path, features_path]):
                logger.warning(f"Model artifacts not found in {model_dir}. ML predictions disabled.")
                return

            with warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always")
                self.model = joblib.load(model_path)
                self.scaler = joblib.load(scaler_path)
                self.feature_names = joblib.load(features_path)

            self.artifact_warnings = [str(item.message) for item in caught]
            for message in self.artifact_warnings:
                match = re.search(r"from version ([\d.]+)", message)
                if match:
                    self.artifact_sklearn = match.group(1)
                    break

            self.is_available = True
            self.model_dir = model_dir
            if os.path.exists(threshold_path):
                self.decision_threshold = joblib.load(threshold_path)

            metrics_path = os.path.join(model_dir, "model_metrics.json")
            if os.path.exists(metrics_path):
                try:
                    with open(metrics_path, "r", encoding="utf-8") as fh:
                        self.model_metrics = json.load(fh) or {}
                except Exception as metrics_error:
                    logger.warning("Could not read model metrics from %s: %s", metrics_path, metrics_error)

            logger.info(f"ML model loaded successfully from {model_dir}")
            logger.info(f"Model expects {len(self.feature_names)} features, threshold={self.decision_threshold}")

        except Exception:
            # Surface enough context that any future load failure (e.g. the
            # historical "Failed to load ML model: 118") is diagnosable from one
            # paste: the expected directory, sklearn/joblib versions (pickle-ABI
            # mismatch is the usual culprit) and which .pkl files are present.
            try:
                import sklearn as _sk
                import joblib as _jl
                _versions = f"sklearn={getattr(_sk, '__version__', '?')} joblib={getattr(_jl, '__version__', '?')}"
            except Exception:
                _versions = "sklearn/joblib versions unavailable"
            _files = {
                n: os.path.exists(p)
                for n, p in (
                    ("model", model_path),
                    ("scaler", scaler_path),
                    ("features", features_path),
                    ("threshold", threshold_path),
                )
            }
            logger.exception(
                "Failed to load ML model artifacts from %s (full traceback for diagnosis). %s files_exist=%s",
                model_dir, _versions, _files,
            )
            # Self-heal: a committed .pkl can be ABI-incompatible with the
            # runtime image (e.g. it was trained under numpy 2.x / a newer
            # joblib while the image pins numpy 1.26.4, surfacing as
            # KeyError: 118 on a numpy/sklearn.tree array opcode). Re-train a
            # fresh model IN-MEMORY with the runtime's own packages so the
            # pickle stream is never loaded -> the pickle ABI always matches.
            # Lazy (runs once, only on load failure), cached on the singleton,
            # and never raises to the caller: if even the in-memory retrain
            # fails, ML simply stays off and risk analysis falls back to
            # heuristics / Blacklist rules (no regression).
            try:
                self._train_in_memory_model()
            except Exception as me:
                logger.warning(
                    "ML self-heal (in-memory retrain) failed (%s); ML scoring "
                    "stays OFF, risk analysis continues on heuristic/Blacklist rules.",
                    me,
                )

    def _train_in_memory_model(self) -> None:
        """Train a RandomForest in-memory with the RUNTIME packages and wire it
        onto the singleton.

        Used when the committed .pkl fails to load due to a numpy/sklearn/joblib
        pickle-ABI mismatch (e.g. KeyError: 118). Training with the exact same
        packages that perform inference guarantees a loadable, compatible model
        without touching the committed .pkl or changing dependency pins.
        """
        from app.core.config import DATASET_PATH
        from ai.train_model import (
            load_dataset,
            preprocess_features,
            train_model as _train,
        )
        base_dir = os.path.dirname(os.path.abspath(__file__))
        csv_path = os.path.join(base_dir, DATASET_PATH)
        if not os.path.exists(csv_path):
            raise FileNotFoundError(
                f"ML self-heal cannot run: training dataset not found at {csv_path}"
            )
        dataset = load_dataset(csv_path)
        features, labels = preprocess_features(dataset)
        # Uses train_model.py's default config (RandomForest, n_estimators=500,
        # max_depth=20, SMOTE). Trained IN-MEMORY only — never written back to the
        # committed .pkl, so the on-disk artifact is untouched if the user later
        # regenerates it with a compatible env.
        model, scaler, metrics = _train(features, labels)
        # Mirror the committed model's schema exactly: same 43 features, same
        # order, same scaler shape -> predict_risk aligns without code changes.
        self.model = model
        self.scaler = scaler
        self.feature_names = list(features.columns)
        self.decision_threshold = metrics.get(
            "decision_threshold", self.decision_threshold
        )
        self.is_available = True
        logger.info(
            "ML self-heal OK: trained fallback RandomForest in-memory on "
            "%d rows x %d features with runtime packages (no .pkl ABI issue). "
            "decision_threshold=%.3f",
            len(features), len(self.feature_names), self.decision_threshold,
        )

    def scoring_mode(self) -> str:
        """Return the configured ML mode; anything but ``live`` is shadow."""
        mode = (os.environ.get("ML_SCORING_MODE") or "shadow").strip().lower()
        return mode if mode in ("shadow", "live") else "shadow"

    def validation_status(self) -> Dict[str, Any]:
        """Summarise whether model metrics clear the live-decision gate."""
        validation = (self.model_metrics or {}).get("validation") or {}
        non_leak_auc = validation.get("non_leak_auc")
        try:
            non_leak_auc = float(non_leak_auc) if non_leak_auc is not None else None
        except (TypeError, ValueError):
            non_leak_auc = None

        requires = (os.environ.get("ML_LIVE_REQUIRES_VALIDATION") or "1").strip() != "0"
        auc_ok = bool(non_leak_auc is not None and non_leak_auc >= ML_LIVE_MIN_NON_LEAK_AUC)

        if not requires:
            return {
                "ok": True,
                "non_leak_auc": non_leak_auc,
                "required_auc": ML_LIVE_MIN_NON_LEAK_AUC,
                "reason": "ML_LIVE_REQUIRES_VALIDATION=0",
            }
        if non_leak_auc is None:
            return {
                "ok": False,
                "non_leak_auc": None,
                "required_auc": ML_LIVE_MIN_NON_LEAK_AUC,
                "reason": "metrics missing non_leak_auc",
            }
        return {
            "ok": auc_ok,
            "non_leak_auc": non_leak_auc,
            "required_auc": ML_LIVE_MIN_NON_LEAK_AUC,
            "reason": (
                "non_leak_auc meets minimum"
                if auc_ok
                else "non_leak_auc below minimum; model is synthetic benchmark only"
            ),
        }

    def predict_risk(
        self,
        wallet_address: str,
        transactions: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """
        Predict fraud probability using the trained ML model.

        ``ml_confidence`` is the decision margin around the threshold, not a
        measure of how legitimate a wallet is: 0.0 exactly at the threshold and
        1.0 at the extreme.

        Args:
            wallet_address: Target wallet address
            transactions: List of transaction dictionaries

        Returns:
            Dictionary with ml score/probability/threshold, decision direction,
            margin confidence, availability and validation gate fields.
        """
        validation = self.validation_status()
        mode = self.scoring_mode()

        if not self.is_available or not transactions:
            return {
                'ml_score': 0.0,
                'ml_confidence': 0.0,
                'ml_probability': 0.0,
                'ml_threshold': float(self.decision_threshold or 0.0),
                'ml_direction': 'legit',
                'ml_available': False,
                'ml_decision_eligible': False,
                'ml_mode': mode,
                'ml_validation': validation,
                'ml_reason': 'Model not available or no transactions'
            }
        try:
            # Extract features from transactions
            features_df = extract_transaction_features(wallet_address, transactions)

            # Align features with training schema
            aligned_features = self._align_features(features_df)

            # Scale features
            scaled_features = self.scaler.transform(aligned_features)

            # Predict probability
            fraud_proba = self.model.predict_proba(scaled_features)[0]

            # Index 1 is usually the "fraud" class probability
            fraud_probability = float(fraud_proba[1]) if len(fraud_proba) > 1 else float(fraud_proba[0])

            # Convert to 0-100 score
            ml_score = fraud_probability * 100.0

            threshold = float(self.decision_threshold or 0.0)
            norm = max(threshold, 1.0 - threshold)
            margin = abs(fraud_probability - threshold) / norm if norm > 0 else 0.0
            confidence = float(min(max(margin, 0.0), 1.0))
            direction = 'fraud' if fraud_probability >= threshold else 'legit'
            eligible = bool(mode == 'live' and validation.get('ok'))

            logger.info(
                "ML prediction for %s...: p=%.4f threshold=%.4f direction=%s margin=%.4f mode=%s eligible=%s",
                wallet_address[:10], fraud_probability, threshold, direction,
                confidence, mode, eligible,
            )

            return {
                'ml_score': float(ml_score),
                'ml_confidence': float(confidence),
                'ml_probability': float(fraud_probability),
                'ml_threshold': threshold,
                'ml_direction': direction,
                'ml_available': True,
                'ml_decision_eligible': eligible,
                'ml_mode': mode,
                'ml_validation': validation,
                'ml_reason': f'Random Forest prediction: {fraud_probability:.2%} fraud probability'
            }

        except Exception as e:
            logger.warning(f"ML prediction failed for {wallet_address}: {e}")
            return {
                'ml_score': 0.0,
                'ml_confidence': 0.0,
                'ml_probability': 0.0,
                'ml_threshold': float(self.decision_threshold or 0.0),
                'ml_direction': 'legit',
                'ml_available': False,
                'ml_decision_eligible': False,
                'ml_mode': mode,
                'ml_validation': validation,
                'ml_reason': f'Prediction error: {str(e)}'
            }

    def _align_features(self, features_df: pd.DataFrame) -> pd.DataFrame:
        """
        Align extracted features with the model's expected feature schema.

        Handles missing columns and extra columns gracefully.
        """
        aligned = pd.DataFrame(columns=self.feature_names)

        for col in self.feature_names:
            if col in features_df.columns:
                aligned[col] = features_df[col].values
            else:
                aligned[col] = 0.0

        # Fill any NaN values
        aligned = aligned.fillna(0.0)

        return aligned


# Known Mixer/Tumbler addresses (lowercase)
KNOWN_MIXERS = {
    '0x722122df12d4e14e13ac3b6895a86e84145b6967',  # Tornado Cash 1
    '0xdd4c48c0b24039969fc16d1cdf626eab821d3384',  # Tornado Cash 2
    '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',  # Tornado Cash 3
    '0xd96f2b1c14db8458374d9aca76e26c3d18364307',  # Tornado Cash 4
}

# Risk score thresholds
RISK_THRESHOLD_CRITICAL = 90
RISK_THRESHOLD_HIGH = 70
RISK_THRESHOLD_MEDIUM = 50


class MultiAgentDetectionEngine:
    """
    Advanced fraud detection engine using multiple specialized agents.

    Each agent focuses on a specific attack pattern:
    - Money Laundering Agent: Structuring, mixer usage
    - Wash Trading Agent: Cycle detection, bot behavior
    - Scam Agent: Honeypot detection, blacklist matching
    """

    def __init__(self, database_session: Session = None):
        """
        Initialize detection engine with ML predictor and AI analyst.

        Args:
            database_session: Optional SQLAlchemy session for blacklist checking
        """
        self.db_session = database_session
        self.ml_predictor = MLRiskPredictor()
        # Cloudflare Workers AI LLM is reserved for CHAT only (main.py answer_dashboard_question).
        # Risk scoring & insight are now fully LOCAL (see _build_local_insight).
        logger.info(f"Multi-Agent Detection Engine initialized (ML: {self.ml_predictor.is_available}) [Cloudflare Workers AI chat-only]")


    def analyze_wallet(
        self,
        wallet_address: str,
        transactions: List[Dict[str, Any]],
        wallet_age_days: int = None
    ) -> Dict[str, Any]:
        """
        Perform comprehensive risk analysis on a wallet.

        Args:
            wallet_address: Target wallet address
            transactions: List of transaction dictionaries
            wallet_age_days: Age of wallet in days (optional)

        Returns:
            Detailed risk analysis with breakdown by detection type
        """
        if not wallet_address:
            return {"total_score": 0.0, "risk_level": "LOW", "breakdown": {
                "money_laundering": {"detected": False, "confidence": 0.0, "reasons": []},
                "wash_trading": {"detected": False, "confidence": 0.0, "reasons": []},
                "scam": {"detected": False, "confidence": 0.0, "reasons": []},
                "ml_prediction": {"ml_score": 0.0, "ml_confidence": 0.0, "ml_probability": 0.0,
                                  "ml_threshold": 0.44, "ml_direction": "legit",
                                  "ml_available": False, "ml_decision_eligible": False,
                                  "ml_reason": "No address provided"},
            }}
        normalized_address = wallet_address.lower()

        # Calculate wallet age from transactions only when the caller did not
        # supply one; an explicit 0 (brand-new wallet) must be preserved.
        if wallet_age_days is None and transactions:
            wallet_age_days = self._calculate_wallet_age(transactions)
        if wallet_age_days is None:
            wallet_age_days = 365

        # Run all detection agents
        laundering_result = self.detect_money_laundering(transactions, normalized_address)
        wt_result = self.detect_wash_trading(transactions, normalized_address)
        scam_result = self.detect_scam_behavior(
            transactions,
            normalized_address,
            wallet_age_days
        )

        # Run ML-based prediction
        ml_prediction = self.ml_predictor.predict_risk(normalized_address, transactions)

        # Aggregate risk score (blend heuristics + ML)
        final_risk = self.aggregate_risk(
            laundering_result=laundering_result,
            wt_result=wt_result,
            scam_result=scam_result,
            ml_prediction=ml_prediction,
            transactions=transactions
        )

        # Step 5: Advanced AI Analyst Reasoning (using Cloudflare Workers AI API)
        final_risk['suggested_actions'] = []
        deep_scan_results = None
        
        # Trigger deep scan if risk is significant
        if final_risk['total_score'] >= 40 or final_risk['detection_count'] > 0:
            try:
                from ai.deep_scan_service import DeepScanService
                deep_scanner = DeepScanService()
                deep_scan_results = deep_scanner.perform_deep_scan(transactions, normalized_address)
                final_risk['deep_scan'] = deep_scan_results
            except Exception as scan_error:
                logger.warning("Deep scan unavailable: %s", scan_error)
                final_risk['deep_scan'] = None

        if final_risk['total_score'] >= 20 or final_risk['detection_count'] > 0:
            logger.info(f"Building LOCAL insight for {normalized_address[:10]}... (Cloudflare Workers AI chat-only)")
            
            # Tối ưu hóa: Tạo bản tóm tắt giao dịch thay vì gửi JSON thô
            total_sent = sum(float(tx.get('value', 0)) for tx in transactions if tx.get('from_address', '').lower() == normalized_address)
            total_received = sum(float(tx.get('value', 0)) for tx in transactions if tx.get('to_address', '').lower() == normalized_address)
            
            # Lấy 5 giao dịch lớn nhất để AI chú ý
            top_txs = sorted(transactions, key=lambda x: float(x.get('value', 0)), reverse=True)[:5]
            top_txs_summary = "\n".join([f"- Tx {tx.get('tx_hash', 'N/A')[:10]}: {float(tx.get('value', 0))/10**18:.4f} ETH" for tx in top_txs])

            summary_str = f"""
            - Tổng giao dịch: {len(transactions)}
            - Tuổi ví: {wallet_age_days} ngày
            - Tổng gửi: {total_sent/10**18:.4f} ETH
            - Tổng nhận: {total_received/10**18:.4f} ETH
            - Top giao dịch giá trị cao:
            {top_txs_summary}
            - Kết quả quét sâu: {json.dumps(deep_scan_results, ensure_ascii=False) if deep_scan_results else "Không có"}
            """

            # LOCAL (offline) insight builder - replaces Cloudflare Workers AI analyze_threat.
            # Cloudflare Workers AI LLM is now CHAT-only (main.py). Derives ai_insight +
            # suggested_actions from the LOCAL breakdown + deep_scan (zero external).
            local_insight, local_actions = self._build_local_insight(
                final_risk, deep_scan_results, wallet_age_days)
            final_risk['ai_insight'] = local_insight
            final_risk['suggested_actions'] = local_actions
        else:
            final_risk['ai_insight'] = "Vòng ngoài chưa phát hiện dấu hiệu rủi ro đáng kể. Ví có vẻ an toàn."

        # Always return an actionable recommendation. Previously LOW-risk
        # wallets came back with suggested_actions=[] because only the insight
        # branch (score >= 20) populated it.
        if not final_risk.get('suggested_actions'):
            _level = str(final_risk.get('risk_level', 'LOW'))
            final_risk['suggested_actions'] = (
                ['BLOCK_WALLET'] if _level in ('HIGH', 'CRITICAL')
                else ['ESCALATE'] if _level == 'MEDIUM'
                else ['MONITOR']
            )

        logger.info(
            f"Risk analysis complete for {normalized_address[:10]}... "
            f"Score: {final_risk['total_score']} | Actions: {final_risk['suggested_actions']}"
        )

        return final_risk

    def _build_local_insight(self, final_risk: Dict[str, Any], deep_scan_results, wallet_age_days):
        """Local (offline) NLG insight builder - replaces Cloudflare Workers AI analyze_threat.
        Derives a human-readable ai_insight + rule-driven suggested_actions from
        the local heuristic/ML breakdown + deep_scan. ZERO external requests.
        Returns (ai_insight: str, suggested_actions: list[str])."""
        breakdown = final_risk.get('breakdown', {}) or {}
        score = float(final_risk.get('total_score', 0.0) or 0.0)   # 0..100 scale
        level = str(final_risk.get('risk_level', 'LOW'))
        det = int(final_risk.get('detection_count', 0) or 0)
        reasons = []
        for cat, info in breakdown.items():
            if not isinstance(info, dict):
                continue
            if cat == 'ml_prediction':
                # ml_score is already a 0-100 score (probability * 100).
                # The old code multiplied by 100 again -> "3069%".
                if info.get('ml_available') and _num(info.get('ml_score', 0)) > 0:
                    reasons.append(f"ML fraud probability ({_num(info.get('ml_score', 0)):.1f}%)")
            elif info.get('detected'):
                conf = float(info.get('confidence', 0) or 0) * 100
                reasons.append(f"{cat.replace('_', ' ')} ({conf:.0f}%)")
        if deep_scan_results:
            reasons.append(str(deep_scan_results.get('summary', 'deep scan flagged anomalies')))
        if reasons:
            insight = f"Điểm rủi ro {score:.1f}% (Mức {level}) từ {det} tín hiệu; " + "; ".join(reasons)
        else:
            insight = f"Không có tín hiệu rủi ro (score={score:.1f}%, mức {level}). Ví dường như an toàn."
        if level in ('HIGH', 'CRITICAL') or score >= 80:
            actions = ['BLOCK_WALLET']
        elif level == 'MEDIUM' or score >= 50:
            actions = ['ESCALATE']
        else:
            actions = ['MONITOR']
        return insight, actions

    def detect_money_laundering(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str
    ) -> Dict[str, Any]:
        """
        Detect money laundering patterns.

        Patterns detected:
        1. Structuring: Multiple similar-value transactions in short time
        2. Mixer usage: Interaction with known Tornado Cash addresses
        3. Cross-Chain Structuring: Rapid movement of funds across multiple chains (e.g. Ethereum to BSC)

        Args:
            transactions: Transaction list
            target_address: Wallet being analyzed

        Returns:
            Detection result with reasons
        """
        detected = False
        reasons = []
        confidence = 0.0

        # Filter outgoing transactions
        outgoing = [
            tx for tx in transactions
            if tx.get('from_address', '').lower() == target_address
        ]

        if not outgoing:
            return {
                'detected': False,
                'confidence': 0.0,
                'reasons': []
            }

        # Pattern 1: Structuring detection
        structuring_detected = self._detect_structuring(outgoing)
        if structuring_detected:
            detected = True
            reasons.append("Structuring: Multiple similar transactions in short timeframe")
            confidence = max(confidence, 0.85)

        # Pattern 2: Mixer interaction
        mixer_detected = self._detect_mixer_usage(outgoing)
        if mixer_detected:
            detected = True
            reasons.append("Mixer interaction: address category=mixer")
            confidence = max(confidence, 0.95)

        # Pattern 3: Cross-chain hopping (value + time + multiple chains)
        chain_hop_detected = self._detect_chain_hopping(transactions, target_address)
        if chain_hop_detected:
            detected = True
            reasons.append("Chain Hopping: rapid cross-chain movement of funds")
            confidence = max(confidence, 0.75)

        return {
            'detected': detected,
            'confidence': confidence,
            'reasons': reasons
        }

    def detect_wash_trading(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str
    ) -> Dict[str, Any]:
        """
        Detect wash trading and market manipulation.

        Patterns detected:
        1. Cycle detection: A→B→A patterns
        2. High frequency: Bot-like trading behavior

        Args:
            transactions: Transaction list
            target_address: Wallet being analyzed

        Returns:
            Detection result with reasons
        """
        detected = False
        reasons = []
        confidence = 0.0

        if not transactions:
            return {
                'detected': False,
                'confidence': 0.0,
                'reasons': []
            }

        # Pattern 1: Cycle detection
        cycle_detected = self._detect_cycles(transactions, target_address)
        if cycle_detected:
            detected = True
            reasons.append("Cycle Trading: Reciprocal transactions detected")
            confidence = max(confidence, 0.75)

        # Pattern 2: High frequency trading
        high_freq_detected = self._detect_high_frequency(transactions)
        if high_freq_detected:
            detected = True
            reasons.append("Bot Behavior: Extremely high transaction frequency")
            confidence = max(confidence, 0.80)

        return {
            'detected': detected,
            'confidence': confidence,
            'reasons': reasons
        }

    def detect_scam_behavior(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str,
        wallet_age_days: int
    ) -> Dict[str, Any]:
        """
        Detect scam and honeypot patterns.

        Patterns detected:
        1. New wallet + large funds: Disposable wallet pattern
        2. Blacklist match: Known scam address

        Args:
            transactions: Transaction list
            target_address: Wallet being analyzed
            wallet_age_days: Age of wallet in days

        Returns:
            Detection result with reasons
        """
        detected = False
        reasons = []
        confidence = 0.0

        # Pattern 1: Honeypot detection (new wallet + large funds)
        honeypot_detected = self._detect_honeypot(
            transactions,
            target_address,
            wallet_age_days
        )
        if honeypot_detected:
            detected = True
            reasons.append("Honeypot: New wallet with large incoming funds")
            confidence = max(confidence, 0.70)

        # Pattern 2: Blacklist check
        blacklist_detected = self._check_blacklist(target_address)
        if blacklist_detected:
            detected = True
            reasons.append("Blacklist Match: Address flagged in database")
            confidence = 1.0  # Absolute certainty

        return {
            'detected': detected,
            'confidence': confidence,
            'reasons': reasons
        }

    def aggregate_risk(
        self,
        laundering_result: Dict[str, Any],
        wt_result: Dict[str, Any],
        scam_result: Dict[str, Any],
        ml_prediction: Dict[str, Any] = None,
        transactions: List[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Aggregate results from all detection agents and ML model.

        Hybrid scoring policy (single scale, 0-99):
        - Heuristic score is the operational baseline: mixer 95, scam 85,
          structuring 78, wash-trading 72.
        - ML only raises the score when ``ML_SCORING_MODE=live``, validation
          passes, and the probability is at/above the threshold; then
          ``total = max(heuristic, probability * 100)``.
        - In ``shadow`` (default) ML contributes nothing to the score.
        - Blacklist always overrides to 99.

        Args:
            laundering_result: Money laundering detection result
            wt_result: Wash trading detection result
            scam_result: Scam detection result
            ml_prediction: ML model prediction (optional)
            transactions: Original transactions for context

        Returns:
            Final risk assessment with the single-policy score
        """
        heuristic_score = 0
        detection_count = 0
        ml_prediction = ml_prediction or {}
        mode = (ml_prediction.get('ml_mode') or
                (os.environ.get('ML_SCORING_MODE') or 'shadow').strip().lower())
        if mode not in ('shadow', 'live'):
            mode = 'shadow'

        # Check for blacklist (highest priority - overrides everything)
        if scam_result['detected'] and any('Blacklist' in r for r in scam_result['reasons']):
            return {
                'total_score': 99.0,
                'risk_level': 'CRITICAL',
                'breakdown': {
                    'money_laundering': laundering_result,
                    'wash_trading': wt_result,
                    'scam': scam_result,
                    'ml_prediction': ml_prediction
                },
                'detection_count': 1,
                'model': 'Blacklist-Override',
                'ml_contribution': 0.0,
                'heuristic_contribution': 99.0
            }

        # Calculate heuristic score with calibrated per-signal weights.
        laundering_reasons = laundering_result.get('reasons') or []
        laundering_weight = 95.0 if any('Mixer' in r for r in laundering_reasons) else 78.0

        if laundering_result.get('detected'):
            heuristic_score = max(heuristic_score, laundering_weight)
            detection_count += 1

        if wt_result.get('detected'):
            heuristic_score = max(heuristic_score, 72.0)
            detection_count += 1

        if scam_result.get('detected'):
            heuristic_score = max(heuristic_score, 85.0)
            detection_count += 1

        # Bonus for multiple flags
        if detection_count >= 2:
            heuristic_score = min(99.0, heuristic_score + 5.0)

        heuristic_score = float(heuristic_score)

        ml_available = bool(ml_prediction.get('ml_available'))
        ml_score = _num(ml_prediction.get('ml_score', 0))
        ml_confidence = _num(ml_prediction.get('ml_confidence', 0))
        ml_threshold = _num(ml_prediction.get('ml_threshold', 0.5), 0.5)
        ml_probability = _num(ml_prediction.get('ml_probability', ml_score / 100.0))

        validation = ml_prediction.get('ml_validation') or (self.ml_predictor.validation_status()
                                                            if self.ml_predictor else {})
        eligibility = ml_prediction.get('ml_decision_eligible')
        if eligibility is None:
            eligibility = bool(mode == 'live' and validation.get('ok'))
        eligible = bool(ml_available and mode == 'live' and eligibility
                        and ml_probability >= ml_threshold)

        ml_contribution = 0.0
        if eligible:
            ml_points = min(99.0, ml_probability * 100.0)
            if ml_points > heuristic_score:
                ml_contribution = round(ml_points - heuristic_score, 2)
            total_score = max(heuristic_score, ml_points)
        else:
            total_score = heuristic_score

        model_name = 'Hybrid-ML-live' if mode == 'live' else 'Hybrid-ML-shadow'

        # Ensure score is in valid range and native Python float (never numpy).
        total_score = float(max(0.0, min(99.0, total_score)))

        # Determine risk level
        if total_score >= RISK_THRESHOLD_CRITICAL:
            risk_level = 'CRITICAL'
        elif total_score >= RISK_THRESHOLD_HIGH:
            risk_level = 'HIGH'
        elif total_score >= RISK_THRESHOLD_MEDIUM:
            risk_level = 'MEDIUM'
        else:
            risk_level = 'LOW'

        return {
            'total_score': round(total_score, 2),
            'risk_level': risk_level,
            'breakdown': {
                'money_laundering': laundering_result,
                'wash_trading': wt_result,
                'scam': scam_result,
                'ml_prediction': ml_prediction
            },
            'detection_count': detection_count,
            'model': model_name,
            'ml_contribution': ml_contribution,
            'heuristic_contribution': heuristic_score,
            'ml_score': ml_score,
            'ml_confidence': ml_confidence,
            'ml_direction': ml_prediction.get('ml_direction', 'legit'),
            'ml_decision_eligible': eligible,
            'ml_scoring_mode': mode,
        }

    # ==================== PRIVATE HELPER METHODS ====================

    def _detect_structuring(self, outgoing_txs: List[Dict[str, Any]]) -> bool:
        """Detect structuring: >=5 similar payments to the same recipient in 60 min.

        A payroll run to many different recipients must not trigger; only
        repeated payments to one recipient inside a sliding window do.
        """
        if len(outgoing_txs) < 5:
            return False

        by_recipient = defaultdict(list)
        for tx in outgoing_txs:
            recipient = (tx.get('to_address') or '').lower()
            amount = _value_eth(tx)
            if not recipient or amount <= 0:
                continue
            by_recipient[recipient].append((self._parse_timestamp(tx.get('timestamp')), amount))

        window = timedelta(minutes=60)
        for payments in by_recipient.values():
            payments.sort(key=lambda item: item[0])
            for start in range(len(payments) - 4):
                window_payments = [
                    amount for timestamp, amount in payments[start:]
                    if timestamp - payments[start][0] <= window
                ][:5]
                if len(window_payments) < 5:
                    continue
                mean_val = float(np.mean(window_payments))
                if mean_val <= 0:
                    continue
                cv = float(np.std(window_payments)) / mean_val
                if cv < 0.15:
                    return True

        return False

    def _detect_mixer_usage(self, outgoing_txs: List[Dict[str, Any]]) -> bool:
        """Check for transactions to a mixer, DB category first.

        The ``blacklist`` table (category contains mixer) is authoritative. The
        hardcoded set is only a fallback when the DB is unavailable, and the
        fallback is logged.
        """
        candidates = set()
        for tx in outgoing_txs:
            to_addr = (tx.get('to_address') or '').lower()
            if to_addr:
                candidates.add(to_addr)

        if not candidates:
            return False

        if self.db_session:
            try:
                from app.models.models import Blacklist
                hit = (
                    self.db_session.query(Blacklist)
                    .filter(
                        Blacklist.address.in_(candidates),
                        Blacklist.is_active.is_(True),
                        or_(
                            Blacklist.category.ilike('%mixer%'),
                            Blacklist.category.ilike('%tornado%'),
                        ),
                    )
                    .first()
                )
                return hit is not None
            except Exception as e:
                logger.warning("Mixer DB lookup failed (%s); using hardcoded fallback set", e)

        logger.info(
            "Mixer check used hardcoded fallback set (no DB session or DB lookup failed)"
        )
        return bool(candidates & KNOWN_MIXERS)

    def _detect_chain_hopping(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str,
        window_hours: int = 6,
        min_transfers: int = 3,
        min_net_eth: float = 1.0,
        burst_minutes: int = 10,
    ) -> bool:
        """Detect rapid cross-chain movement rather than mere multi-chain use.

        Requires at least two chains plus either:
        - >=3 cross-chain transfers in the last 6h moving >=1 ETH in total, or
        - transfers on 2 chains inside the same 10-minute burst with >=1 ETH.
        """
        events = []
        for tx in transactions:
            chain = tx.get('chain_id') or 'ethereum'
            is_bridge = bool(tx.get('is_bridge') or tx.get('bridge')
                             or tx.get('category') == 'bridge')
            events.append((self._parse_timestamp(tx.get('timestamp')), chain,
                           _value_eth(tx), is_bridge))

        chains = {chain for _, chain, _, _ in events}
        if len(chains) < 2:
            return False

        latest = max(timestamp for timestamp, _, _, _ in events)
        recent = [event for event in events
                  if latest - event[0] <= timedelta(hours=window_hours)]
        bridge_recent = [event for event in recent if event[3]]
        if len(bridge_recent) >= min_transfers:
            if sum(amount for _, _, amount, _ in bridge_recent) >= min_net_eth:
                return True

        burst = timedelta(minutes=burst_minutes)
        ordered = sorted(events, key=lambda item: item[0])
        for start in range(len(ordered)):
            burst_events = [event for event in ordered[start:]
                            if event[0] - ordered[start][0] <= burst]
            burst_chains = {chain for _, chain, _, _ in burst_events}
            burst_eth = sum(amount for _, _, amount, _ in burst_events)
            if len(burst_chains) >= 2 and len(burst_events) >= min_transfers and burst_eth >= min_net_eth:
                return True

        return False

    def _detect_cycles(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str
    ) -> bool:
        """Detect genuine A→B→A round trips.

        Both legs must be within 3600s, above dust, non-self, and within 5% of
        each other in value.
        """
        sent = defaultdict(list)
        received = defaultdict(list)

        for tx in transactions:
            from_addr = (tx.get('from_address') or '').lower()
            to_addr = (tx.get('to_address') or '').lower()
            if not from_addr or not to_addr or from_addr == to_addr:
                continue
            value_wei = _value_wei(tx)
            if value_wei <= DUST_WEI:
                continue
            timestamp = self._parse_timestamp(tx.get('timestamp'))
            if from_addr == target_address:
                sent[to_addr].append((timestamp, value_wei))
            elif to_addr == target_address:
                received[from_addr].append((timestamp, value_wei))

        for counterparty, sent_legs in sent.items():
            for sent_time, sent_value in sent_legs:
                for received_time, received_value in received.get(counterparty, []):
                    if abs((sent_time - received_time).total_seconds()) >= 3600:
                        continue
                    ratio = sent_value / received_value if received_value > 0 else 0.0
                    if 0.95 <= ratio <= 1.05:
                        return True

        return False

    def _detect_high_frequency(self, transactions: List[Dict[str, Any]]) -> bool:
        """Detect bot-like high frequency trading."""
        if len(transactions) < 50:
            return False

        # Calculate transactions per hour
        timestamps = [self._parse_timestamp(tx.get('timestamp')) for tx in transactions]
        timestamps.sort()

        if len(timestamps) < 2:
            return False

        time_span_hours = (timestamps[-1] - timestamps[0]).total_seconds() / 3600
        if time_span_hours < 0.1:  # Avoid division by zero
            return True

        tx_per_hour = len(transactions) / time_span_hours

        return tx_per_hour > 50

    def _detect_honeypot(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str,
        wallet_age_days: int
    ) -> bool:
        """Detect a new wallet that received more than 10 ETH."""
        if wallet_age_days is None or wallet_age_days > 3:
            return False

        total_received_eth = sum(
            _value_eth(tx) for tx in transactions
            if (tx.get('to_address') or '').lower() == target_address
        )
        return total_received_eth > 10.0

    def _check_blacklist(self, target_address: str) -> bool:
        """Check if address is in database blacklist."""
        if not self.db_session:
            return False

        try:
            from app.models.models import Blacklist
            result = self.db_session.query(Blacklist).filter(
                Blacklist.address == (target_address or "").lower(),
                Blacklist.is_active.is_(True),
            ).first()
            return result is not None
        except Exception as e:
            logger.warning(f"Blacklist check failed: {e}")
            return False

    def _calculate_wallet_age(self, transactions: List[Dict[str, Any]]) -> int:
        """Return wallet age in days, never negative and never a fake 1 day."""
        if not transactions:
            return 365  # No activity at all: default to one year.

        timestamps = [self._parse_timestamp(tx.get('timestamp')) for tx in transactions]
        first_tx = min(timestamps)
        age_days = (datetime.now(timezone.utc) - first_tx).days
        return max(0, age_days)

    def _parse_timestamp(self, timestamp: Any) -> datetime:
        """Parse timestamp from various formats."""
        if isinstance(timestamp, datetime):
            if timestamp.tzinfo is None:
                return timestamp.replace(tzinfo=timezone.utc)
            return timestamp.astimezone(timezone.utc)
        elif isinstance(timestamp, str):
            try:
                parsed = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
                if parsed.tzinfo is None:
                    return parsed.replace(tzinfo=timezone.utc)
                return parsed.astimezone(timezone.utc)
            except (ValueError, TypeError):
                return datetime.now(timezone.utc)
        elif isinstance(timestamp, (int, float)):
            return datetime.fromtimestamp(timestamp, tz=timezone.utc)
        return datetime.now(timezone.utc)
