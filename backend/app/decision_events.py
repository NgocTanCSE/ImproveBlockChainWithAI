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

"""Idempotent decision events stored in the append-only audit chain.

A decision event is an `audit_logs` row with `action_type="DECISION_EVENT"`.
The audit row already provides `prev_hash`, `hash` and an HMAC `signature`;
the event-specific fields live in `details` so the existing append-only
trigger and chain verifier remain the single integrity mechanism.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Mapping, Optional

from sqlalchemy.orm import Session

from app.audit import append_audit, build_payload, compute_hash
from app.models.models import AuditLog, User

DECISION_EVENT_ACTION = "DECISION_EVENT"
DECISION_SCHEMA = "decision-event/v1"


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _sha256(value: Any) -> str:
    return hashlib.sha256(_canonical(value).encode("utf-8")).hexdigest()


def _find_event(session: Session, event_id: str) -> Optional[AuditLog]:
    query = session.query(AuditLog).filter(
        AuditLog.action_type == DECISION_EVENT_ACTION
    )
    try:
        if session.get_bind().dialect.name == "postgresql":
            return (
                query.filter(AuditLog.details["event_id"].as_string() == event_id)
                .order_by(AuditLog.seq.asc())
                .first()
            )
    except Exception:
        pass
    return next(
        (
            row
            for row in query.order_by(AuditLog.seq.asc()).all()
            if (row.details or {}).get("event_id") == event_id
        ),
        None,
    )


def decision_event_payload(row: AuditLog) -> Dict[str, Any]:
    details = row.details or {}
    return {
        "event_id": details.get("event_id") or str(row.id),
        "trace_id": details.get("trace_id"),
        "wallet": details.get("wallet"),
        "scenario_id": details.get("scenario_id"),
        "model_version": details.get("model_version"),
        "policy_version": details.get("policy_version"),
        "input_hash": details.get("input_hash"),
        "output_hash": details.get("output_hash"),
        "decision": details.get("decision"),
        "risk": details.get("risk"),
        "latency_ms": details.get("latency_ms"),
        "created_at": details.get("created_at")
        or (row.timestamp.isoformat() if row.timestamp else None),
        # Chain evidence, kept top-level so a caller never has to guess.
        "audit_id": str(row.id),
        "seq": int(row.seq or 0),
        "prev_hash": row.prev_hash,
        "hash": row.hash,
        "signature": row.signature,
    }


def latest_event_for_wallet(
    session: Session, wallet: str
) -> Optional[Dict[str, Any]]:
    row = (
        session.query(AuditLog)
        .filter(
            AuditLog.action_type == DECISION_EVENT_ACTION,
            AuditLog.details["wallet"].as_string() == wallet,
        )
        .order_by(AuditLog.seq.desc())
        .first()
    )
    return decision_event_payload(row) if row else None


def append_decision_event(
    session: Session,
    *,
    wallet: str,
    decision: str,
    risk: float,
    model_version: str,
    policy_version: str,
    input_payload: Mapping[str, Any],
    output_payload: Mapping[str, Any],
    latency_ms: int = 0,
    scenario_id: Optional[str] = None,
    trace_id: Optional[str] = None,
    event_id: Optional[str] = None,
    wallet_id: Optional[uuid.UUID] = None,
    actor: Optional[User] = None,
) -> Dict[str, Any]:
    """Append once per `event_id`; repeated inserts return the first row."""
    resolved_event_id = str(event_id or uuid.uuid4())
    existing = _find_event(session, resolved_event_id)
    if existing is not None:
        return decision_event_payload(existing)

    created_at = datetime.now(timezone.utc).isoformat()
    details = {
        "schema_version": DECISION_SCHEMA,
        "event_id": resolved_event_id,
        "trace_id": str(trace_id or uuid.uuid4()),
        "wallet": wallet.lower(),
        "scenario_id": scenario_id,
        "model_version": model_version,
        "policy_version": policy_version,
        "input_hash": _sha256(input_payload),
        "output_hash": _sha256(output_payload),
        "decision": decision,
        "risk": round(float(risk), 2),
        "latency_ms": int(latency_ms),
        "created_at": created_at,
    }
    row = append_audit(
        session,
        action_type=DECISION_EVENT_ACTION,
        entity_type="wallet",
        entity_id=wallet_id,
        actor=actor,
        details=details,
    )
    return decision_event_payload(row)


def _row_is_valid(row: AuditLog) -> bool:
    payload = build_payload(
        action_type=row.action_type,
        entity_type=row.entity_type,
        entity_id=str(row.entity_id) if row.entity_id else None,
        user_identifier=row.user_identifier,
        actor_id=str(row.actor_id) if row.actor_id else None,
        actor_role=row.actor_role,
        ip_address=str(row.ip_address) if row.ip_address else None,
        details=row.details or {},
    )
    expected = compute_hash(row.prev_hash, int(row.seq or 0), payload)
    return bool(row.hash) and row.hash == expected


def list_decision_events(session: Session, *, limit: int = 50) -> list[Dict[str, Any]]:
    rows = (
        session.query(AuditLog)
        .filter(AuditLog.action_type == DECISION_EVENT_ACTION)
        .order_by(AuditLog.seq.desc())
        .limit(max(1, min(limit, 200)))
        .all()
    )
    items = []
    for row in rows:
        event = decision_event_payload(row)
        event["valid"] = _row_is_valid(row)
        items.append(event)
    return items


def verify_decision_event(session: Session, event_id: str) -> Optional[Dict[str, Any]]:
    row = _find_event(session, event_id)
    if row is None:
        return None
    event = decision_event_payload(row)
    event["valid"] = _row_is_valid(row)
    return event
