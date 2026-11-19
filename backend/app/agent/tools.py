"""Lazy tool wrappers over the EXISTING local subsystems (scanner / ML / insight / stress).

The agent *orchestrates* these tools — it never reimplements them. Every import is
deferred so importing the `agent` package stays cheap and never triggers heavy ML /
graph imports at boot. All tools are offline-first (0 LLM) and best-effort
(never raise: a failure becomes a structured `ok=False` observation).
"""
from __future__ import annotations

import logging
import re

from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

_ETH_RE = re.compile(r"\b0x[a-fA-F0-9]{40}\b")


def extract_wallet(message: str) -> Optional[str]:
    """Pull a 0x… wallet address out of a free-text message (best-effort)."""
    match = _ETH_RE.search(message or "")
    return match.group(0) if match else None


def _wallet_column(table) -> Optional[Any]:
    """Find the 'from' address column on a SQLAlchemy table (names vary across models)."""
    names = {c.name: c for c in table.columns}
    for candidate in ("from_address", "from_addr", "sender", "from_wallet", "source"):
        col = names.get(candidate)
        if col is not None:
            return col
    return None


def _fetch_transactions(session: Any, wallet_address: str) -> List[Dict[str, Any]]:
    """Best-effort fetch of a wallet's transactions (in + out) for the ML extractor.

    The previous version only fetched outbound rows, which starves the feature
    extractor of received-value, counterparty and cycle features. Both
    directions are required for an accurate ML score.
    """
    try:
        from sqlalchemy import or_

        from app.models.models import Transaction

        address = (wallet_address or "").lower()
        rows = (
            session.query(Transaction)
            .filter(
                or_(
                    Transaction.from_address == address,
                    Transaction.to_address == address,
                )
            )
            .order_by(Transaction.timestamp.desc().nullslast())
            .limit(500)
            .all()
        )
        cols = [c.name for c in Transaction.__table__.c]
        payload: List[Dict[str, Any]] = []
        for row in rows:
            item = {c: getattr(row, c) for c in cols}
            item["from_address"] = (item.get("from_address") or "").lower()
            item["to_address"] = (item.get("to_address") or "").lower()
            value = item.get("value")
            if value is not None:
                # Coerce SQLAlchemy DECIMAL to float once, at the boundary.
                item["value"] = float(value)
            payload.append(item)
        return payload
    except Exception as e: 
        logger.warning(f"_fetch_transactions failed for {wallet_address}: {e}")
        return []


class RiskToolRegistry:
    """Registry of local, offline-first risk tools (no LLM required)."""

    @staticmethod
    def analyze_wallet(session: Any, wallet_address: str) -> Dict[str, Any]:
        """Run the existing local pipeline: scanner + ML score + local insight (0 LLM)."""
        try:
            from ai.ai_engine import MultiAgentDetectionEngine
            engine = MultiAgentDetectionEngine(database_session=session)
            txs = _fetch_transactions(session, wallet_address)
            risk = engine.analyze_wallet(wallet_address=wallet_address, transactions=txs)
           
           
            try:
                raw = engine._build_local_insight(
                    risk.get("final_risk", {}),
                    risk.get("deep_scan_results"),
                    risk.get("wallet_age_days", 0),
                )
                insight = raw[0] if isinstance(raw, (tuple, list)) and raw else (raw or "")
            except Exception:
                insight = f"Phân tích {wallet_address}: {risk}" if risk else f"Không có dữ liệu cho {wallet_address}."
            return {"wallet": wallet_address, "risk": risk, "insight": str(insight or "").strip(), "ok": True}
        except Exception as e: 
            logger.warning(f"analyze_wallet tool failed for {wallet_address}: {e}")
            return {"wallet": wallet_address, "risk": None, "insight": None, "ok": False, "error": str(e)}

    @staticmethod
    def ml_score(wallet_address: str, transactions: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Local scikit ML score (offline)."""
        try:
            from ai.ai_engine import MLRiskPredictor
            return MLRiskPredictor().predict_risk(wallet_address=wallet_address, transactions=transactions)
        except Exception as e: 
            logger.warning(f"ml_score tool failed for {wallet_address}: {e}")
            return {"ml_score": 0.0, "ml_confidence": 0.0, "ml_available": False, "ml_reason": str(e)}

    @staticmethod
    def stress_status(limit: int = 50) -> Optional[Dict[str, Any]]:
        """Local stress-test snapshot (DB-sourced)."""
        try:
            from app.services.stress_service import StressOrchestrator
            return StressOrchestrator().status()
        except Exception as e: 
            logger.warning(f"stress_status tool failed: {e}")
            return None
