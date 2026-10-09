"""Agent package — offline-first orchestration layer (Phase 0: RiskAnalystAgent).

Importing this package is cheap: heavy ML/graph modules are imported lazily inside
`app.agent.tools`, so there is no import-time cost or circular dependency.
"""
from app.agent.risk_agent import RiskAnalystAgent, run_risk_agent
from app.agent.crew import (  # Phase 5: multi-agent crew
    AgentCrew,
    get_crew,
    TradingAgent,
    ReportingAgent,
    ComplianceAgent,
)
from app.agent.llm_quota import LLMQuota, get_quota  # Phase 5b: LLM quota
from app.agent.graph import Graph, State, Edge, build_default_graph, RiskAgentNode  # Phase 5b: state machine

__all__ = [
    "RiskAnalystAgent",
    "run_risk_agent",
    "AgentCrew",
    "get_crew",
    "TradingAgent",
    "ReportingAgent",
    "ComplianceAgent",
    "LLMQuota",
    "get_quota",
    "Graph",
    "State",
    "Edge",
    "build_default_graph",
    "RiskAgentNode",
]
