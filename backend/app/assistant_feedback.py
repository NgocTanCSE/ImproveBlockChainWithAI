"""Assistant chat + user feedback endpoints.

Restored endpoints consumed by the frontend
(port of the old `askDashboardAssistant` / `sendFeedback` client contract:
`fetchFeedbackStats`). The assistant is rule-based (Vietnamese) and pulls
live dashboard data; the optional LLM path is used when a Cloudflare token
is configured.
"""

import html
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import Alert, Feedback, Wallet, BlockedTransfer
from app.auth import optional_auth

logger = logging.getLogger(__name__)

router = APIRouter()

# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

_VALID_CATEGORIES = {"bug", "suggestion", "general", "other"}


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    role: str = "operator"
    wallet_address: Optional[str] = None
    screen_scope: str = "dashboard"
    conversation_history: List[Dict[str, str]] = []
    context: Optional[Dict[str, Any]] = None


class FeedbackCreateRequest(BaseModel):
    category: str = Field(..., min_length=1, max_length=50)
    message: str = Field(..., min_length=1, max_length=5000)
    wallet_address: Optional[str] = None

    @staticmethod
    def _clean_text(value: str) -> str:
        # Neutralize markup so stored feedback can never execute in the UI.
        return html.escape(value.strip(), quote=True)

    def normalized_category(self) -> str:
        cat = self.category.strip().lower()
        return cat if cat in _VALID_CATEGORIES else "other"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _overview(database_session: Session) -> Dict[str, Any]:
    total_wallets = database_session.query(Wallet).count()
    total_alerts = database_session.query(Alert).count()
    critical_alerts = (
        database_session.query(Alert)
        .filter(Alert.severity == "CRITICAL")
        .count()
    )
    total_blocked = database_session.query(BlockedTransfer).count()
    today_start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    alerts_today = (
        database_session.query(Alert)
        .filter(Alert.detected_at >= today_start)
        .count()
    )
    return {
        "total_wallets": total_wallets,
        "total_alerts": total_alerts,
        "critical_alerts": critical_alerts,
        "alerts_today": alerts_today,
        "total_blocked": total_blocked,
    }


def _top_risky_wallets(database_session: Session, limit: int = 5) -> List[Dict[str, Any]]:
    rows = (
        database_session.query(Wallet)
        .filter(Wallet.risk_score.isnot(None))
        .order_by(Wallet.risk_score.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "address": w.address,
            "risk_score": float(w.risk_score or 0),
            "risk_level": _risk_level_from_score(float(w.risk_score or 0)),
            "label": w.label,
        }
        for w in rows
    ]


def _risk_level_from_score(score: float) -> str:
    if score >= 80:
        return "CRITICAL"
    if score >= 60:
        return "HIGH"
    if score >= 40:
        return "MEDIUM"
    return "LOW"


def _wallet_brief(database_session: Session, address: str) -> Optional[Dict[str, Any]]:
    wallet = (
        database_session.query(Wallet)
        .filter(Wallet.address == address.lower().strip())
        .first()
    )
    if not wallet:
        return None
    return {
        "address": wallet.address,
        "risk_score": float(wallet.risk_score or 0),
        "risk_level": _risk_level_from_score(float(wallet.risk_score or 0)),
        "risk_category": wallet.risk_category,
        "label": wallet.label,
        "entity_type": wallet.entity_type,
        "account_status": wallet.account_status,
    }


def _build_answer(
    message: str,
    screen_scope: str,
    overview: Dict[str, Any],
    top_risky: List[Dict[str, Any]],
    wallet_brief: Optional[Dict[str, Any]],
) -> str:
    text = message.strip().lower()
    scope = (screen_scope or "dashboard").lower()

    if scope == "wallet" and wallet_brief:
        wb = wallet_brief
        return (
            f"Đây là bản phân tích ví {wb['address']}: "
            f"mức độ rủi ro {wb['risk_level']} (điểm {wb['risk_score']:.1f}/100)"
            + (f", phân loại {wb['risk_category']}." if wb.get("risk_category") else ".")
            + " Hãy kiểm tra hàng đợi cảnh báo (Alert Queue) để xem các giao dịch đáng ngờ liên quan."
        )

    parts = [
        f"Chào bạn, hiện tại hệ thống có {overview['total_wallets']} ví theo dõi, "
        f"{overview['total_alerts']} cảnh báo ({overview['alerts_today']} hôm nay), "
        f"{overview['critical_alerts']} cảnh báo CRITICAL và "
        f"{overview['total_blocked']} lệnh chuyển bị chặn."
    ]
    if top_risky:
        top = ", ".join(
            f"{w['address'][:10]}…{w['address'][-4:]} ({w['risk_score']:.0f})"
            for w in top_risky[:3]
        )
        parts.append(f"Những ví rủi ro nhất hiện tại: {top}.")
    if any(k in text for k in ("cảnh báo", "alert", "nguy hiểm", "rủi ro")):
        parts.append(
            "Đề xuất: chuyển sang góc nhìn SEC (Security Analyst) để xử lý hàng đợi cảnh báo "
            "và quyết định BLOCK/WATCHLIST."
        )
    if any(k in text for k in ("chính sách", "policy", "tuân thủ", "compliance")):
        parts.append(
            "Đề xuất: chuyển sang góc nhìn CMP (Compliance Risk Manager) để kiểm tra chính sách và audit trail."
        )
    if any(k in text for k in ("sức khoẻ", "node", "slo", "latency", "pipeline")):
        parts.append(
            "Đề xuất: chuyển sang góc nhìn SYS (System Admin) để theo dõi SLO và tình trạng pipeline."
        )
    return " ".join(parts)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.post("/assistant/chat")
def assistant_chat(
    payload: AssistantChatRequest,
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(optional_auth),
) -> Dict[str, Any]:
    """Rule-based Vietnamese assistant answer with live dashboard context."""
    message = payload.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message must not be empty")

    wallet_brief = None
    if payload.wallet_address:
        normalized = payload.wallet_address.lower().strip()
        if not re.match(r"^0x[a-f0-9]{40}$", normalized):
            raise HTTPException(
                status_code=400, detail="Invalid wallet address format"
            )
        wallet_brief = _wallet_brief(database_session, normalized)

    overview = _overview(database_session)
    top_risky = _top_risky_wallets(database_session)

    answer = _build_answer(
        message, payload.screen_scope, overview, top_risky, wallet_brief
    )

    return {
        "answer": answer,
        "context": {
            "role": payload.role,
            "screen_scope": payload.screen_scope,
            "overview": overview,
            "top_risky_wallets": top_risky,
            "wallet": wallet_brief,
        },
        "sources": ["dashboard_statistics", "wallet_registry"],
        "knowledge_sources": ["rule_based_vietnamese"],
        "model_enabled": False,
    }


@router.post("/feedback", status_code=201)
def create_feedback(
    payload: FeedbackCreateRequest,
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(optional_auth),
):
    """Store user feedback (message is HTML-escaped before persistence)."""
    import uuid

    record = Feedback(
        id=uuid.uuid4().hex,
        category=payload.normalized_category(),
        message=payload._clean_text(payload.message),
        wallet_address=(
            payload.wallet_address.lower().strip()
            if payload.wallet_address
            else None
        ),
        created_at=datetime.now(timezone.utc),
    )
    database_session.add(record)
    database_session.commit()
    return {"success": True, "category": record.category}


@router.get("/feedback/stats")
def feedback_stats(
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(optional_auth),
) -> Dict[str, Any]:
    """Aggregate stats over stored feedback."""
    total = database_session.query(Feedback).count()
    rows = (
        database_session.query(Feedback.category, func.count(Feedback.id))
        .group_by(Feedback.category)
        .all()
    )
    return {
        "total_feedback": total,
        "categories": {category: count for category, count in rows},
    }
