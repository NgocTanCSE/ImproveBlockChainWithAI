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

"""Wallet intelligence: AI risk scanning + multi-hop criminal-network mapping.

This module is the single source of truth for the wallet drill-down page:

* ``GET  /wallets/{address}/risk``            latest persisted assessment
* ``POST /wallets/{address}/scan``            run the local AI engine and persist
* ``GET  /wallets/{address}/risk/history``    assessment timeline (sparkline)
* ``GET  /wallets/{address}/network``         multi-hop graph + network findings

Design notes
------------
* Offline-first: uses the existing ``MultiAgentDetectionEngine`` (heuristics +
  local RandomForest + DeepScanService). No external LLM call.
* Additive API: old endpoints (``/analyze``, ``/wallet/{addr}/connections``,
  ``/wallet/{addr}/transactions``) keep working and are upgraded separately.
* Truthful data: every number is traceable to a DB row or a model output.
  ``Decimal`` / numpy values are normalised before they reach JSON.

Score policy (two different numbers, never mixed)
-------------------------------------------------
* ``assessment_score`` / ``assessment_level``: what *this* pipeline run found.
  It is the number an operator expects after pressing "Run scan".
* ``screening_score``: the operational score used by transfer screening. It is
  the higher of the fresh assessment and *prior intelligence* (blacklist,
  alert history, scenario-seeded entity score) so an externally sourced "this
  is a mixer" verdict is not erased by one quiet window.
* ``headline_score``/``headline_level`` and the canonical RiskResult
  ``risk_score`` are the decision score (``max(assessment, screening)``); they
  are what transfer policy acts on. ``score_retained`` tells the UI when the
  decision score is not the fresh scan, and ``score_source`` says why.

Own scan results are *replaced* by newer scans: only external intelligence
(blacklist / alerts / scenario seed) is retained. An analyst can still lower a
wallet's score explicitly through ``PATCH /wallets/{address}``.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import threading
import time
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.auth import admin_or_analyst
from app.core.database import get_db
from app.decision_events import append_decision_event, latest_event_for_wallet
from app.models.models import Blacklist, RiskAssessment, Transaction, Wallet
from app.risk_result import build_risk_result
from app.transfer_policy import resolve_transfer_policy
from app.utils.api_response import api_success

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Wallet Intelligence"])

ADDRESS_RE = re.compile(r"^0x[a-f0-9]{40}$")
BURN_ADDRESSES = {
    "0x0000000000000000000000000000000000000000",
    "0x000000000000000000000000000000000000dead",
}
SCAN_TTL_SECONDS = int(os.getenv("WALLET_SCAN_TTL_SECONDS", "600") or 600)
# Evidence retention: assessments are legal records. Delete only rows older than
# WALLET_HISTORY_RETENTION_DAYS (default 5 years). WALLET_HISTORY_KEEP is an
# optional per-wallet cap (0 = unlimited) and never triggers a time-based delete.
WALLET_HISTORY_RETENTION_DAYS = int(os.getenv("WALLET_HISTORY_RETENTION_DAYS", "1825") or 0)
HISTORY_KEEP = int(os.getenv("WALLET_HISTORY_KEEP", "0") or 0)
HISTORY_MAX_LIMIT = 2000
MAX_DEPTH = 3
MAX_NODES = 200
MAX_ROWS_PER_LEVEL = 2000

_SCAN_LOCKS: Dict[str, threading.Lock] = {}
_SCAN_LOCKS_GUARD = threading.Lock()


# ---------------------------------------------------------------------------
# Primitive helpers
# ---------------------------------------------------------------------------


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _num(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if hasattr(value, "item"):
        try:
            return float(value.item())
        except (TypeError, ValueError):
            return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _jsonable(value: Any) -> Any:
    """Recursively convert Decimal / numpy / datetimes into JSON-safe values."""
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_jsonable(item) for item in value]
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if value is None or isinstance(value, (str, bool)):
        return value
    # numpy scalars (np.float64, np.int64, np.bool_) expose .item()
    item = getattr(value, "item", None)
    if callable(item):
        try:
            return _jsonable(item())
        except (TypeError, ValueError):
            pass
    tolist = getattr(value, "tolist", None)
    if callable(tolist):
        try:
            return _jsonable(tolist())
        except (TypeError, ValueError):
            pass
    if isinstance(value, (int, float)):
        return value
    return str(value)


def _eth(value: Any) -> float:
    return round(_num(value) / 1_000_000_000_000_000_000, 8)


def _validate_address(address: str) -> str:
    normalized = (address or "").strip().lower()
    if not ADDRESS_RE.match(normalized):
        raise HTTPException(status_code=400, detail="Invalid Ethereum address format")
    return normalized


def _risk_level(score: float) -> str:
    """Same bands as the detection engine (90/70/50) so API and UI agree."""
    if score >= 90:
        return "CRITICAL"
    if score >= 70:
        return "HIGH"
    if score >= 50:
        return "MEDIUM"
    return "LOW"


def _recommended_action(headline_level: str, blacklisted: bool) -> str:
    if blacklisted or headline_level in ("HIGH", "CRITICAL"):
        return "BLOCK_WALLET"
    if headline_level == "MEDIUM":
        return "ESCALATE"
    return "MONITOR"


_ACTION_ORDER = ("MONITOR", "ESCALATE", "BLOCK_WALLET")


def _align_actions(
    suggested: Sequence[Any], recommended: str
) -> Tuple[List[str], str]:
    """Make the engine's suggestion and the policy action one coherent answer.

    The engine ranks the *assessment*; ``recommended_action`` applies policy to
    the decision score. Surfacing "MONITOR" next to "BLOCK_WALLET" reads like a
    bug to an analyst. Escalate both to the stronger action instead of showing
    two contradictory instructions, keeping the original wording available.
    """
    cleaned = [
        str(item).strip().upper()
        for item in suggested or []
        if str(item).strip()
    ]
    known = [item for item in cleaned if item in _ACTION_ORDER]
    extra = [item for item in cleaned if item not in _ACTION_ORDER]
    if not known:
        return ([recommended] + extra, recommended)
    engine_action = max(known, key=_ACTION_ORDER.index)
    final = max(engine_action, recommended, key=_ACTION_ORDER.index)
    ordered = [final] + [item for item in known if item != final] + extra
    return (ordered, final)


def _lock_for(address: str) -> threading.Lock:
    with _SCAN_LOCKS_GUARD:
        return _SCAN_LOCKS.setdefault(address, threading.Lock())


def _short(address: str) -> str:
    if not address:
        return ""
    if len(address) <= 14:
        return address
    return f"{address[:8]}...{address[-6:]}"


# ---------------------------------------------------------------------------
# Transactions <-> engine payload
# ---------------------------------------------------------------------------


def _tx_payload(tx: Transaction) -> Dict[str, Any]:
    return {
        "tx_hash": tx.tx_hash,
        "from_address": (tx.from_address or "").lower(),
        "to_address": (tx.to_address or "").lower(),
        # Explicit wei keeps the unit unambiguous after the value becomes a
        # float; the detectors must never guess wei vs ETH from magnitude.
        "value_wei": float(tx.value or 0),
        "value": float(tx.value or 0),
        "timestamp": tx.timestamp,
        "chain_id": tx.chain_id or "ethereum",
        "is_flagged": bool(tx.is_flagged),
        "flag_reason": tx.flag_reason,
    }


def _load_transactions(
    session: Session,
    address: str,
    *,
    chain: str = "ethereum",
    all_chains: bool = False,
    limit: int = 500,
    window_days: int = 365,
) -> List[Transaction]:
    """Load transactions for a wallet, newest first.

    ``chain`` filters to one chain. The AI pipeline passes ``all_chains=True``
    because cross-chain behaviour (chain hopping) can only be observed when
    rows from every chain reach the detectors.
    """
    cutoff = _utcnow() - timedelta(days=max(1, window_days))
    query = session.query(Transaction).filter(
        or_(
            Transaction.from_address == address,
            Transaction.to_address == address,
        ),
    )
    if not all_chains:
        query = query.filter(Transaction.chain_id == chain)
    query = query.filter(
        or_(Transaction.timestamp.is_(None), Transaction.timestamp >= cutoff)
    )
    return (
        query.order_by(Transaction.timestamp.desc().nullslast())
        .limit(max(1, min(limit, 1000)))
        .all()
    )


def _load_neighbourhood(
    session: Session,
    address: str,
    direct: Sequence[Transaction],
    *,
    limit: int = 300,
    window_days: int = 365,
) -> List[Transaction]:
    """Load one hop of counterparties around ``address``.

    Relational typologies need both sides of an edge. Structuring fan-in, a
    pass-through gateway and a value-preserving wash cycle are all invisible
    when the scan only sees the target's own rows; the ring members each see a
    single leg. This fetches what the direct counterparties did around the same
    window, bounded so a hub wallet cannot pull the whole ledger into memory.

    Only counterparties that appear in the target's own rows are followed, so
    the result is a neighbourhood, not a graph expansion.
    """
    counterparties = {
        (tx.from_address or "").lower()
        for tx in direct
        if (tx.from_address or "").lower() not in ("", address)
    } | {
        (tx.to_address or "").lower()
        for tx in direct
        if (tx.to_address or "").lower() not in ("", address)
    }
    if not counterparties:
        return []

    cutoff = _utcnow() - timedelta(days=max(1, window_days))
    rows = (
        session.query(Transaction)
        .filter(
            or_(
                Transaction.from_address.in_(counterparties),
                Transaction.to_address.in_(counterparties),
            ),
            or_(Transaction.timestamp.is_(None), Transaction.timestamp >= cutoff),
        )
        .order_by(Transaction.timestamp.desc().nullslast())
        .limit(max(0, limit))
        .all()
    )
    seen = {tx.id for tx in direct}
    return [row for row in rows if row.id not in seen]


def _confidence(result: Dict[str, Any], tx_count: int) -> float:
    """Confidence in the *decision*, in [0, 1].

    Only an ML verdict the runtime is allowed to act on contributes its margin.
    Shadow-mode ML does not drive the score, so using its margin reported high
    confidence for a verdict that came entirely from heuristics (and vice
    versa). Fall back to the evidence-based estimate in that case.
    """
    breakdown = result.get("breakdown") or {}
    ml = breakdown.get("ml_prediction") or {}
    detected = sum(
        1
        for key in ("money_laundering", "wash_trading", "scam")
        if (breakdown.get(key) or {}).get("detected")
    )
    # Confidence belongs to whichever layer produced the decision. If rules
    # fired, report their evidence strength: borrowing the ML margin here made a
    # rules-based 78% score display "confidence 6%" because the model happened
    # to sit just under its threshold.
    if detected:
        return round(min(0.95, 0.5 + 0.15 * detected + min(tx_count, 50) / 250), 4)
    # No rule fired and ML is the only possible driver: use its margin, but only
    # when the model was decision-eligible and says fraud.
    if ml.get("ml_available") and ml.get("ml_decision_eligible") and ml.get("ml_direction") == "fraud":
        return round(max(0.0, min(1.0, _num(ml.get("ml_confidence")))), 4)
    return round(min(0.5, 0.2 + min(tx_count, 50) / 250), 4)


def _english_insight(
    score: float,
    level: str,
    breakdown: Dict[str, Any],
    deep_scan: Optional[Dict[str, Any]],
    detection_count: int,
) -> str:
    parts: List[str] = []
    labels = (
        ("money_laundering", "money laundering"),
        ("wash_trading", "wash trading"),
        ("scam", "scam behavior"),
    )
    for key, label in labels:
        info = breakdown.get(key) or {}
        if info.get("detected"):
            parts.append(f"{label} ({_num(info.get('confidence')) * 100:.0f}% confidence)")

    ml = breakdown.get("ml_prediction") or {}
    # Only an eligible ML verdict is a signal. A shadow-mode probability is
    # context and must not appear in "from N signal(s)" for a 0-score wallet.
    if ml.get("ml_available") and ml.get("ml_decision_eligible"):
        parts.append(f"ML fraud probability {_num(ml.get('ml_score')):.1f}%")

    if deep_scan:
        indicators = deep_scan.get("risk_indicators") or {}
        if indicators.get("high_frequency_cycles"):
            parts.append("rapid transaction cycles")
        cycles = deep_scan.get("cycles") or []
        if cycles:
            parts.append(f"{len(cycles)} return cycle(s)")

    if not parts:
        return (
            f"Risk {score:.1f}% ({level}). No detection agent exceeded its "
            "threshold in the analysed window."
        )
    return (
        f"Risk {score:.1f}% ({level}) from {max(detection_count, 1)} signal(s): "
        + "; ".join(parts)
        + "."
    )


def _build_details(
    result: Dict[str, Any],
    transactions: Sequence[Dict[str, Any]],
    *,
    model_health: Dict[str, Any],
) -> Dict[str, Any]:
    timestamps = [tx.get("timestamp") for tx in transactions if tx.get("timestamp")]
    return {
        "breakdown": result.get("breakdown") or {},
        "deep_scan": result.get("deep_scan"),
        "contributions": {
            "ml": _num(result.get("ml_contribution")),
            "heuristic": _num(result.get("heuristic_contribution")),
        },
        "engine_actions": result.get("suggested_actions") or [],
        "raw_insight": result.get("ai_insight"),
        "model_health": model_health,
        "window": {
            "tx_count": len(transactions),
            "from": min(timestamps).isoformat() if timestamps else None,
            "to": max(timestamps).isoformat() if timestamps else None,
            "chain": transactions[0].get("chain_id") if transactions else "ethereum",
        },
    }


# ---------------------------------------------------------------------------
# Persistence & payloads
# ---------------------------------------------------------------------------


def build_details(
    result: Dict[str, Any],
    transactions: Sequence[Dict[str, Any]],
    model_health: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Public wrapper used by the background scanner."""
    return _build_details(result, transactions, model_health=model_health or {})


def confidence_for(result: Dict[str, Any], tx_count: int) -> float:
    """Public wrapper used by the background scanner."""
    return _confidence(result, tx_count)


def persist_scan_result(
    session: Session,
    wallet: Wallet,
    result: Dict[str, Any],
    details: Dict[str, Any],
    *,
    confidence: float,
    feature_count: Optional[int] = None,
    model_version: Optional[str] = None,
) -> RiskAssessment:
    """Store one assessment and keep the per-wallet history bounded."""
    now = _utcnow()
    row = RiskAssessment(
        wallet_id=wallet.id,
        score=float(_num(result.get("total_score"))),
        risk_level=str(result.get("risk_level") or "LOW"),
        details=_jsonable(details),
        model_version=str(
            model_version
            or result.get("model_version")
            or result.get("model")
            or "Multi-Agent-v1.1"
        ),
        feature_count=int(feature_count or 0),
        confidence_score=float(confidence or 0.0),
        assessed_at=now,
    )
    session.add(row)

    # A fresh assessment REPLACES the previous one. The old `max(old, new)`
    # rule meant a wallet seeded at 99 could never be re-scored: every later
    # scan returned "99" with zero detections, because the stale stored value
    # outranked the fresh model output. External intelligence (blacklist,
    # alerts, sanctions) is durable and is applied at read time by
    # ``_prior_intelligence``; it does not need to live in this mutable cache.
    model_score = float(_num(result.get("total_score")))
    wallet.risk_score = model_score
    wallet.last_scanned_at = now
    wallet.updated_at = now
    session.commit()
    session.refresh(row)

    _prune_assessment_history(session, wallet)

    return row


def _prune_assessment_history(session: Session, wallet: Wallet) -> int:
    """Prune assessments per retention policy, recording an audit entry.

    Retention is time-based (``WALLET_HISTORY_RETENTION_DAYS``, default 5 years).
    ``WALLET_HISTORY_KEEP`` optionally caps rows per wallet (0 disables the cap).
    Delete and audit are committed together so the audit row can never describe a
    delete that did not happen, and vice versa.
    """
    from app.audit import append_audit

    cutoff = _utcnow() - timedelta(days=WALLET_HISTORY_RETENTION_DAYS)
    old_ids = [
        item[0]
        for item in (
            session.query(RiskAssessment.id)
            .filter(
                RiskAssessment.wallet_id == wallet.id,
                RiskAssessment.assessed_at < cutoff,
            )
            .all()
        )
    ]

    if HISTORY_KEEP > 0:
        kept_ids = [
            item[0]
            for item in (
                session.query(RiskAssessment.id)
                .filter(RiskAssessment.wallet_id == wallet.id)
                .order_by(RiskAssessment.assessed_at.desc())
                .offset(HISTORY_KEEP)
                .all()
            )
        ]
        old_ids = sorted(set(old_ids) | set(kept_ids))

    if not old_ids:
        return 0

    append_audit(
        session,
        action_type="RISK_ASSESSMENT_PRUNE",
        entity_type="wallet",
        entity_id=wallet.id,
        details={
            "wallet_address": wallet.address,
            "deleted_rows": len(old_ids),
            "cutoff": cutoff.isoformat(),
            "retention_days": WALLET_HISTORY_RETENTION_DAYS,
            "keep_cap": HISTORY_KEEP,
        },
    )
    session.query(RiskAssessment).filter(RiskAssessment.id.in_(old_ids)).delete(
        synchronize_session=False
    )
    session.commit()
    return len(old_ids)


def _latest_assessment(session: Session, wallet_id: Any) -> Optional[RiskAssessment]:
    return (
        session.query(RiskAssessment)
        .filter(RiskAssessment.wallet_id == wallet_id)
        .order_by(RiskAssessment.assessed_at.desc())
        .first()
    )


def _is_blacklisted(session: Session, address: str) -> bool:
    """True when either the sanctions table or the wallet row says so.

    Scenario seeds and imports set ``wallets.is_blacklisted`` without inserting a
    ``blacklist`` row; the UI must not show "not blacklisted" for a wallet the
    same loader marked as sanctioned.
    """
    if session.query(Blacklist.id).filter(
        Blacklist.address == address, Blacklist.is_active.is_(True)
    ).first() is not None:
        return True
    wallet = session.query(Wallet).filter(Wallet.address == address).first()
    return bool(wallet and wallet.is_blacklisted)


def _prior_intelligence(session: Session, wallet: Wallet) -> Tuple[float, Optional[str]]:
    """Return the durable external score for this wallet and where it came from.

    Scans are observations; blacklists, sanctions, imported labels and an
    analyst's explicit override are standing facts. Keeping them in
    ``wallets.intel_risk_score`` means "scan again" always shows the fresh
    result while transfer screening keeps honouring the higher standing
    verdict.
    """
    if _is_blacklisted(session, wallet.address):
        return 100.0, "blacklist"
    if wallet.intel_risk_score is not None:
        score = float(_num(wallet.intel_risk_score))
        if score > 0:
            return score, "scenario" if wallet.scenario_id else "imported"
    return 0.0, None


def _first_number(*values: Any) -> float:
    """First value that is actually a number.

    Plain ``or`` chains are wrong here: a legitimate score of 0.0 is falsy and
    would silently fall through to another field, which is how a zero-scoring
    scan read back as a retained 99.
    """
    for value in values:
        if value is None:
            continue
        try:
            return float(value)
        except (TypeError, ValueError):
            continue
    return 0.0


def _score_block(
    session: Session, wallet: Wallet, assessment_score: float
) -> Dict[str, Any]:
    """Combine the fresh assessment with durable intelligence into one score."""
    stored_score = float(_num(wallet.risk_score))
    prior_score, prior_source = _prior_intelligence(session, wallet)
    decision = max(assessment_score, prior_score)
    retained = decision > assessment_score
    return {
        "assessment_score": round(assessment_score, 2),
        "assessment_level": _risk_level(assessment_score),
        "screening_score": round(decision, 2),
        "screening_level": _risk_level(decision),
        "retained_score": round(prior_score, 2) if retained else 0.0,
        "score_retained": retained,
        "score_source": "assessment" if not retained else (prior_source or "assessment"),
        "stored_risk_score": stored_score,
        "headline_score": round(decision, 2),
        "headline_level": _risk_level(decision),
        "score_delta": round(decision - assessment_score, 2),
    }


def _decision_basis(
    breakdown: Dict[str, Any], model_health: Optional[Dict[str, Any]]
) -> Dict[str, Any]:
    """State which layer produced the score, so the UI never implies the ML did.

    The model is advisory: its probability is only decision-eligible when the
    runtime is in ``live`` mode *and* validation clears the non-leak AUC gate.
    Until then the score is rules + graph, and the payload says so explicitly
    instead of leaving an operator to infer it from a model name string.
    """
    ml = breakdown.get("ml_prediction") or {}
    ml_eligible = bool(ml.get("ml_decision_eligible"))
    # Eligible is necessary but not sufficient: the model must also have
    # cleared its operating threshold on this wallet. Otherwise it saw the
    # wallet and stayed silent, which is not the same as "ML decided".
    ml_probability = float(_num(ml.get("ml_probability")))
    ml_threshold = float(_num(ml.get("ml_threshold")))
    ml_fired = bool(
        ml_eligible and ml.get("ml_direction") == "fraud"
        and ml_probability >= ml_threshold
    )
    detected = [
        key
        for key in ("money_laundering", "wash_trading", "scam")
        if (breakdown.get(key) or {}).get("detected")
    ]
    if ml_fired and detected:
        source = "rules_graph_ml"
    elif ml_fired:
        source = "ml_only"
    elif detected:
        source = "rules_graph"
    else:
        source = "no_signal"

    validation = (model_health or {}).get("validation") or {}
    reasons: List[str] = []
    if ml_eligible and not ml_fired:
        reasons.append(
            "ML scored %.1f%%, below its %.1f%% operating threshold"
            % (ml_probability * 100.0, ml_threshold * 100.0)
        )
    if not ml_eligible:
        if ml.get("ml_available"):
            reason = validation.get("reason") or "ML is advisory in shadow mode"
            reasons.append(f"ML not decision-eligible: {reason}")
        else:
            reasons.append("ML unavailable; score from rules and graph only")
    return {
        "score_source": source,
        "ml_decision_eligible": ml_eligible,
        "ml_advisory": bool(ml.get("ml_available")),
        "signals_detected": detected,
        "notes": reasons,
    }


def _assessment_payload(
    session: Session,
    wallet: Wallet,
    row: Optional[RiskAssessment],
    *,
    cached: bool = False,
) -> Dict[str, Any]:
    blacklisted = _is_blacklisted(session, wallet.address)

    if row is None:
        scores = _score_block(session, wallet, 0.0)
        payload = {
            "address": wallet.address,
            "status": "never_scanned",
            "risk_score": 0.0,
            "risk_level": "LOW",
            **scores,
            "confidence": 0.0,
            "blacklisted": blacklisted,
            "model": None,
            "model_health": None,
            "detection_count": 0,
            "transaction_count": int(wallet.total_transactions or 0),
            "feature_count": 0,
            "assessed_at": None,
            "stale": False,
            "cached": False,
            "details": {},
            "ai_insight": None,
            "decision_basis": _decision_basis({}, None),
        }
        suggested, action = _align_actions(
            [], _recommended_action(scores["headline_level"], blacklisted)
        )
        payload["suggested_actions"] = suggested
        payload["recommended_action"] = action
        evidence = latest_event_for_wallet(session, wallet.address)
        payload.update(
            build_risk_result(
                payload,
                policy_version=resolve_transfer_policy(session).version,
                address=wallet.address,
                evidence_id=evidence["event_id"] if evidence else None,
            )
        )
        return _jsonable(payload)

    details = row.details or {}
    breakdown = details.get("breakdown") or {}
    model_score = float(_num(row.score))
    scores = _score_block(session, wallet, model_score)
    headline_level = scores["headline_level"]
    assessed_at = row.assessed_at
    stale = bool(
        assessed_at
        and (_utcnow() - assessed_at) > timedelta(seconds=SCAN_TTL_SECONDS)
    )
    detection_count = 0
    for key in ("money_laundering", "wash_trading", "scam"):
        if (breakdown.get(key) or {}).get("detected"):
            detection_count += 1

    payload = {
        "address": wallet.address,
        "status": "ok",
        # `assessment_score` is this run; `risk_score` is rewritten to the
        # decision score by ``build_risk_result`` below.
        "assessment_score": round(model_score, 2),
        "assessment_level": _risk_level(model_score),
        "model_score": round(model_score, 2),
        "risk_level": str(row.risk_level or _risk_level(model_score)),
        **scores,
        "confidence": float(_num(row.confidence_score)),
        "blacklisted": blacklisted,
        "model": row.model_version,
        "model_health": details.get("model_health"),
        "detection_count": detection_count,
        "transaction_count": int(
            (details.get("window") or {}).get("tx_count")
            or wallet.total_transactions
            or 0
        ),
        "feature_count": int(row.feature_count or 0),
        "assessed_at": assessed_at.isoformat() if assessed_at else None,
        "stale": stale,
        "cached": bool(cached),
        "details": {
            "breakdown": breakdown,
            "deep_scan": details.get("deep_scan"),
            "contributions": details.get("contributions") or {},
            "window": details.get("window") or {},
            "raw_insight": details.get("raw_insight"),
        },
        "ai_insight": _english_insight(
            model_score,
            str(row.risk_level or "LOW"),
            breakdown,
            details.get("deep_scan"),
            detection_count,
        ),
        "decision_basis": _decision_basis(breakdown, details.get("model_health")),
    }
    suggested, action = _align_actions(
        details.get("engine_actions") or [], _recommended_action(headline_level, blacklisted)
    )
    payload["suggested_actions"] = suggested
    payload["recommended_action"] = action
    evidence = latest_event_for_wallet(session, wallet.address)
    payload.update(
        build_risk_result(
            payload,
            policy_version=resolve_transfer_policy(session).version,
            address=wallet.address,
            evidence_id=evidence["event_id"] if evidence else None,
        )
    )
    return _jsonable(payload)


def get_risk_payload(session: Session, address: str) -> Dict[str, Any]:
    normalized = _validate_address(address)
    wallet = session.query(Wallet).filter(Wallet.address == normalized).first()
    if wallet is None:
        # "Never seen" is a valid answer for a risk lookup, not a 404: the
        # wallet page needs to render an unscanned wallet and offer the scan.
        wallet = Wallet(
            address=normalized,
            account_status="active",
            risk_score=0.0,
            total_transactions=0,
        )
        return _assessment_payload(session, wallet, None)
    row = _latest_assessment(session, wallet.id)
    return _assessment_payload(session, wallet, row)


def _require_model_available() -> None:
    """Fail closed when the model artifact is missing.

    Heuristics alone would still produce a number, but that number no longer
    means what the RiskResult contract promises. Refusing to scan is the honest
    behaviour; callers can surface the 503 instead of treating a degraded score
    as a real model verdict.
    """
    from ai.ai_engine import MLRiskPredictor

    health = MLRiskPredictor().health()
    if not bool(health.get("available")):
        logger.error("Risk model unavailable; refusing to scan: %s", health)
        raise HTTPException(
            status_code=503,
            detail="Risk model unavailable: refusing to score without model artifacts",
        )


def scan_wallet(
    session: Session,
    address: str,
    *,
    persist: bool = True,
    force: bool = False,
    tx_limit: int = 500,
    window_days: int = 365,
    chain: str = "ethereum",
) -> Dict[str, Any]:
    """Run the local AI pipeline and (optionally) persist the assessment.

    The address does not have to exist in the ledger yet: an operator must be
    able to screen any real-world address before it is known to the system.
    Unknown addresses get a wallet row (``wallet_created=True``) so the
    assessment, evidence event and later transfer screening share one record.
    """
    normalized = _validate_address(address)
    started = time.monotonic()

    with _lock_for(normalized):
        wallet = session.query(Wallet).filter(Wallet.address == normalized).first()
        wallet_created = False
        if wallet is None:
            wallet = Wallet(address=normalized, account_status="active", risk_score=0.0)
            session.add(wallet)
            session.commit()
            session.refresh(wallet)
            wallet_created = True

        # Burn / zero addresses receive many transfers by design. Scoring them
        # with heuristics produces a false HIGH (observed: 0x...dead -> 85).
        # Keep the graph node (flagged `is_sink`) but do not score or persist.
        if normalized in BURN_ADDRESSES:
            scores = _score_block(session, wallet, 0.0)
            payload = {
                "address": wallet.address,
                "status": "ok",
                "risk_score": 0.0,
                "risk_level": "LOW",
                **scores,
                "confidence": 0.0,
                "blacklisted": False,
                "model": "Sink-Address-Excluded",
                "model_health": None,
                "detection_count": 0,
                "transaction_count": int(wallet.total_transactions or 0),
                "feature_count": 0,
                "assessed_at": None,
                "stale": False,
                "cached": False,
                "sink_address": True,
                "wallet_created": wallet_created,
                "details": {
                    "sink_address": True,
                    "window": {
                        "tx_count": int(wallet.total_transactions or 0),
                        "chain": chain,
                    },
                    "raw_insight": "Burn/zero address: risk scoring skipped.",
                },
                "ai_insight": (
                    "Sink address (burn/zero). Incoming transfers are expected, "
                    "so behavioural risk scoring is not applicable."
                ),
            }
            suggested, action = _align_actions([], "MONITOR")
            payload["suggested_actions"] = suggested
            payload["recommended_action"] = action
            evidence = latest_event_for_wallet(session, wallet.address)
            payload.update(
                build_risk_result(
                    payload,
                    policy_version=resolve_transfer_policy(session).version,
                    address=wallet.address,
                    evidence_id=evidence["event_id"] if evidence else None,
                )
            )
            return _jsonable(payload)

        # Model-first: never fall back to heuristics silently. A missing
        # artifact is a 503, not a different kind of score.
        _require_model_available()

        if not force:
            latest = _latest_assessment(session, wallet.id)
            if latest and latest.assessed_at:
                age = _utcnow() - latest.assessed_at
                if age < timedelta(seconds=SCAN_TTL_SECONDS):
                    return _assessment_payload(session, wallet, latest, cached=True)

        # The pipeline sees every chain: the chain-hopping detector needs rows
        # from more than one chain to fire at all. ``chain`` still scopes the
        # response window metadata and the UI filter.
        db_txs = _load_transactions(
            session,
            normalized,
            chain=chain,
            all_chains=True,
            limit=tx_limit,
            window_days=window_days,
        )
        # Relational typologies (structuring fan-in, pass-through gateways,
        # value-preserving wash cycles) need the counterparties' rows too. One
        # hop, bounded, and without duplicating the direct rows.
        neighbours = _load_neighbourhood(
            session,
            normalized,
            db_txs,
            window_days=window_days,
        )
        transactions = [_tx_payload(tx) for tx in list(db_txs) + list(neighbours)]

        # Imported lazily: keeps app boot cheap and avoids a circular import.
        from ai.ai_engine import MultiAgentDetectionEngine

        engine = MultiAgentDetectionEngine(database_session=session)
        result = _jsonable(
            engine.analyze_wallet(
                wallet_address=normalized,
                transactions=transactions,
            )
        )

        try:
            model_health = _jsonable(engine.ml_predictor.health())
        except Exception:  # pragma: no cover - health must never break a scan
            model_health = {"available": False}

        confidence = _confidence(result, len(transactions))
        details = _build_details(result, transactions, model_health=model_health)
        feature_count = int((model_health or {}).get("n_features") or 0)
        model_version = str(
            (model_health or {}).get("model_version")
            or result.get("model")
            or "unknown"
        )

        if persist:
            row = persist_scan_result(
                session,
                wallet,
                result,
                details,
                confidence=confidence,
                feature_count=feature_count,
                model_version=model_version,
            )
            payload = _assessment_payload(session, wallet, row)
            payload["cached"] = False
            payload["wallet_created"] = wallet_created
            policy_version = str(payload.get("policy_version") or "builtin-v1")
            event = append_decision_event(
                session,
                wallet=wallet.address,
                decision=str(payload.get("recommended_action") or "MONITOR"),
                risk=float(payload.get("headline_score") or 0.0),
                model_version=str(
                    payload.get("model_version") or payload.get("model") or "unknown"
                ),
                policy_version=policy_version,
                input_payload={
                    "wallet": normalized,
                    "chain": chain,
                    "tx_limit": tx_limit,
                    "window_days": window_days,
                    "force": force,
                },
                output_payload={
                    key: value
                    for key, value in payload.items()
                    if key != "evidence_id"
                },
                latency_ms=int((time.monotonic() - started) * 1000),
                wallet_id=wallet.id,
            )
            session.commit()
            payload["evidence_id"] = event["event_id"]
            payload.update(
                build_risk_result(
                    payload,
                    policy_version=policy_version,
                    address=wallet.address,
                    evidence_id=event["event_id"],
                )
            )
            return _jsonable(payload)

        # Non-persisting mode (legacy /analyze compatibility)
        payload = _assessment_payload(session, wallet, None)
        model_score = float(_num(result.get("total_score")))
        scores = _score_block(session, wallet, model_score)
        breakdown = result.get("breakdown") or {}
        detection_count = sum(
            1
            for key in ("money_laundering", "wash_trading", "scam")
            if (breakdown.get(key) or {}).get("detected")
        )
        payload.update(
            _jsonable(
                {
                    "status": "ok",
                    "risk_score": model_score,
                    "model_score": model_score,
                    "risk_level": result.get("risk_level") or _risk_level(model_score),
                    **scores,
                    "confidence": confidence,
                    "model": result.get("model"),
                    "model_health": model_health,
                    "model_version": model_version,
                    "detection_count": detection_count,
                    "transaction_count": len(transactions),
                    "feature_count": feature_count,
                    "assessed_at": _utcnow().isoformat(),
                    "stale": False,
                    "cached": False,
                    "wallet_created": wallet_created,
                    "details": {
                        "breakdown": breakdown,
                        "deep_scan": result.get("deep_scan"),
                        "contributions": {
                            "ml": _num(result.get("ml_contribution")),
                            "heuristic": _num(result.get("heuristic_contribution")),
                        },
                        "window": details.get("window"),
                        "raw_insight": result.get("ai_insight"),
                    },
                    "ai_insight": _english_insight(
                        model_score,
                        str(result.get("risk_level") or "LOW"),
                        breakdown,
                        result.get("deep_scan"),
                        detection_count,
                    ),
                    "decision_basis": _decision_basis(breakdown, model_health),
                }
            )
        )
        suggested, action = _align_actions(
            result.get("suggested_actions") or [],
            _recommended_action(scores["headline_level"], _is_blacklisted(session, normalized)),
        )
        payload["suggested_actions"] = suggested
        payload["recommended_action"] = action
        payload.update(
            build_risk_result(
                payload,
                policy_version=resolve_transfer_policy(session).version,
                address=wallet.address,
            )
        )
        return payload


# ---------------------------------------------------------------------------
# Multi-hop network graph
# ---------------------------------------------------------------------------


def _stub_node(address: str, hop: int) -> Dict[str, Any]:
    return {
        "id": address,
        "label": None,
        "entity_type": "Unknown",
        "risk_score": 0.0,
        "account_status": None,
        "is_blacklisted": False,
        "is_sink": address in BURN_ADDRESSES,
        "invalid_address": not bool(ADDRESS_RE.match(address)),
        "hop": hop,
    }


def _edge_accumulator(
    source: str,
    target: str,
    tx: Transaction,
    current: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    value_wei = float(tx.value or 0)
    if current is None:
        current = {
            "source": source,
            "target": target,
            "tx_count": 0,
            "total_value_wei": 0.0,
            "first_seen": None,
            "last_seen": None,
            "flagged_count": 0,
        }
    current["tx_count"] += 1
    current["total_value_wei"] += value_wei
    if tx.is_flagged:
        current["flagged_count"] += 1
    timestamp = tx.timestamp
    if timestamp is not None:
        if current["first_seen"] is None or timestamp < current["first_seen"]:
            current["first_seen"] = timestamp
        if current["last_seen"] is None or timestamp > current["last_seen"]:
            current["last_seen"] = timestamp
    return current


def _level_edges(
    session: Session,
    frontier: Set[str],
    *,
    direction: str,
    chain: str,
    min_value_wei: float,
) -> Dict[Tuple[str, str], Dict[str, Any]]:
    if not frontier:
        return {}

    conditions = []
    if direction in ("both", "out"):
        conditions.append(Transaction.from_address.in_(frontier))
    if direction in ("both", "in"):
        conditions.append(Transaction.to_address.in_(frontier))

    rows = (
        session.query(Transaction)
        .filter(Transaction.chain_id == chain, or_(*conditions))
        .order_by(Transaction.value.desc().nullslast())
        .limit(MAX_ROWS_PER_LEVEL)
        .all()
    )

    edges: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for tx in rows:
        source = (tx.from_address or "").lower()
        target = (tx.to_address or "").lower()
        if not source or not target or source == target:
            continue

        traversable = False
        if direction == "out":
            traversable = source in frontier
        elif direction == "in":
            traversable = target in frontier
        else:
            traversable = source in frontier or target in frontier
        if not traversable:
            continue
        if min_value_wei and float(tx.value or 0) < min_value_wei:
            continue

        key = (source, target)
        edges[key] = _edge_accumulator(source, target, tx, edges.get(key))
    return edges


def _enrich_nodes(
    session: Session, nodes: Dict[str, Dict[str, Any]]
) -> Tuple[Dict[str, Wallet], Set[str]]:
    addresses = list(nodes.keys())
    wallets = (
        session.query(Wallet).filter(Wallet.address.in_(addresses)).all()
        if addresses
        else []
    )
    wallet_map = {wallet.address: wallet for wallet in wallets}
    blacklisted = {
        row[0]
        for row in (
            session.query(Blacklist.address)
            .filter(
                Blacklist.address.in_(addresses),
                Blacklist.is_active.is_(True),
            )
            .all()
        )
    }
    return wallet_map, blacklisted


def _apply_node_metadata(
    nodes: Dict[str, Dict[str, Any]],
    wallet_map: Dict[str, Wallet],
    blacklisted: Set[str],
) -> None:
    for address, node in nodes.items():
        wallet = wallet_map.get(address)
        node["label"] = wallet.label if wallet else None
        node["entity_type"] = wallet.entity_type if wallet else "Unknown"
        node["risk_score"] = float(_num(wallet.risk_score)) if wallet else 0.0
        node["account_status"] = wallet.account_status if wallet else None
        node["is_blacklisted"] = address in blacklisted
        node["is_sink"] = address in BURN_ADDRESSES
        node["invalid_address"] = not bool(ADDRESS_RE.match(address))


def _compute_node_stats(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
) -> None:
    for node in nodes.values():
        node.update(
            {
                "in_tx_count": 0,
                "out_tx_count": 0,
                "in_value_eth": 0.0,
                "out_value_eth": 0.0,
                "degree": 0,
            }
        )
    neighbors: Dict[str, Set[str]] = {address: set() for address in nodes}

    for (source, target), edge in edges.items():
        if source in nodes:
            nodes[source]["out_tx_count"] += int(edge["tx_count"])
            nodes[source]["out_value_eth"] += _eth(edge["total_value_wei"])
        if target in nodes:
            nodes[target]["in_tx_count"] += int(edge["tx_count"])
            nodes[target]["in_value_eth"] += _eth(edge["total_value_wei"])
        neighbors.setdefault(source, set()).add(target)
        neighbors.setdefault(target, set()).add(source)

    for address, node in nodes.items():
        node["degree"] = len(neighbors.get(address, set()))
        node["in_value_eth"] = round(float(node["in_value_eth"]), 8)
        node["out_value_eth"] = round(float(node["out_value_eth"]), 8)
        node["tx_count"] = int(node["in_tx_count"]) + int(node["out_tx_count"])


def _find_clusters(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
) -> List[Dict[str, Any]]:
    parent = {address: address for address in nodes}

    def find(item: str) -> str:
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    def union(left: str, right: str) -> None:
        root_left, root_right = find(left), find(right)
        if root_left != root_right:
            parent[root_right] = root_left

    for source, target in edges:
        if source in parent and target in parent:
            union(source, target)

    grouped: Dict[str, List[str]] = {}
    for address in nodes:
        grouped.setdefault(find(address), []).append(address)

    clusters: List[Dict[str, Any]] = []
    for index, members in enumerate(sorted(grouped.values(), key=len, reverse=True)):
        clusters.append(
            {
                "id": index,
                "size": len(members),
                "members": members[:60],
                "max_risk": max(float(nodes[m]["risk_score"]) for m in members),
                "blacklisted_count": sum(
                    1 for m in members if nodes[m].get("is_blacklisted")
                ),
            }
        )
    return clusters


def _find_cycles(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
    *,
    limit: int = 20,
) -> List[Dict[str, Any]]:
    adjacency: Dict[str, Set[str]] = {address: set() for address in nodes}
    for source, target in edges:
        if source in adjacency and target in adjacency:
            adjacency[source].add(target)

    found: Dict[Tuple[str, ...], Dict[str, Any]] = {}

    def canonical(cycle: List[str]) -> Tuple[str, ...]:
        # Rotate so the smallest address is first; direction is preserved.
        if not cycle:
            return tuple()
        pivot = min(range(len(cycle)), key=lambda index: cycle[index])
        rotated = cycle[pivot:] + cycle[:pivot]
        return tuple(rotated)

    def record(path: List[str]) -> None:
        key = canonical(path)
        if key in found:
            return
        total = 0.0
        for index, source in enumerate(path):
            target = path[(index + 1) % len(path)]
            edge = edges.get((source, target))
            if edge:
                total += _eth(edge["total_value_wei"])
        found[key] = {
            "path": list(key),
            "hop_count": len(key),
            "total_value_eth": round(total, 8),
        }

    # Enumerate simple directed cycles up to 6 hops. Starting only at the
    # smallest address in the cycle avoids rotations; canonical() also dedupes.
    max_hops = 6

    def walk(start: str, current: str, path: List[str], visited: Set[str]) -> None:
        if len(found) >= limit or len(path) > max_hops:
            return
        for target in adjacency.get(current, set()):
            if target == start:
                if len(path) >= 2:
                    record(path)
            elif target not in visited and target > start:
                visited.add(target)
                path.append(target)
                walk(start, target, path, visited)
                path.pop()
                visited.remove(target)
            if len(found) >= limit:
                return

    for start in sorted(adjacency):
        if len(found) >= limit:
            break
        walk(start, start, [start], {start})

    return list(found.values())[:limit]


def _find_hubs(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
    *,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    inbound: Dict[str, Set[str]] = {address: set() for address in nodes}
    outbound: Dict[str, Set[str]] = {address: set() for address in nodes}
    values: Dict[str, float] = {address: 0.0 for address in nodes}
    for (source, target), edge in edges.items():
        if target in inbound:
            inbound[target].add(source)
        if source in outbound:
            outbound[source].add(target)
        if source in values:
            values[source] += _eth(edge["total_value_wei"])
        if target in values:
            values[target] += _eth(edge["total_value_wei"])

    hubs = []
    for address in nodes:
        in_degree = len(inbound[address])
        out_degree = len(outbound[address])
        if max(in_degree, out_degree) >= 3:
            hubs.append(
                {
                    "address": address,
                    "inbound_from": in_degree,
                    "outbound_to": out_degree,
                    "total_value_eth": round(values[address], 8),
                }
            )
    hubs.sort(key=lambda item: (item["inbound_from"], item["outbound_to"]), reverse=True)
    return hubs[:limit]


def _find_bridges(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
    root: str,
    *,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    if len(nodes) > 120:
        return []

    adjacency: Dict[str, Set[str]] = {address: set() for address in nodes}
    for source, target in edges:
        if source in adjacency and target in adjacency:
            adjacency[source].add(target)
            adjacency[target].add(source)

    def reachable(blocked: Optional[str]) -> Set[str]:
        if root == blocked:
            return set()
        seen = {root}
        stack = [root]
        while stack:
            current = stack.pop()
            for neighbor in adjacency.get(current, set()):
                if neighbor == blocked or neighbor in seen:
                    continue
                seen.add(neighbor)
                stack.append(neighbor)
        return seen

    baseline = reachable(None)
    bridges = []
    for address in nodes:
        if address == root or len(adjacency.get(address, set())) < 2:
            continue
        lost = len(baseline) - len(reachable(address))
        if lost >= 2:
            bridges.append({"address": address, "disconnects": lost})
    bridges.sort(key=lambda item: item["disconnects"], reverse=True)
    return bridges[:limit]


def _find_pass_through(
    nodes: Dict[str, Dict[str, Any]],
    *,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    rows = []
    for address, node in nodes.items():
        incoming = float(node.get("in_value_eth") or 0)
        outgoing = float(node.get("out_value_eth") or 0)
        if incoming <= 0 or outgoing <= 0:
            continue
        ratio = min(incoming, outgoing) / max(incoming, outgoing)
        if ratio >= 0.9 and (incoming + outgoing) >= 1.0:
            rows.append(
                {
                    "address": address,
                    "in_eth": round(incoming, 8),
                    "out_eth": round(outgoing, 8),
                    "ratio": round(ratio, 4),
                }
            )
    rows.sort(key=lambda item: item["in_eth"] + item["out_eth"], reverse=True)
    return rows[:limit]


def _analyse_network(
    nodes: Dict[str, Dict[str, Any]],
    edges: Dict[Tuple[str, str], Dict[str, Any]],
    root: str,
) -> Dict[str, Any]:
    return {
        "clusters": _find_clusters(nodes, edges),
        "cycles": _find_cycles(nodes, edges),
        "hubs": _find_hubs(nodes, edges),
        "bridges": _find_bridges(nodes, edges, root),
        "pass_through": _find_pass_through(nodes),
    }


def build_network(
    session: Session,
    address: str,
    *,
    depth: int = 2,
    limit_nodes: int = 60,
    min_value_eth: float = 0.0,
    direction: str = "both",
    chain: str = "ethereum",
) -> Dict[str, Any]:
    root = _validate_address(address)
    depth = max(1, min(int(depth), MAX_DEPTH))
    limit_nodes = max(5, min(int(limit_nodes), MAX_NODES))
    if direction not in ("both", "in", "out"):
        raise HTTPException(status_code=400, detail="direction must be both|in|out")

    min_value_wei = max(0.0, float(min_value_eth)) * 1_000_000_000_000_000_000

    nodes: Dict[str, Dict[str, Any]] = {root: _stub_node(root, 0)}
    nodes[root]["is_root"] = True
    edges: Dict[Tuple[str, str], Dict[str, Any]] = {}
    frontier: Set[str] = {root}
    hidden: Set[str] = set()
    truncated = False

    for hop in range(1, depth + 1):
        if not frontier:
            break
        level = _level_edges(
            session,
            frontier,
            direction=direction,
            chain=chain,
            min_value_wei=min_value_wei,
        )
        if not level:
            break

        next_frontier: Set[str] = set()
        for (source, target), edge in sorted(
            level.items(),
            key=lambda item: item[1]["total_value_wei"],
            reverse=True,
        ):
            endpoints = (source, target)
            new_endpoints = [item for item in endpoints if item not in nodes]
            if len(nodes) + len(new_endpoints) > limit_nodes:
                truncated = True
                hidden.update(new_endpoints)
                continue

            for item in new_endpoints:
                nodes[item] = _stub_node(item, hop)
                next_frontier.add(item)

            # Merge if the same directed edge was already observed at a prior level.
            existing = edges.get((source, target))
            if existing:
                existing["tx_count"] += edge["tx_count"]
                existing["total_value_wei"] += edge["total_value_wei"]
                existing["flagged_count"] += edge["flagged_count"]
                for bound in ("first_seen", "last_seen"):
                    current, candidate = existing.get(bound), edge.get(bound)
                    if candidate and (current is None or (bound == "first_seen" and candidate < current) or (bound == "last_seen" and candidate > current)):
                        existing[bound] = candidate
            else:
                edges[(source, target)] = dict(edge)

        frontier = next_frontier

    wallet_map, blacklisted = _enrich_nodes(session, nodes)
    _apply_node_metadata(nodes, wallet_map, blacklisted)
    _compute_node_stats(nodes, edges)

    edge_rows = []
    for (source, target), edge in edges.items():
        if source not in nodes or target not in nodes:
            continue
        edge_rows.append(
            {
                "source": source,
                "target": target,
                "tx_count": int(edge["tx_count"]),
                "total_value_eth": _eth(edge["total_value_wei"]),
                "first_seen": edge["first_seen"].isoformat() if edge["first_seen"] else None,
                "last_seen": edge["last_seen"].isoformat() if edge["last_seen"] else None,
                "flagged_count": int(edge["flagged_count"]),
                "risk_score": max(
                    float(nodes[source]["risk_score"]),
                    float(nodes[target]["risk_score"]),
                ),
            }
        )
    edge_rows.sort(key=lambda item: item["total_value_eth"], reverse=True)

    node_rows = sorted(
        nodes.values(),
        key=lambda item: (
            0 if item.get("is_root") else 1,
            int(item.get("hop") or 0),
            -float(item.get("risk_score") or 0),
            -float(item.get("out_value_eth") or 0) - float(item.get("in_value_eth") or 0),
        ),
    )

    total_value = sum(edge["total_value_eth"] for edge in edge_rows)
    risky_nodes = sum(
        1
        for node in node_rows
        if float(node.get("risk_score") or 0) >= 60 or node.get("is_blacklisted")
    )

    return _jsonable(
        {
            "root": root,
            "chain": chain,
            "depth": depth,
            "direction": direction,
            "truncated": truncated,
            "hidden_nodes": len(hidden),
            "nodes": node_rows,
            "edges": edge_rows,
            "stats": {
                "nodes": len(node_rows),
                "edges": len(edge_rows),
                "total_edge_value_eth": round(total_value, 8),
                "risky_nodes": risky_nodes,
                "blacklisted_nodes": sum(1 for node in node_rows if node.get("is_blacklisted")),
                "max_hop": max((int(node.get("hop") or 0) for node in node_rows), default=0),
                "sink_nodes": sum(1 for node in node_rows if node.get("is_sink")),
            },
            "analysis": _analyse_network(nodes, edges, root),
        }
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


class ScanRequest(BaseModel):
    tx_limit: int = Field(default=500, ge=1, le=1000)
    window_days: int = Field(default=365, ge=1, le=3650)
    chain: str = Field(default="ethereum")
    force: bool = Field(default=False)


class ScanBatchRequest(ScanRequest):
    wallets: List[str] = Field(min_length=1, max_length=50)


@router.post("/scan/batch")
def post_scan_batch(
    payload: ScanBatchRequest,
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    results: List[Dict[str, Any]] = []
    errors: List[Dict[str, str]] = []
    for address in payload.wallets:
        try:
            results.append(
                scan_wallet(
                    session,
                    address,
                    persist=True,
                    force=payload.force,
                    tx_limit=payload.tx_limit,
                    window_days=payload.window_days,
                    chain=payload.chain,
                )
            )
        except HTTPException as error:
            errors.append({"wallet": address, "error": str(error.detail)})
    return api_success(
        data={"count": len(results), "results": results, "errors": errors},
        message="Wallet batch scan completed",
    )


@router.post("/scan/{wallet_address}")
def post_scan_alias(
    wallet_address: str,
    payload: Optional[ScanRequest] = None,
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    body = payload or ScanRequest()
    result = scan_wallet(
        session,
        wallet_address,
        persist=True,
        force=body.force,
        tx_limit=body.tx_limit,
        window_days=body.window_days,
        chain=body.chain,
    )
    return api_success(data=result, message="Wallet scan completed")


@router.get("/wallets/{wallet_address}/risk")
def get_wallet_risk(
    wallet_address: str,
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    return api_success(
        data=get_risk_payload(session, wallet_address),
        message="Wallet risk assessment fetched",
    )


@router.post("/wallets/{wallet_address}/scan")
def post_wallet_scan(
    wallet_address: str,
    payload: Optional[ScanRequest] = None,
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    body = payload or ScanRequest()
    result = scan_wallet(
        session,
        wallet_address,
        persist=True,
        force=body.force,
        tx_limit=body.tx_limit,
        window_days=body.window_days,
        chain=body.chain,
    )
    return api_success(data=result, message="Wallet scan completed")


@router.get("/wallets/{wallet_address}/risk/history")
def get_wallet_risk_history(
    wallet_address: str,
    limit: int = Query(default=20, ge=1, le=HISTORY_MAX_LIMIT),
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    normalized = _validate_address(wallet_address)
    wallet = session.query(Wallet).filter(Wallet.address == normalized).first()
    if wallet is None:
        raise HTTPException(status_code=404, detail="Wallet not found")

    rows = (
        session.query(RiskAssessment)
        .filter(RiskAssessment.wallet_id == wallet.id)
        .order_by(RiskAssessment.assessed_at.desc())
        .limit(limit)
        .all()
    )
    history = [
        {
            "score": float(_num(row.score)),
            "risk_level": row.risk_level,
            "model": row.model_version,
            "confidence": float(_num(row.confidence_score)),
            "assessed_at": row.assessed_at.isoformat() if row.assessed_at else None,
        }
        for row in reversed(rows)
    ]
    return api_success(
        data={"address": normalized, "history": history},
        message="Wallet risk history fetched",
    )


def _global_clusters(
    session: Session,
    *,
    limit: int = 20,
    tx_limit: int = 2000,
) -> List[Dict[str, Any]]:
    """Graph-first connected components over the most recent transactions."""
    rows = (
        session.query(Transaction)
        .order_by(Transaction.timestamp.desc())
        .limit(tx_limit)
        .all()
    )
    parent: Dict[str, str] = {}
    edge_value: Dict[Tuple[str, str], float] = {}

    def find(item: str) -> str:
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    def union(left: str, right: str) -> None:
        root_left, root_right = find(left), find(right)
        if root_left != root_right:
            parent[root_right] = root_left

    for row in rows:
        source = (row.from_address or "").lower()
        target = (row.to_address or "").lower()
        if not ADDRESS_RE.match(source) or not ADDRESS_RE.match(target):
            continue
        parent.setdefault(source, source)
        parent.setdefault(target, target)
        union(source, target)
        key = (source, target)
        edge_value[key] = edge_value.get(key, 0.0) + float(_num(row.value)) / 1e18

    grouped: Dict[str, List[str]] = {}
    for address in parent:
        grouped.setdefault(find(address), []).append(address)

    addresses = list(parent)
    wallets = (
        {
            wallet.address: wallet
            for wallet in session.query(Wallet)
            .filter(Wallet.address.in_(addresses))
            .all()
        }
        if addresses
        else {}
    )

    clusters: List[Dict[str, Any]] = []
    for members in grouped.values():
        if len(members) < 2:
            continue
        member_set = set(members)
        total_value = sum(
            value
            for (source, target), value in edge_value.items()
            if source in member_set and target in member_set
        )
        max_risk = max(
            (float(_num(wallets[address].risk_score)) for address in members if address in wallets),
            default=0.0,
        )
        blacklisted = sum(
            1
            for address in members
            if address in wallets and bool(wallets[address].is_blacklisted)
        )
        cluster_id = hashlib.sha256(
            "|".join(sorted(members)).encode("utf-8")
        ).hexdigest()[:16]
        clusters.append(
            {
                "id": cluster_id,
                "size": len(members),
                "members": sorted(members)[:60],
                "max_risk": round(max_risk, 2),
                "blacklisted_count": blacklisted,
                "total_value_eth": round(total_value, 8),
            }
        )

    clusters.sort(key=lambda item: (item["size"], item["max_risk"]), reverse=True)
    return clusters[:limit]


@router.get("/clusters")
def get_clusters(
    limit: int = Query(default=20, ge=1, le=100),
    tx_limit: int = Query(default=2000, ge=100, le=10000),
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    clusters = _global_clusters(session, limit=limit, tx_limit=tx_limit)
    return api_success(
        data={"count": len(clusters), "clusters": clusters},
        message="Wallet clusters fetched",
    )


@router.get("/wallets/{wallet_address}/network")
def get_wallet_network(
    wallet_address: str,
    depth: int = Query(default=2, ge=1, le=MAX_DEPTH),
    limit_nodes: int = Query(default=60, ge=5, le=MAX_NODES),
    min_value_eth: float = Query(default=0.0, ge=0.0),
    direction: str = Query(default="both"),
    chain: str = Query(default="ethereum"),
    session: Session = Depends(get_db),
    _: Any = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    data = build_network(
        session,
        wallet_address,
        depth=depth,
        limit_nodes=limit_nodes,
        min_value_eth=min_value_eth,
        direction=direction,
        chain=chain,
    )
    return api_success(data=data, message="Wallet network graph fetched")