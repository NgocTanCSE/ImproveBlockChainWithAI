"""RiskAnalystAgent — Phase 1.

Orchestrates local (offline) tools (scanner + ML score + local insight) and adds
Phase 1: a SINGLE LLM call (Cloudflare Workers AI) in `respond` for a rich NLG
narrative, with a 100%-offline local fallback when the token is absent or the call
fails. The Phase 0 scaffold (offline tools + AgentResult contract) is preserved.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from app.agent.base import AgentAction, AgentResult, BaseAgent
from app.agent.tools import RiskToolRegistry, extract_wallet
from app.core.config import CLOUDFLARE_MODEL
from app.agent.llm_quota import get_quota  # Phase 5b: LLM quota tracking

# Phase 3 guardrails (self-contained thresholds; no config churn).
RISK_THRESHOLD_HIGH = 70
RISK_THRESHOLD_CRITICAL = 90
ANSWER_TOKEN_BUDGET = 1500  # chars; defensive cap on final answer length


logger = logging.getLogger(__name__)


class RiskAnalystAgent(BaseAgent):
    """Single-purpose, offline-first risk Q&A agent (Phase 0) with Phase 1 LLM NLG."""

    def __init__(self, max_steps: int = 3) -> None:
        super().__init__(name="RiskAnalystAgent", max_steps=max_steps)

    def plan(self, message: str, context: Dict[str, Any]) -> Optional[AgentAction]:
        addr = extract_wallet(message)
        if addr:
            return AgentAction(
                tool="analyze_wallet",
                args={"wallet_address": addr},
                reason="User mentioned a wallet; run the local risk pipeline (scanner+ML+insight).",
            )
        return None

    def act(self, action: AgentAction, session: Any) -> Dict[str, Any]:
        if action.tool == "analyze_wallet":
            obs = RiskToolRegistry.analyze_wallet(session, action.args.get("wallet_address", ""))
            return {"observation": obs}
        return {action.tool: None}

    def respond(self, message: str, observation: Dict[str, Any], context: Dict[str, Any]) -> AgentResult:
        result = observation.get("observation", {}) or {}
        wallet = result.get("wallet")
        tool_calls = (
            [AgentAction(tool="analyze_wallet", reason="local risk scan")]
            if wallet and result.get("ok")
            else []
        )

        # Read-only in Phase 0 -> never requires approval (block/tx gate is Phase 3).
        if wallet and result.get("ok"):
            risk = result.get("risk") or {}
            raw_insight = result.get("insight")
            insight = raw_insight[0] if isinstance(raw_insight, (tuple, list)) and raw_insight else (raw_insight or "")
            insight = (str(insight) or "").strip()
            # Phase 1: ONE LLM call (Cloudflare Workers AI) for a rich narrative,
            # with a 100%-offline fallback to the local engine insight.
            answer, provider, model_used = _nlg_summary(risk, insight, wallet)
            # Phase 3 guardrails: token budget + approval gate (HIGH/CRITICAL -> block/tx needs user OK).
            score = risk.get("total_score") or 0
            requires_approval, approval_reason = _approval_gate(score, risk.get("risk_level"))
            return AgentResult(
                answer=_budget(answer),
                tool_calls=tool_calls,
                model_used=model_used,
                provider=provider,
                requires_approval=requires_approval,
                approval_reason=approval_reason,
                metadata={"wallet": wallet, "ok": True, "risk_score": score,
                          "risk_level": risk.get("risk_level"),
                          "detection_count": risk.get("detection_count"),
                          "steps": observation.get("steps", 0),
                          "llm_quota": get_quota().state("RiskAnalystAgent", CLOUDFLARE_MODEL)},
            )

        if wallet:
            return AgentResult(
                answer=(
                    f"Agent (offline) chưa thể phân tích {wallet}. "
                    f"Lý do: {result.get('error') or 'unknown'} — vui lòng kiểm tra dữ liệu chain/DB."
                ),
                tool_calls=tool_calls,
                model_used=None,
                provider="local_offline",
                requires_approval=False,
                metadata={"wallet": wallet, "ok": False, "error": result.get("error"), "steps": observation.get("steps", 0)},
            )

        return AgentResult(
            answer=(
                "Phase 0 scaffold: RiskAnalystAgent đã sẵn sàng (scan_wallet + ML score + "
                "local insight, 100% offline, 0 LLM). Hãy nhắn kèm địa chỉ ví (0x…) để agent "
                "phân tích rủi ro ngay."
            ),
            tool_calls=[],
            model_used=None,
            provider="local_offline",
            requires_approval=False,
            metadata={"steps": observation.get("steps", 0)},
        )


def _nlg_summary(risk: Dict[str, Any], insight: str, wallet: str) -> tuple:
    """Phase 1: ONE LLM call (Cloudflare Workers AI) for a rich narrative; 100% offline fallback.

    Returns (answer, provider, model_used). When CLOUDFLARE_API_TOKEN/CF_ACCOUNT_ID are
    absent (or the call fails / returns an error-shaped response) we fall back to the
    deterministic local insight produced by MultiAgentDetectionEngine._build_local_insight.
    """
    from ai.hf_security_analyst import HFSecurityAnalyst
    analyst = HFSecurityAnalyst()
    if not analyst.enabled:
        return insight, "local_offline", None
    # Phase 5b: per-agent CF LLM quota gate (free-tier protection). Exhausted -> offline.
    if not get_quota().consume(agent="RiskAnalystAgent", model=CLOUDFLARE_MODEL):
        logger.warning(f"Phase 5b: LLM quota exhausted for {CLOUDFLARE_MODEL}; falling back offline")
        return insight, "local_offline", None
    try:
        detections = {
            "ml": {
                "detected": bool((risk.get("ml_contribution") or 0) > 0),
                "reasons": [f"ML contribution {risk.get('ml_contribution')}"],
            },
            "heuristic": {
                "detected": bool((risk.get("heuristic_contribution") or 0) > 0),
                "reasons": [f"Heuristic contribution {risk.get('heuristic_contribution')}"],
            },
            "breakdown": risk.get("breakdown", {}),
        }
        tx_summary = risk.get("ai_insight") or insight or f"{risk.get('detection_count', 'n/a')} detections"
        narrative = analyst.analyze_threat(
            wallet_address=wallet,
            risk_score=float(risk.get("total_score") or 0),
            risk_level=risk.get("risk_level") or "UNKNOWN",
            detections=detections,
            transaction_summary=tx_summary,
        )
        low = (narrative or "").lower()
        if narrative and "không khả dụng" not in low and "gặp lỗi" not in low:
            return narrative, "cloudflare_workers_ai", CLOUDFLARE_MODEL
    except Exception as e:  # never let the LLM path 500 the answer
        logger.warning(f"Phase 1 LLM NLG failed for {wallet}: {e}")
    return insight, "local_offline", None


def _budget(answer: str, limit: int = ANSWER_TOKEN_BUDGET) -> str:
    """Phase 3 guardrail: cap answer length (token budget, char-level heuristic). Never raises."""
    if not answer:
        return answer
    return (answer[: max(0, limit - 3)] + "...") if len(answer) > limit else answer


def _approval_gate(score: float, level: str) -> tuple:
    """Phase 3: requires_approval=True when risk is HIGH/CRITICAL (block/tx needs confirmation)."""
    score = float(score or 0)
    lvl = (level or "").upper()
    if score >= RISK_THRESHOLD_CRITICAL or lvl == "CRITICAL":
        return True, f"Rủi ro CRITICAL (score {score:.1f} >= {RISK_THRESHOLD_CRITICAL}): hành động block/tx phải duyệt trước."
    if score >= RISK_THRESHOLD_HIGH or lvl == "HIGH":
        return True, f"Rủi ro HIGH (score {score:.1f} >= {RISK_THRESHOLD_HIGH}): đề xuất kiểm tra trước khi thực thi block/tx."
    return False, ""


def run_risk_agent(
    message: str,
    context: Optional[Dict[str, Any]] = None,
    session: Any = None,
    wallet_address: Optional[str] = None,
    session_id: Optional[str] = None,
) -> AgentResult:
    """Convenience entry point used by POST /agent/risk and the /assistant/chat risk intent."""
    from app.agent.trace import save_session, now_iso, new_trace_id, trace_event  # Phase 4
    msg = (message or "").strip()
    if wallet_address and wallet_address not in msg:
        msg = f"{msg} {wallet_address}".strip()
    sid = session_id or (context or {}).get("session_id")
    trace_id = new_trace_id()
    try:
        result = RiskAnalystAgent().run(message=msg, context=context, session=session,
                                        session_id=sid, trace_id=trace_id)
        if sid:
            save_session(sid, {"wallet": result.metadata.get("wallet"), "provider": result.provider,
                    "model_used": result.model_used, "risk_score": result.metadata.get("risk_score"),
                    "risk_level": result.metadata.get("risk_level"),
                    "requires_approval": result.requires_approval, "trace_id": trace_id,
                    "answer": (result.answer or "")[:200], "updated_at": now_iso()})
        if "trace_id" not in result.metadata:
            result.metadata["trace_id"] = trace_id
        return result
    except Exception as e:  # agent must never 500 the API
        logger.exception(f"RiskAnalystAgent.run failed: {e}")
        if sid:
            try:
                trace_event(sid, trace_id, "error", {"error": str(e)})
            except Exception:  # noqa: BLE001
                pass
        return AgentResult(
            answer="Agent gặp lỗi nội bộ; đã ghi nhận. Vui lòng thử lại hoặc liên hệ admin.",
            model_used=None,
            provider="local_offline",
            requires_approval=False,
            metadata={"error": str(e), "trace_id": trace_id},
        )
