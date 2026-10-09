"""Phase 5b: lightweight in-process state machine (LangGraph-style, NO langgraph pip).

Nodes = agents exposing `respond(message, context, session) -> AgentResult`.
Edges = conditional transitions over a shared `State`. Adapter pattern: when
langgraph becomes pip-installable, Graph.run can delegate to a CompiledGraph
without changing node contracts.
"""
from __future__ import annotations
import logging
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional
from app.agent.base import AgentResult, AgentAction
from app.agent.trace import trace_event, new_trace_id, now_iso

logger = logging.getLogger(__name__)


@dataclass
class State:
    message: str = ""
    wallet_address: Optional[str] = ""
    risk: Dict[str, Any] = field(default_factory=dict)
    analysis: List[Dict[str, Any]] = field(default_factory=list)
    decisions: List[Dict[str, Any]] = field(default_factory=list)
    approvals: List[Dict[str, Any]] = field(default_factory=dict)
    final_answer: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)

    def update(self, node: str, result: AgentResult) -> None:
        self.analysis.append({
            "node": node,
            "answer": (result.answer or "")[:200],
            "provider": result.provider,
            "model_used": result.model_used,
            "requires_approval": result.requires_approval,
            "tool_calls": [{"tool": a.tool, "args": a.args, "reason": a.reason} for a in (result.tool_calls or [])],
        })
        self.metadata.update(result.metadata or {})
        if "risk_score" in (result.metadata or {}):
            self.risk = {**self.risk, "total_score": result.metadata.get("risk_score"),
                         "risk_level": result.metadata.get("risk_level"),
                         "db_risk_score": result.metadata.get("db_risk_score")}


@dataclass
class Edge:
    src: str
    dst: str
    condition: Optional[Callable[[State], bool]] = None


class Graph:
    def __init__(self, name: str = "crew"):
        self.name = name
        self._nodes: Dict[str, Any] = {}
        self._edges: List[Edge] = []
        self._entry: Optional[str] = None

    def add_node(self, name, agent) -> "Graph":
        self._nodes[name] = agent
        if self._entry is None:
            self._entry = name
        return self

    def add_edge(self, src, dst, condition=None) -> "Graph":
        self._edges.append(Edge(src, dst, condition))
        return self

    def run(self, message: str, context: Optional[Dict[str, Any]] = None,
            session: Any = None, session_id: Optional[str] = None,
            wallet_address: Optional[str] = None) -> State:
        state = State(message=message, wallet_address=wallet_address)
        trace_id = new_trace_id()
        sid = session_id or (context or {}).get("session_id")
        if sid:
            trace_event(sid, trace_id, "graph.start", {"graph": self.name, "entry": self._entry})
        node_name = self._entry
        visited = set(); steps = 0; max_steps = 6
        while node_name and node_name in self._nodes and node_name not in visited and steps < max_steps:
            visited.add(node_name)
            node = self._nodes[node_name]
            try:
                agent_ctx = {"observation": dict(state.risk), "wallet_address": wallet_address, **(context or {})}
                result = node.respond(message=message, context=agent_ctx, session=session)
            except Exception as e:  # noqa: BLE001
                logger.exception(f"Graph node {node_name} failed: {e}")
                result = AgentResult(answer=f"[{node_name}] gặp lỗi: {e}", provider="local_offline")
            state.update(node_name, result)
            nxt = None
            for e in self._edges:
                if e.src == node_name and (e.condition is None or e.condition(state)):
                    nxt = e.dst; break
            node_name = nxt; steps += 1
        state.final_answer = state.analysis[-1]["answer"] if state.analysis else ""
        if sid:
            trace_event(sid, trace_id, "graph.done", {"nodes_run": [a["node"] for a in state.analysis],
                    "final_answer_len": len(state.final_answer)})
        return state


class RiskAgentNode:
    """Adapter so the Phase 1-4 RiskAnalystAgent fits the Graph node contract."""
    def __init__(self) -> None:
        self.name = "RiskAnalystAgent"
    def respond(self, message, context, session) -> AgentResult:
        from app.agent.risk_agent import run_risk_agent  # lazy (no circular import)
        wallet_address = (context or {}).get("wallet_address")
        res = run_risk_agent(message=message, context=context, session=session,
                             wallet_address=wallet_address,
                             session_id=(context or {}).get("session_id"))
        # Phase 5b: enrich with DB-stored risk_score so the compliance edge can fire
        # even when the on-demand scan re-scores a seed HIGH-risk wallet to LOW.
        if wallet_address and session is not None:
            try:
                from app.models.models import Wallet
                w = session.query(Wallet).filter(Wallet.address == wallet_address).first()
                if w is not None:
                    res.metadata["db_risk_score"] = float(w.risk_score or 0.0)
            except Exception as e:  # noqa: BLE001
                logger.debug(f"RiskAgentNode db_risk_score lookup failed: {e}")
        return res


def build_default_graph() -> Graph:
    """risk -> compliance (if anomaly score>=70) -> reporting -> end; else risk -> reporting."""
    from app.agent.crew import ReportingAgent, ComplianceAgent  # lazy
    g = Graph("sentinel_crew")
    g.add_node("risk", RiskAgentNode())
    g.add_node("compliance", ComplianceAgent())
    g.add_node("reporting", ReportingAgent())
    def _anomaly(st):
        return float(st.risk.get("total_score", 0) or 0) >= 70 or float(st.risk.get("db_risk_score", 0) or 0) >= 70
    g.add_edge("risk", "compliance", condition=_anomaly)
    g.add_edge("compliance", "reporting", condition=lambda s: True)
    g.add_edge("risk", "reporting", condition=lambda s: not _anomaly(s))
    return g
