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
        for _ in range(self.max_steps):
            action = self.plan(message=message, context={**context, "observation": observation})
            if action is None:
                break
            observation = {**observation, **self.act(action, session)}
            steps += 1
            if steps >= self.max_steps:
                break
        observation["steps"] = steps
        result = self.respond(message=message, observation=observation, context=context)
        return result
