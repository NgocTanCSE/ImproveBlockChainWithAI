"""Core agent primitives: Action, Result, and the BaseAgent contract (Phase 0 scaffold).

Offline-first: agents never hard-depend on an LLM. The LLM (Cloudflare Workers AI)
is invoked only at the `respond` stage for NLG, with a local deterministic fallback
when CLOUDFLARE_API_TOKEN is absent.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from app.core.config import CLOUDFLARE_REQUEST_TIMEOUT_SECONDS
from app.agent.trace import trace_event, new_trace_id  # Phase 4: Redis trace hooks

logger = logging.getLogger(__name__)


@dataclass
class AgentAction:
    """A single tool invocation the agent decided to perform."""

    tool: str
    args: Dict[str, Any] = field(default_factory=dict)
    reason: str = ""


@dataclass
class AgentResult:
    """Output of an agent turn, returned to the route layer."""

    answer: str
    tool_calls: List[AgentAction] = field(default_factory=list)
    model_used: Optional[str] = None
    provider: Optional[str] = "local_offline"
    requires_approval: bool = False
    approval_reason: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)


class BaseAgent:
    """Minimal agent contract: plan -> act -> respond (loop <= max_steps)."""

    def __init__(self, name: str = "base", max_steps: int = 3, timeout: Optional[int] = None) -> None:
        self.name = name
        self.max_steps = max_steps
        self.timeout = timeout or CLOUDFLARE_REQUEST_TIMEOUT_SECONDS

    def plan(self, message: str, context: Dict[str, Any]) -> Optional[AgentAction]:
        raise NotImplementedError

    def act(self, action: AgentAction, session: Any) -> Dict[str, Any]:
        raise NotImplementedError

    def respond(self, message: str, observation: Dict[str, Any], context: Dict[str, Any]) -> AgentResult:
        raise NotImplementedError

    def run(self, message: str, context: Optional[Dict[str, Any]] = None, session: Any = None,
            session_id: Optional[str] = None, trace_id: Optional[str] = None) -> AgentResult:
        context = context or {}
        observation: Dict[str, Any] = {}
        steps = 0
        if session_id:
            trace_id = trace_id or new_trace_id()
            trace_event(session_id, trace_id, "start", {"message": (message or "")[:200]})
        for _ in range(self.max_steps):
            action = self.plan(message=message, context={**context, "observation": observation})
            if action is None:
                break
            if session_id:
                trace_event(session_id, trace_id, "plan", {"tool": action.tool, "reason": (action.reason or "")[:200]})
            observation = {**observation, **self.act(action, session)}
            if session_id:
                _obs = observation.get("observation", {})
                _risk = _obs.get("risk") if isinstance(_obs.get("risk"), dict) else {}
                trace_event(session_id, trace_id, "act", {"wallet": _obs.get("wallet"), "ok": _obs.get("ok"),
                        "risk_score": _risk.get("total_score"), "risk_level": _risk.get("risk_level")})
            steps += 1
            if steps >= self.max_steps:
                break
        observation["steps"] = steps
        result = self.respond(message=message, observation=observation, context=context)
        if session_id:
            trace_event(session_id, trace_id, "respond", {"answer_len": len(result.answer or ""),
                    "provider": result.provider, "model_used": result.model_used,
                    "requires_approval": result.requires_approval,
                    "risk_score": result.metadata.get("risk_score")})
        return result
