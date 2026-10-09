"""Phase 5: lightweight multi-agent crew dispatcher (offline-first).

Per AGENT_UPGRADE_PLAN.md Phase 5 -- dispatch is RULE-based (0 LLM) to keep CF
quota low; each agent is offline-first (LLM is NLG-only, used solely by the risk
branch via run_risk_agent WHEN a CF token is configured in .env).

Agents:
  risk       -> RiskAnalystAgent (Phase 1-4: local ML + optional LLM NLG + guardrails)
  trading    -> TradingAgent (stress injector status)
  reporting  -> ReportingAgent (DB wallet/risk counts)
  compliance -> ComplianceAgent (Phase 3 approval-gate enforcement)
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from app.agent.base import AgentResult, AgentAction
from app.agent.risk_agent import run_risk_agent, _approval_gate
from app.agent.trace import trace_event, new_trace_id, save_session, now_iso

logger = logging.getLogger(__name__)

# ---- rule-based intent detection (0 LLM) ----
_TRADING_KW = ("mua", "bán", "order", "lệnh", "thị trường", "price", "khớp", "trade", "market", "lệnh mua")
_REPORTING_KW = ("báo cáo", "dashboard", "thống kê", "số liệu", "tổng quan", "report")
_COMPLIANCE_KW = ("block", "blocklist", "chặn", "pháp lý", "kiểm duyệt", "approval", "phê duyệt", "compliance")
_RISK_KW = ("rủi ro", "ví", "scan", "0x", "scam", "blacklisted", "hack", "rủi ro cao")


def _intent(message: str) -> str:
    m = (message or "").lower()
    if any(k in m for k in _COMPLIANCE_KW):
        return "compliance"
    if any(k in m for k in _REPORTING_KW):
        return "reporting"
    if any(k in m for k in _TRADING_KW):
        return "trading"
    if "0x" in m or any(k in m for k in _RISK_KW):
        return "risk"
    return "risk"  # default: most queries are risk-related


@dataclass
class CrewResult:
    intent: str = ""
    dispatch: str = ""
    answer: str = ""
    tool_calls: List[Dict[str, Any]] = field(default_factory=list)
    provider: str = "local_offline"
    model_used: Optional[str] = None
    requires_approval: bool = False
    approval_reason: str = ""
    trace_id: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_agent_result(self) -> AgentResult:
        actions: List[AgentAction] = [
            AgentAction(tool=tc.get("tool", ""), args=tc.get("args", {}), reason=tc.get("reason", ""))
            for tc in self.tool_calls
        ]
        return AgentResult(
            answer=self.answer,
            tool_calls=actions,
            model_used=self.model_used,
            provider=self.provider,
            requires_approval=self.requires_approval,
            approval_reason=self.approval_reason,
            metadata={**self.metadata, "intent": self.intent, "dispatch": self.dispatch, "trace_id": self.trace_id},
        )


class _CrewAgentBase:
    name = "crew_agent"

    def respond(self, message: str, context: Optional[Dict[str, Any]], session: Any) -> AgentResult:
        raise NotImplementedError


class TradingAgent(_CrewAgentBase):
    """Read-only: stress injector status (offline)."""
    name = "TradingAgent"

    def respond(self, message, context, session):
        from app.services.stress_service import orchestrator  # lazy (no circular import)
        st = orchestrator.status()
        answer = (f"[TradingAgent] Trạng thái stress injector: running={st.get('running')}, "
                  f"rate={st.get('rate')} tx/s, injected={st.get('injected')}, "
                  f"detected={st.get('detected')}, blocked={st.get('blocked')}, "
                  f"accuracy={st.get('accuracy')}%. Dùng /agent/risk để phân tích ví cụ thể.")
        return AgentResult(
            answer=answer,
            tool_calls=[AgentAction(tool="stress.status", args={}, reason="read StressOrchestrator.status")],
            provider="local_offline",
            metadata={"stress_status": st},
        )


class ReportingAgent(_CrewAgentBase):
    """Read-only: DB wallet/risk counts (offline)."""
    name = "ReportingAgent"

    def respond(self, message, context, session):
        count = 0; total = 0
        try:
            from app.models.models import Wallet
            if session is not None:
                count = int(session.query(Wallet).filter(Wallet.risk_score >= 60).count())
                total = int(session.query(Wallet).count())
        except Exception as e:  # noqa: BLE001
            logger.debug(f"ReportingAgent DB read failed: {e}")
        answer = (f"[ReportingAgent] Tổng quan hệ thống: {total} ví, trong đó {count} ví high-risk (risk>=60).")
        return AgentResult(
            answer=answer,
            tool_calls=[AgentAction(tool="accounts.risky", args={}, reason="count risky wallets via DB")],
            provider="local_offline",
            metadata={"risky_count": count, "total_wallets": total},
        )


class ComplianceAgent(_CrewAgentBase):
    """Enforces Phase 3 approval gate on a risk score (offline)."""
    name = "ComplianceAgent"

    def respond(self, message, context, session):
        score = 0.0; level = "LOW"
        obs = (context or {}).get("observation") if context else None
        r = (obs or {}).get("risk") if isinstance(obs, dict) else None
        if isinstance(r, dict):
            score = float(r.get("total_score", 0) or 0)
            level = r.get("risk_level", "LOW")
        if score >= 90:
            level = "CRITICAL"
        elif score >= 70:
            level = "HIGH"
        req, reason = _approval_gate(score, level)  # Phase 3 gate reused
        answer = (f"[ComplianceAgent] Rủi ro {level} (score={score}). requires_approval={req}: {reason}")
        return AgentResult(
            answer=answer,
            tool_calls=[AgentAction(tool="approval_gate", args={"score": score, "level": level}, reason="Phase 3 compliance gate")],
            provider="local_offline",
            requires_approval=req,
            approval_reason=reason,
            metadata={"score": score, "risk_level": level, "requires_approval": req},
        )


_agents: Optional["AgentCrew"] = None


class AgentCrew:
    """Rule-based crew dispatcher over Risk/Trading/Reporting/Compliance agents."""

    def __init__(self) -> None:
        self.agents: Dict[str, _CrewAgentBase] = {
            "trading": TradingAgent(),
            "reporting": ReportingAgent(),
            "compliance": ComplianceAgent(),
        }

    def dispatch(self, message: str, context: Optional[Dict[str, Any]] = None,
                 session: Any = None, session_id: Optional[str] = None,
                 wallet_address: Optional[str] = None) -> CrewResult:
        intent = _intent(message)
        sid = session_id or (context or {}).get("session_id")
        trace_id = new_trace_id()
        if sid:
            trace_event(sid, trace_id, "crew.start", {"message": (message or "")[:200], "intent": intent})

        if intent == "risk":
            # full Phase 1-4 agent (local ML + optional LLM NLG + guardrails)
            res = run_risk_agent(message=message, context=context, session=session,
                                 wallet_address=wallet_address, session_id=sid)
            dispatch = "RiskAnalystAgent"
            answer = res.answer
            tool_calls = [{"tool": a.tool, "args": a.args, "reason": a.reason} for a in (res.tool_calls or [])]
            provider = res.provider; model_used = res.model_used
            requires_approval = res.requires_approval; approval_reason = res.approval_reason
            meta = {**res.metadata, "wallet": wallet_address}
        else:
            agent = self.agents.get(intent) or self.agents["reporting"]
            res = agent.respond(message=message, context=context, session=session)
            dispatch = type(agent).__name__
            answer = res.answer
            tool_calls = [{"tool": a.tool, "args": a.args, "reason": a.reason} for a in (res.tool_calls or [])]
            provider = res.provider; model_used = res.model_used
            requires_approval = res.requires_approval; approval_reason = res.approval_reason
            meta = dict(res.metadata or {})

        out = CrewResult(
            intent=intent, dispatch=dispatch, answer=answer, tool_calls=tool_calls,
            provider=provider, model_used=model_used,
            requires_approval=requires_approval, approval_reason=approval_reason,
            trace_id=trace_id, metadata={**meta, "session_id": sid},
        )
        if sid:
            save_session(sid, {"intent": intent, "dispatch": dispatch, "trace_id": trace_id,
                               "requires_approval": requires_approval, "provider": provider,
                               "answer": (answer or "")[:200], "updated_at": now_iso()})
            trace_event(sid, trace_id, "crew.respond", {"dispatch": dispatch,
                    "requires_approval": requires_approval, "provider": provider, "intent": intent})
        return out


def get_crew() -> AgentCrew:
    global _agents
    if _agents is None:
        _agents = AgentCrew()
    return _agents
