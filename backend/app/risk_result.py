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

"""Canonical `RiskResult` contract for every wallet-scan surface.

The legacy scan payload is kept for existing callers, but both the scan and
risk endpoints add these canonical fields. UI clients can ignore everything
else and still render a complete result.
"""

from __future__ import annotations

from typing import Any, Mapping, Optional

from pydantic import BaseModel, Field


def _first_number(*values: Any) -> float:
    """First value that parses as a number. Never treats 0.0 as "missing"."""
    for value in values:
        if value is None:
            continue
        try:
            return float(value)
        except (TypeError, ValueError):
            continue
    return 0.0


class RiskSignal(BaseModel):
    key: str
    label: str
    detected: bool = False
    confidence: float = 0.0
    source: str = "rules"


class RiskResult(BaseModel):
    schema_version: str = "risk-result/v1"
    wallet: str
    # Decision score: what screening/blocking acts on (assessment + durable intel).
    risk_score: float
    # What the model actually returned on this run.
    model_score: float = 0.0
    assessment_score: float = 0.0
    assessment_level: str = "LOW"
    screening_score: float = 0.0
    score_retained: bool = False
    score_source: str = "assessment"
    risk_level: str
    confidence: float
    signals: list[RiskSignal] = Field(default_factory=list)
    cluster_id: Optional[str] = None
    network_findings: dict[str, Any] = Field(default_factory=dict)
    model_version: str = "unknown"
    feature_version: Optional[str] = None
    policy_version: str = "builtin-v1"
    evidence_id: Optional[str] = None


_SIGNAL_LABELS = {
    "money_laundering": "Money laundering",
    "wash_trading": "Wash trading",
    "scam": "Scam / honeypot",
}


def _signals_from_details(details: Mapping[str, Any]) -> list[RiskSignal]:
    breakdown = details.get("breakdown") or {}
    signals: list[RiskSignal] = []
    for key, label in _SIGNAL_LABELS.items():
        info = breakdown.get(key) or {}
        signals.append(
            RiskSignal(
                key=key,
                label=label,
                detected=bool(info.get("detected")),
                confidence=round(float(info.get("confidence") or 0.0), 4),
                source="rules",
            )
        )

    ml = breakdown.get("ml_prediction") or {}
    if ml.get("ml_available"):
        signals.append(
            RiskSignal(
                key="ml_prediction",
                label="ML fraud probability",
                # "Detected" means the model is allowed to drive a decision and
                # says fraud. A shadow-mode probability is context only; marking
                # it detected made a 0-score wallet show "1/4 signals".
                detected=bool(
                    ml.get("ml_decision_eligible")
                    and ml.get("ml_direction") == "fraud"
                ),
                confidence=round(float(ml.get("ml_confidence") or 0.0), 4),
                source="ml",
            )
        )
    return signals


def _network_findings(details: Mapping[str, Any]) -> dict[str, Any]:
    deep_scan = details.get("deep_scan") or {}
    if not deep_scan:
        return {}
    indicators = deep_scan.get("risk_indicators") or {}
    cycles = deep_scan.get("cycles") or []
    return {
        "cycles": len(cycles),
        "high_frequency_cycles": bool(indicators.get("high_frequency_cycles")),
        "centralized_funding": bool(indicators.get("centralized_funding")),
        "counterparties": len(deep_scan.get("counterparties") or []),
    }


def build_risk_result(
    payload: Mapping[str, Any],
    *,
    policy_version: str,
    address: Optional[str] = None,
    cluster_id: Optional[str] = None,
    network_findings: Optional[Mapping[str, Any]] = None,
    evidence_id: Optional[str] = None,
) -> dict[str, Any]:
    details = payload.get("details") or {}
    model_health = payload.get("model_health") or details.get("model_health") or {}
    findings = (
        dict(network_findings)
        if network_findings is not None
        else _network_findings(details)
    )
    result = RiskResult(
        wallet=str(address or payload.get("address") or "").lower(),
        # `risk_score` is the decision score used for screening;
        # `model_score`/`assessment_score` keep the raw model output for
        # evaluation; `score_retained` says whether durable intelligence
        # outranked this run.
        risk_score=round(
            _first_number(payload.get("headline_score"), payload.get("risk_score")),
            2,
        ),
        model_score=round(
            _first_number(payload.get("model_score"), payload.get("risk_score")),
            2,
        ),
        assessment_score=round(
            _first_number(payload.get("assessment_score"), payload.get("risk_score")),
            2,
        ),
        assessment_level=str(
            payload.get("assessment_level") or payload.get("risk_level") or "LOW"
        ),
        screening_score=round(
            _first_number(payload.get("screening_score"), payload.get("headline_score")),
            2,
        ),
        score_retained=bool(payload.get("score_retained")),
        score_source=str(payload.get("score_source") or "assessment"),
        risk_level=str(
            payload.get("headline_level") or payload.get("risk_level") or "LOW"
        ),
        confidence=round(float(payload.get("confidence") or 0.0), 4),
        signals=_signals_from_details(details),
        cluster_id=cluster_id or payload.get("cluster_id"),
        network_findings=findings,
        model_version=str(
            payload.get("model_version") or payload.get("model") or "unknown"
        ),
        feature_version=model_health.get("feature_version"),
        policy_version=policy_version,
        evidence_id=evidence_id,
    )
    return result.model_dump()
