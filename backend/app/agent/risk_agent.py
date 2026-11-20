"""Risk agent: local ML + heuristic risk analysis (no Cloudflare LLM required)."""
from __future__ import annotations

import logging
import re
import sys

sys.path.insert(0, __import__("os").path.dirname(
    __import__("os").path.abspath(__file__)) + "/../../..")

from typing import Any, Dict, List, Optional

from app.agent.base import AgentResult

logger = logging.getLogger(__name__)


def run_risk_agent(message, context=None, session=None, **kwargs):
    """Run the local risk agent on a report message. Offline, no LLM needed."""
    from ai.ai_engine import MLRiskPredictor

    context = context or {}
    wallet = _extract_wallet(message)
    transactions = context.get("transactions") or []

    ml_predictor = MLRiskPredictor() if True else None
    ml_score, ml_available = 0.0, False
    if ml_predictor is not None and ml_predictor.is_available and wallet and transactions:
        prediction = ml_predictor.predict_risk(wallet, transactions)
        ml_score = float(prediction.get("ml_score", 0.0))
        ml_available = bool(prediction.get("ml_available", False))

    result = _analyze_wallet(wallet, transactions, context)
    if not result.get("risk_level"):
        result = _heuristic_risk(message, wallet, context)
    _build_results(result, ml_score, ml_available)

    summary = result.get("summary") or (
        f"{result.get('risk_level', 'LOW')} risk "
        f"(score {float(result.get('total_score', 0.0) or 0.0):.0f})"
    )
    return AgentResult(answer=summary, metadata=result, provider="local_offline")


def _extract_wallet(message):
    match = re.search(r"\b0x[a-fA-F0-9]{40}\b", message or "")
    return match.group(0).lower() if match else ""


def _analyze_wallet(wallet, transactions, context):
    from ai.deep_scan_service import DeepScanService

    analysis = {"wallet": wallet, "risk_level": "LOW", "total_score": 0.0,
                "detection_count": 0, "bonus": []}
    if not wallet:
        return analysis
    if transactions:
        scanner = DeepScanService()
        scan = scanner.perform_deep_scan(transactions, wallet)
        analysis["deep_scan"] = scan
        analysis["cycle_detected"] = scan["cycle_detected"]
        if scan["risk_indicators"]["high_frequency_cycles"]:
            analysis["detection_count"] += 1
            analysis["bonus"].append("rapid cycle trading detected")
    return analysis


def _heuristic_risk(message, wallet, context):
    from app.core.config import RISK_THRESHOLD_CRITICAL

    lower = (message or "").lower()
    score, reasons = 0.0, []
    if "blacklist" in lower or "tamper" in lower or "phish" in lower:
        score += 30.0
        reasons.append("reporting keywords flagged")
    if "high risk" in lower or "critical" in lower:
        score += 20.0
        reasons.append("risk keyword in query")
    if wallet and any(k in lower for k in ("mixer", "tornado", "game", "swap")):
        score += 15.0
        reasons.append("mixer / swap keyword tagged")
    score = min(score, RISK_THRESHOLD_CRITICAL - 1)
    return {"wallet": wallet,
            "risk_level": "CRITICAL" if score >= 90 else "HIGH" if score >= 70 else "MEDIUM" if score >= 50 else "LOW",
            "total_score": score, "detection_count": 1 if reasons else 0, "reasons": reasons}


def _build_results(analysis, ml_score, ml_available):
    level = analysis.get("risk_level", "LOW")
    if ml_available and ml_score > 0.0:
        analysis["summary"] = f"ML {ml_score:.1f} + heuristics {analysis['total_score']:.1f} -> {level}"
    return analysis


def _approval_gate(score, level):
    """Phase 3 compliance approval gate over a risk score.

    Returns ``(requires_approval, reason)`` — score-based because that is how
    ``ComplianceAgent`` (crew.py) calls it.
    """
    score = float(score or 0.0)
    requires = score >= 90 or (level or "").upper() == "CRITICAL"
    if requires:
        reason = f"Rủi ro {level} (score={score:.0f}) vượt ngưỡng — cần phê duyệt thủ công"
    else:
        reason = f"Rủi ro {level} (score={score:.0f}) trong ngưỡng cho phép"
    return requires, reason
