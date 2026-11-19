"""Multi-Agent AI Detection Engine for blockchain fraud detection."""

import logging
import os
import json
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
        return {
            "available": bool(self.is_available),
            "model_dir": self.model_dir,
            "model_version": metrics.get("version") or metrics.get("timestamp"),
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

    def predict_risk(
        self,
        wallet_address: str,
        transactions: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """
        Predict fraud probability using the trained ML model.

        Args:
            wallet_address: Target wallet address
            transactions: List of transaction dictionaries

        Returns:
            Dictionary with 'ml_score' (0-100), 'ml_confidence', and 'ml_available'
        """
        if not self.is_available or not transactions:
            return {
                'ml_score': 0.0,
                'ml_confidence': 0.0,
                'ml_probability': 0.0,
                'ml_threshold': float(self.decision_threshold or 0.0),
                'ml_available': False,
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

            # Confidence based on how far from the decision threshold. A floor
            # keeps a near-threshold but genuinely elevated prediction from
            # being erased by the ensemble (the old code let confidence -> 0
            # swallow the entire ML signal).
            norm = max(self.decision_threshold, 1.0 - self.decision_threshold)
            raw_confidence = abs(fraud_probability - self.decision_threshold) / norm if norm > 0 else 0.0
            confidence = max(float(raw_confidence), 0.35)

            logger.info(f"ML prediction for {wallet_address[:10]}...: score={ml_score:.1f}, conf={confidence:.2f}")

            return {
                'ml_score': float(ml_score),
                'ml_confidence': float(confidence),
                'ml_probability': float(fraud_probability),
                'ml_threshold': float(self.decision_threshold),
                'ml_available': True,
                'ml_reason': f'Random Forest prediction: {fraud_probability:.2%} fraud probability'
            }

        except Exception as e:
            logger.warning(f"ML prediction failed for {wallet_address}: {e}")
            return {
                'ml_score': 0.0,
                'ml_confidence': 0.0,
                'ml_probability': 0.0,
                'ml_threshold': float(self.decision_threshold or 0.0),
                'ml_available': False,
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
                "ml_prediction": {"ml_score": 0.0, "ml_confidence": 0.0, "ml_available": False, "ml_reason": "No address provided"},
            }}
        normalized_address = wallet_address.lower()

        # Calculate wallet age if not provided
        if wallet_age_days is None and transactions:
            wallet_age_days = self._calculate_wallet_age(transactions)

        # Run all detection agents
        laundering_result = self.detect_money_laundering(transactions, normalized_address)
        wt_result = self.detect_wash_trading(transactions, normalized_address)
        scam_result = self.detect_scam_behavior(
            transactions,
            normalized_address,
            wallet_age_days or 365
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
            from ai.deep_scan_service import DeepScanService
            deep_scanner = DeepScanService()
            deep_scan_results = deep_scanner.perform_deep_scan(transactions, normalized_address)
            final_risk['deep_scan'] = deep_scan_results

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
            reasons.append("Mixer Usage: Transactions to Tornado Cash detected")
            confidence = max(confidence, 0.95)

        # Pattern 3: Cross-Chain Structuring / Chain Hopping
        # Check if the user is interacting with multiple chains rapidly
        chains_used = set(tx.get('chain_id', 'ethereum') for tx in transactions)
        if len(chains_used) > 1 and len(transactions) > 5:
            detected = True
            reasons.append(f"Chain Hopping: Rapid interactions across multiple chains ({', '.join(chains_used)})")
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

        Hybrid scoring strategy (v2.1):
        - If ML available: 55% ML + 45% heuristic, with a standalone ML path
          (``ml_score * 0.9``) when the model is confident — otherwise a strong
          ML signal was diluted to near-zero and never crossed a threshold.
        - If ML unavailable: 100% heuristic score.
        - Signal weights are calibrated: mixer 95, scam 85, structuring 78,
          wash-trading 72 (structuring alone is suspicious but not conclusive).
        - Blacklist always overrides to 99.

        Args:
            laundering_result: Money laundering detection result
            wt_result: Wash trading detection result
            scam_result: Scam detection result
            ml_prediction: ML model prediction (optional)
            transactions: Original transactions for context

        Returns:
            Final risk assessment with blended score
        """
        heuristic_score = 0
        detection_count = 0
        ml_prediction = ml_prediction or {}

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

        # Blend ML and heuristic scores.
        ml_available = bool(ml_prediction.get('ml_available'))
        ml_score = _num(ml_prediction.get('ml_score', 0))
        ml_confidence = _num(ml_prediction.get('ml_confidence', 0))

        if ml_available and ml_score > 0:
            # Ensemble v2.1: weighted blend plus a standalone path so a strong
            # ML signal is not diluted to zero when heuristics are quiet.
            blended = (0.55 * ml_score) + (0.45 * heuristic_score)
            ml_standalone = ml_score * 0.9 if ml_score >= 60 else 0.0
            total_score = max(blended, ml_standalone, heuristic_score)
            model_name = 'Hybrid-ML-v2.1'
            ml_contribution = round(0.55 * ml_score, 2)
            heuristic_contribution = round(0.45 * heuristic_score, 2)
        else:
            total_score = heuristic_score
            model_name = 'Multi-Agent-v1.1'
            ml_contribution = 0.0
            heuristic_contribution = heuristic_score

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
            'heuristic_contribution': heuristic_contribution,
            'ml_score': ml_score,
            'ml_confidence': ml_confidence,
        }

    # ==================== PRIVATE HELPER METHODS ====================

    def _detect_structuring(self, outgoing_txs: List[Dict[str, Any]]) -> bool:
        """Detect structuring (breaking large amounts into smaller ones)."""
        if len(outgoing_txs) < 5:
            return False

        # Group by time windows (1 hour)
        time_windows = defaultdict(list)
        for tx in outgoing_txs:
            timestamp = self._parse_timestamp(tx.get('timestamp'))
            hour_key = timestamp.replace(minute=0, second=0, microsecond=0)
            # SQLAlchemy DECIMAL -> Decimal; numpy scalars from pandas. Coerce
            # everything through _num() or structuring detection silently dies.
            time_windows[hour_key].append(_num(tx.get('value', 0)))

        # Check each window for similar amounts
        for window_txs in time_windows.values():
            if len(window_txs) >= 5:
                # Calculate coefficient of variation
                mean_val = np.mean(window_txs)
                std_val = np.std(window_txs)
                if mean_val > 0:
                    cv = std_val / mean_val
                    # Low variation = structuring
                    if cv < 0.15:  # Values within 15% of each other
                        return True

        return False

    def _detect_mixer_usage(self, outgoing_txs: List[Dict[str, Any]]) -> bool:
        """Check for transactions to known mixer addresses.

        Uses the hardcoded Tornado set as a fast path, then falls back to the
        ``blacklist`` table (category contains mixer/tornado) so seeded mixer
        wallets are detected instead of only four hardcoded addresses.
        """
        candidates = set()
        for tx in outgoing_txs:
            to_addr = (tx.get('to_address') or '').lower()
            if not to_addr:
                continue
            if to_addr in KNOWN_MIXERS:
                return True
            candidates.add(to_addr)

        if not candidates or not self.db_session:
            return False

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
            logger.warning(f"Mixer DB lookup failed: {e}")
            return False

    def _detect_cycles(
        self,
        transactions: List[Dict[str, Any]],
        target_address: str
    ) -> bool:
        """Detect A→B→A cycle patterns."""
        # Build interaction map
        interactions = defaultdict(list)

        for tx in transactions:
            from_addr = tx.get('from_address', '').lower()
            to_addr = tx.get('to_address', '').lower()
            timestamp = self._parse_timestamp(tx.get('timestamp'))

            if from_addr == target_address:
                interactions[to_addr].append(('sent', timestamp))
            elif to_addr == target_address:
                interactions[from_addr].append(('received', timestamp))

        # Look for reciprocal transactions
        for addr, events in interactions.items():
            sent_times = [t for action, t in events if action == 'sent']
            received_times = [t for action, t in events if action == 'received']

            # Check for back-and-forth within short time
            for sent_time in sent_times:
                for recv_time in received_times:
                    time_diff = abs((sent_time - recv_time).total_seconds())
                    if time_diff < 3600:  # Within 1 hour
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
        """Detect disposable wallet honeypot pattern."""
        # New wallet check
        if wallet_age_days > 3:
            return False

        # Calculate total received
        total_received = 0
        for tx in transactions:
            if (tx.get('to_address') or '').lower() == target_address:
                total_received += _num(tx.get('value', 0))

        # Convert Wei to ETH (if needed)
        eth_received = total_received / 10**18 if total_received > 1000 else total_received

        # Large amount threshold
        return eth_received > 10.0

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
        """Calculate wallet age from first transaction."""
        if not transactions:
            return 365  # Default to 1 year

        timestamps = [self._parse_timestamp(tx.get('timestamp')) for tx in transactions]
        first_tx = min(timestamps)
        age_days = (datetime.now(timezone.utc) - first_tx).days

        return max(1, age_days)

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
