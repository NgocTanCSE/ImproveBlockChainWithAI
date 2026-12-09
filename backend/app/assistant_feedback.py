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

"""Assistant chat + user feedback endpoints.

Restored endpoints consumed by the frontend
(port of the old `askDashboardAssistant` / `sendFeedback` client contract:
`fetchFeedbackStats`). The assistant is rule-based (Vietnamese) and pulls
live dashboard data; the optional LLM path is used when a Cloudflare token
is configured.
"""

import html
import json
import logging
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import admin_or_analyst, optional_auth, require_admin
from app.audit import append_audit
from app.core.database import get_db
from app.models.models import (
    Alert,
    BlockedTransfer,
    Feedback,
    FeedbackLabel,
    ModelRegistry,
    RiskAssessment,
    Wallet,
)
from app.utils.api_response import api_success

logger = logging.getLogger(__name__)

router = APIRouter()

_WALLET_ADDRESS_RE = re.compile(r"^0x[a-f0-9]{40}$")
_FEEDBACK_LABELS = ("fraud", "safe")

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


class FeedbackDecisionRequest(BaseModel):
    """Analyst verdict on a wallet; the actor always comes from the token."""

    wallet_address: str = Field(..., min_length=1, max_length=255)
    label: str = Field(..., min_length=1, max_length=20)
    category: Optional[str] = Field(default=None, max_length=50)
    notes: Optional[str] = Field(default=None, max_length=2000)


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


# ---------------------------------------------------------------------------
# Analyst decisions + retrain control
# ---------------------------------------------------------------------------

def _pending_labels(database_session: Session) -> int:
    return (
        database_session.query(FeedbackLabel)
        .filter(
            FeedbackLabel.admin_label.in_(_FEEDBACK_LABELS),
            FeedbackLabel.used_for_training.is_(False),
        )
        .count()
    )


def _latest_assessment(
    database_session: Session, address: str
) -> Optional[RiskAssessment]:
    """Most recent persisted assessment for a wallet address, if any."""
    wallet = (
        database_session.query(Wallet)
        .filter(Wallet.address == address)
        .first()
    )
    if wallet is None:
        return None
    return (
        database_session.query(RiskAssessment)
        .filter(RiskAssessment.wallet_id == wallet.id)
        .order_by(RiskAssessment.assessed_at.desc().nullslast())
        .first()
    )


def _served_artifact_dir() -> Optional[Path]:
    """Locate the artifact ``MLRiskPredictor`` would load right now."""
    from app.core.config import MODEL_DIRECTORY

    base = Path(__file__).resolve().parents[2] / "ai"
    for candidate in (base / "current", base / MODEL_DIRECTORY):
        if os.path.islink(candidate) or candidate.is_dir():
            return Path(os.path.realpath(candidate))
    return None


def _artifact_validation() -> Optional[Dict[str, Any]]:
    directory = _served_artifact_dir()
    if directory is None:
        return None
    path = directory / "model_metrics.json"
    try:
        metrics = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return {
        "artifact_dir": str(directory),
        "threshold": metrics.get("threshold"),
        "intended_use": metrics.get("intended_use"),
        "benchmark_validation": metrics.get("benchmark_validation"),
    }


@router.post("/feedback/decision")
def record_feedback_decision(
    payload: FeedbackDecisionRequest,
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Upsert an analyst fraud/safe decision on a wallet for retraining."""
    address = payload.wallet_address.strip().lower()
    if not _WALLET_ADDRESS_RE.match(address):
        raise HTTPException(status_code=400, detail="Invalid wallet address format")

    label = payload.label.strip().lower()
    if label not in _FEEDBACK_LABELS:
        raise HTTPException(
            status_code=400, detail="label must be 'fraud' or 'safe'"
        )

    category = payload.category.strip() if payload.category else None
    notes = html.escape(payload.notes.strip(), quote=True) if payload.notes else None

    # Idempotent: the same open (unused) label is updated, never stacked.
    record = (
        database_session.query(FeedbackLabel)
        .filter(
            FeedbackLabel.wallet_address == address,
            FeedbackLabel.admin_label == label,
            FeedbackLabel.used_for_training.is_(False),
        )
        .order_by(FeedbackLabel.created_at.desc().nullslast())
        .first()
    )
    created = record is None

    assessment = _latest_assessment(database_session, address)
    ai_score = float(assessment.score) if assessment else 0.0
    ai_risk_level = (assessment.risk_level if assessment else None) or "LOW"
    ai_model_version = assessment.model_version if assessment else None

    if created:
        record = FeedbackLabel(
            wallet_address=address,
            admin_label=label,
            admin_username=current_user.username,
        )
        database_session.add(record)
    record.ai_score = ai_score
    record.ai_risk_level = ai_risk_level
    record.ai_model_version = ai_model_version
    record.admin_category = category
    record.admin_notes = notes
    record.admin_username = current_user.username

    append_audit(
        database_session,
        action_type="FEEDBACK_DECISION",
        entity_type="wallet",
        entity_id=None,
        actor=current_user,
        details={
            "wallet_address": address,
            "label": label,
            "category": category,
            "created": created,
            "ai_score": ai_score,
            "ai_risk_level": ai_risk_level,
        },
    )
    database_session.commit()

    return {
        "success": True,
        "pending": _pending_labels(database_session),
        "label_id": str(record.id),
        "created": created,
    }


@router.get("/feedback/labels")
def list_feedback_labels(
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Pending/used label counts, the latest labels, and the last retrain."""
    pending = _pending_labels(database_session)
    used = (
        database_session.query(FeedbackLabel)
        .filter(
            FeedbackLabel.admin_label.in_(_FEEDBACK_LABELS),
            FeedbackLabel.used_for_training.is_(True),
        )
        .count()
    )
    rows = (
        database_session.query(FeedbackLabel)
        .order_by(FeedbackLabel.created_at.desc().nullslast())
        .limit(20)
        .all()
    )
    latest = [
        {
            "id": str(row.id),
            "wallet_address": row.wallet_address,
            "label": row.admin_label,
            "category": row.admin_category,
            "notes": row.admin_notes,
            "actor": row.admin_username,
            "ai_score": row.ai_score,
            "ai_risk_level": row.ai_risk_level,
            "ai_model_version": row.ai_model_version,
            "used_for_training": bool(row.used_for_training),
            "training_batch_id": row.training_batch_id,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]

    active = (
        database_session.query(ModelRegistry)
        .filter(
            ModelRegistry.model_name == "risk_predictor",
            ModelRegistry.is_active.is_(True),
        )
        .order_by(ModelRegistry.promoted_at.desc().nullslast())
        .first()
    )
    last_retrain = None
    if active is not None:
        last_retrain = {
            "version": active.version,
            "artifact_uri": active.artifact_uri,
            "promoted_at": (
                active.promoted_at.isoformat() if active.promoted_at else None
            ),
            "promoted_by": str(active.promoted_by) if active.promoted_by else None,
        }
    served = _artifact_validation()
    if served is not None:
        last_retrain = {**(last_retrain or {}), **served}
    elif last_retrain is not None:
        last_retrain["benchmark_validation"] = None

    return {
        "pending": pending,
        "used": used,
        "total": pending + used,
        "labels": latest,
        "last_retrain": last_retrain,
    }


# Mounted at /ops/ in app.main; kept in its own router so the prefix is explicit.
ops_router = APIRouter(prefix="/ops", tags=["AI / ML"])


@ops_router.post("/model/retrain")
def trigger_model_retrain(
    database_session: Session = Depends(get_db),
    current_user: Any = Depends(require_admin),
) -> Dict[str, Any]:
    """Manually run the gated feedback retrain; returns its structured result."""
    from ai.retrain_from_feedback import retrain

    result = retrain(session=database_session, actor=current_user)
    return api_success(data=result, message=result.get("reason", "retrain finished"))

