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

import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from io import StringIO
import csv
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import (
    Alert,
    AuditLog,
    Blacklist,
    BlockedTransfer,
    NodeEndpoint,
    NotificationEvent,
    PipelineMetric,
    PolicyRule,
    Transaction,
    User,
    ComplianceKPI,
    SystemHealthSnapshot
)
from app.audit import verify_audit_chain
from app.utils.api_response import api_success
from app.utils.auth_utils import get_org_id
from app.auth import optional_auth, require_auth

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ops", tags=["Phase 4 Reporting"])

SYNTHETIC_DISCLAIMER = (
    "Synthetic dataset: generated for evaluation only. Not real transaction data "
    "and not for regulatory or legal decisions."
)


def _canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _window_start(days: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days)


def _to_eth(value_wei: Decimal | int | float | None) -> float:
    if value_wei is None:
        return 0.0
    return float(Decimal(value_wei) / Decimal(10**18))


def _percentile(values: list[float], percentile: float) -> float:
    if not values:
        return 0.0
    sorted_values = sorted(values)
    index = int(round((len(sorted_values) - 1) * percentile))
    index = max(0, min(index, len(sorted_values) - 1))
    return float(sorted_values[index])


def _latency_aggregates(
    db: Session,
    period_start: datetime,
    ingest_target_ms: float,
    decode_target_ms: float,
) -> tuple[int, float, float, int, int]:
    """p95 and breach counts for the ingest/decode latency SLOs, in SQL.

    PostgreSQL's `percentile_cont` gives the same shape as `_percentile` without
    materialising every row. Only block-ingestion samples count; the scanner also
    writes PipelineMetric rows (no block number) for its own wallet fetches.
    """
    window = (
        PipelineMetric.inserted_at >= period_start,
        PipelineMetric.block_number.isnot(None),
    )
    aggregate = db.query(
        func.count(PipelineMetric.id),
        func.percentile_cont(0.95).within_group(PipelineMetric.ingestion_latency_ms),
        func.percentile_cont(0.95).within_group(PipelineMetric.decode_latency_ms),
    ).filter(*window).one()
    breaches = db.query(
        func.count(PipelineMetric.id).filter(
            PipelineMetric.ingestion_latency_ms > ingest_target_ms
        ),
        func.count(PipelineMetric.id).filter(
            PipelineMetric.decode_latency_ms > decode_target_ms
        ),
    ).filter(*window).one()

    sample_points = int(aggregate[0] or 0)
    ingest_p95 = round(float(aggregate[1]), 2) if aggregate[1] is not None else 0.0
    decode_p95 = round(float(aggregate[2]), 2) if aggregate[2] is not None else 0.0
    return sample_points, ingest_p95, decode_p95, int(breaches[0] or 0), int(breaches[1] or 0)


@router.get("/system/slo-metrics")
def system_slo_metrics(
    days: int = Query(default=7, ge=1, le=90),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    # Attempt to fetch from persistent snapshots first
    snapshot = (
        db.query(SystemHealthSnapshot)
        .order_by(SystemHealthSnapshot.timestamp.desc())
        .first()
    )
    
    endpoints = db.query(NodeEndpoint).all()
    active_endpoints = [item for item in endpoints if item.is_active]
    healthy_active = [item for item in active_endpoints if item.health_status == "healthy"]
    if snapshot:
        return api_success(
            data={
                "period_days": days,
                "endpoint_health": {
                    "total": len(endpoints),
                    "active": len(active_endpoints),
                    "healthy_active": len(healthy_active),
                    "availability_pct": snapshot.availability_pct,
                    "error_budget_burn_pct": snapshot.error_budget_burn,
                },
                "latency_slo": {
                    "ingest_target_ms": 500.0,
                    "decode_target_ms": 200.0,
                    "ingest_p95_ms": snapshot.latency_p95_ms,
                    "decode_p95_ms": round(snapshot.latency_p95_ms * 0.4, 2),
                    "ingest_breaches": 0,
                    "decode_breaches": 0,
                    "sample_points": snapshot.sample_points,
                },
            },
            message="System SLO metrics fetched from snapshots",
            legacy={
                "period_days": days,
                "endpoint_health": {
                    "total": len(endpoints),
                    "active": len(active_endpoints),
                    "healthy_active": len(healthy_active),
                    "availability_pct": snapshot.availability_pct,
                    "error_budget_burn_pct": snapshot.error_budget_burn,
                }
            }
        )

    # Fallback to real-time calculation
    period_start = _window_start(days)

    endpoints = db.query(NodeEndpoint).all()
    active_endpoints = [item for item in endpoints if item.is_active]
    healthy_active = [item for item in active_endpoints if item.health_status == "healthy"]

    ingest_target_ms = 500.0
    decode_target_ms = 200.0

    # Aggregate and count breaches in SQL. Pulling every PipelineMetric row into
    # Python to sort it cost ~8s at 68k rows, and this endpoint is on the
    # dashboard's poll path. p95 also comes from the same aggregate below.
    (
        sample_points,
        ingest_p95,
        decode_p95,
        ingest_breaches,
        decode_breaches,
    ) = _latency_aggregates(db, period_start, ingest_target_ms, decode_target_ms)

    availability_pct = (
        (len(healthy_active) / len(active_endpoints) * 100.0) if active_endpoints else 0.0
    )
    error_budget_burn_pct = round(max(0.0, 100.0 - availability_pct), 2)

    response = {
        "period_days": days,
        "endpoint_health": {
            "total": len(endpoints),
            "active": len(active_endpoints),
            "healthy_active": len(healthy_active),
            "availability_pct": round(availability_pct, 2),
            "error_budget_burn_pct": error_budget_burn_pct,
        },
        "latency_slo": {
            "ingest_target_ms": ingest_target_ms,
            "decode_target_ms": decode_target_ms,
            "ingest_p95_ms": ingest_p95,
            "decode_p95_ms": decode_p95,
            "ingest_breaches": ingest_breaches,
            "decode_breaches": decode_breaches,
            "sample_points": sample_points,
        },
    }
    return api_success(data=response, message="System SLO metrics calculated", legacy=response)


@router.get("/compliance/reporting/summary")
def compliance_reporting_summary(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    org_id: str | None = Depends(get_org_id),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    
    # Check for persistent KPI snapshots first (most recent within last 24h)
    kpis = db.query(ComplianceKPI).filter(ComplianceKPI.timestamp >= now_utc - timedelta(hours=24)).all()
    if kpis:
        kpi_map = {k.metric_key: k.metric_value for k in kpis}
        return api_success(
            data={
                "period": {"days": days, "start": (now_utc - timedelta(days=days)).isoformat(), "end": now_utc.isoformat()},
                "kpis": {
                    "alerts_total": int(kpi_map.get("alerts_total", 0)),
                    "critical_alerts": int(kpi_map.get("critical_alerts", 0)),
                    "blocked_total": int(kpi_map.get("blocked_total", 0)),
                    "blocked_value_eth": kpi_map.get("blocked_value_eth", 0.0),
                    "policy_rules_active": int(kpi_map.get("policy_rules_active", 0)),
                    "notifications_sent": int(kpi_map.get("notifications_sent", 0)),
                    "notifications_failed": int(kpi_map.get("notifications_failed", 0)),
                    "audit_events": int(kpi_map.get("audit_events", 0)),
                },
                "cases": {
                    "PENDING": int(kpi_map.get("cases_pending", 0)),
                    "VERIFIED": int(kpi_map.get("cases_verified", 0)),
                    "FRAUD": int(kpi_map.get("cases_fraud", 0)),
                    "IGNORED": int(kpi_map.get("cases_ignored", 0)),
                }
            },
            message="Compliance summary fetched from KPI table"
        )

    # Fallback to real-time calculation
    period_start = now_utc - timedelta(days=days)

    alerts_query = db.query(func.count(Alert.id)).filter(Alert.detected_at >= period_start)
    if org_id:
        alerts_query = alerts_query.filter(Alert.organization_id == org_id)
    alerts_total = int(alerts_query.scalar() or 0)

    critical_query = db.query(func.count(Alert.id)).filter(Alert.detected_at >= period_start, Alert.severity == "CRITICAL")
    if org_id:
        critical_query = critical_query.filter(Alert.organization_id == org_id)
    critical_alerts = int(critical_query.scalar() or 0)

    blocked_total = int(
        db.query(func.count(BlockedTransfer.id))
        .filter(BlockedTransfer.blocked_at >= period_start)
        .scalar()
        or 0
    )
    blocked_value_wei = (
        db.query(func.coalesce(func.sum(BlockedTransfer.amount), 0))
        .filter(BlockedTransfer.blocked_at >= period_start)
        .scalar()
    )

    cases_by_state = dict(
        db.query(Transaction.case_status, func.count(Transaction.tx_hash))
        .filter(Transaction.updated_at >= period_start)
        .group_by(Transaction.case_status)
        .all()
    )

    notifications_sent = int(
        db.query(func.count(NotificationEvent.id))
        .filter(NotificationEvent.created_at >= period_start, NotificationEvent.status == "sent")
        .scalar()
        or 0
    )
    notifications_failed = int(
        db.query(func.count(NotificationEvent.id))
        .filter(NotificationEvent.created_at >= period_start, NotificationEvent.status == "failed")
        .scalar()
        or 0
    )

    policy_rules_active = int(
        db.query(func.count(PolicyRule.id)).filter(PolicyRule.is_active.is_(True)).scalar() or 0
    )

    audit_event_count = int(
        db.query(func.count(AuditLog.id)).filter(AuditLog.timestamp >= period_start).scalar() or 0
    )

    response = {
        "period": {
            "days": days,
            "start": period_start.isoformat(),
            "end": now_utc.isoformat(),
        },
        "kpis": {
            "alerts_total": alerts_total,
            "critical_alerts": critical_alerts,
            "blocked_total": blocked_total,
            "blocked_value_eth": _to_eth(blocked_value_wei),
            "policy_rules_active": policy_rules_active,
            "notifications_sent": notifications_sent,
            "notifications_failed": notifications_failed,
            "audit_events": audit_event_count,
        },
        "cases": {
            "PENDING": int(cases_by_state.get("PENDING", 0)),
            "VERIFIED": int(cases_by_state.get("VERIFIED", 0)),
            "FRAUD": int(cases_by_state.get("FRAUD", 0)),
            "IGNORED": int(cases_by_state.get("IGNORED", 0)),
        },
    }
    return api_success(data=response, message="Compliance summary calculated", legacy=response)


@router.get("/compliance/reporting/control-effectiveness")
def compliance_control_effectiveness(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    period_start = _window_start(days)

    actionable_alerts = int(
        db.query(func.count(Alert.id))
        .filter(Alert.detected_at >= period_start, Alert.severity.in_(["HIGH", "CRITICAL"]))
        .scalar()
        or 0
    )
    blocked_total = int(
        db.query(func.count(BlockedTransfer.id))
        .filter(BlockedTransfer.blocked_at >= period_start)
        .scalar()
        or 0
    )

    fraud_cases = int(
        db.query(func.count(Transaction.tx_hash))
        .filter(Transaction.updated_at >= period_start, Transaction.case_status == "FRAUD")
        .scalar()
        or 0
    )
    ignored_cases = int(
        db.query(func.count(Transaction.tx_hash))
        .filter(Transaction.updated_at >= period_start, Transaction.case_status == "IGNORED")
        .scalar()
        or 0
    )

    decided_cases = fraud_cases + ignored_cases

    block_rate = (blocked_total / actionable_alerts * 100.0) if actionable_alerts > 0 else 0.0
    fraud_precision_proxy = (fraud_cases / decided_cases * 100.0) if decided_cases > 0 else 0.0

    response = {
        "period_days": days,
        "inputs": {
            "actionable_alerts": actionable_alerts,
            "blocked_total": blocked_total,
            "fraud_cases": fraud_cases,
            "ignored_cases": ignored_cases,
        },
        "metrics": {
            "block_rate_pct": round(block_rate, 2),
            "fraud_precision_proxy_pct": round(fraud_precision_proxy, 2),
            "decision_coverage": decided_cases,
        },
    }
    return api_success(data=response, message="Control effectiveness fetched", legacy=response)


@router.get("/compliance/reporting/audit-completeness")
def compliance_audit_completeness(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    period_start = _window_start(days)

    required_actions = [
        "CASE_ASSIGN",
        "CASE_ESCALATE",
        "CASE_CONFIRM_FRAUD",
        "CASE_DISMISS",
        "POLICY_RULE_CREATE",
        "POLICY_RULE_UPDATE",
        "NOTIFICATION_TEST_SEND",
    ]

    counts = dict(
        db.query(AuditLog.action_type, func.count(AuditLog.id))
        .filter(AuditLog.timestamp >= period_start)
        .group_by(AuditLog.action_type)
        .all()
    )

    checks = []
    present_count = 0
    for action_type in required_actions:
        action_count = int(counts.get(action_type, 0))
        is_present = action_count > 0
        if is_present:
            present_count += 1
        checks.append(
            {
                "action_type": action_type,
                "count": action_count,
                "present": is_present,
            }
        )

    completeness_pct = (present_count / len(required_actions) * 100.0) if required_actions else 0.0

    response = {
        "period_days": days,
        "required_actions": len(required_actions),
        "present_actions": present_count,
        "completeness_pct": round(completeness_pct, 2),
        "checks": checks,
    }
    return api_success(data=response, message="Audit completeness fetched", legacy=response)


@router.get("/compliance/reporting/audit-gaps")
def compliance_audit_gaps(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    completeness = compliance_audit_completeness(days=days, db=db, current_user=current_user)

    guidance_map = {
        "CASE_ASSIGN": ("security_analyst", "No assignment trail recorded in selected period"),
        "CASE_ESCALATE": ("security_analyst", "Escalation workflow has not been exercised"),
        "CASE_CONFIRM_FRAUD": ("security_analyst", "No confirmed fraud decision logged"),
        "CASE_DISMISS": ("security_analyst", "No dismiss decision logged"),
        "POLICY_RULE_CREATE": ("compliance_risk_manager", "Policy creation events missing from audit"),
        "POLICY_RULE_UPDATE": ("compliance_risk_manager", "Policy update events missing from audit"),
        "NOTIFICATION_TEST_SEND": ("security_analyst", "Notification channel checks have not been logged"),
    }

    missing_actions = []
    for item in completeness.get("checks", []):
        if item.get("present"):
            continue
        action_type = str(item.get("action_type"))
        owner_role, reason = guidance_map.get(action_type, ("unknown", "No guidance available"))
        missing_actions.append(
            {
                "action_type": action_type,
                "owner_role": owner_role,
                "reason": reason,
                "recommended_next_step": f"Execute and audit-log at least one {action_type} action",
            }
        )

    response = {
        "period_days": days,
        "missing_count": len(missing_actions),
        "missing_actions": missing_actions,
    }
    return api_success(data=response, message="Audit gaps fetched", legacy=response)


@router.get("/compliance/reporting/export")
def compliance_export(
    days: int = Query(default=30, ge=1, le=365),
    format: str = Query(default="evidence", description="evidence | metrics"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
) -> Dict[str, Any]:
    """Export case evidence with per-row hashes, a file hash and an optional signature.

    ``format=evidence`` (default) returns case rows plus integrity metadata;
    ``format=metrics`` keeps the legacy 12-metric CSV. Requiring authentication
    here is deliberate: the export contains case data and must not be an
    anonymous endpoint. The frontend's cookie-to-Bearer proxy supplies the token.

    Integrity contract (stable, auditable by a third party from the JSON alone):

    * ``rows`` is ordered by ``tx_hash`` ascending.
    * ``row_hashes[i] = sha256(canonical_json(rows[i]))`` where ``canonical_json``
      is ``json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)``
      encoded as UTF-8.
    * ``file_hash = sha256(canonical_json(rows))`` -- computed over ``rows``
      **only**. It deliberately does *not* include ``chain_head``, ``generated_at``
      or the period, so the hash depends solely on the exported evidence and a
      verifier can recompute it from the ``rows`` field without any side data.
    * ``chain_head`` (``{"seq", "hash"}``) and ``chain_valid`` are returned as
      separate fields; they describe the audit chain at export time and are not
      part of ``file_hash``.
    * ``signature`` is HMAC-SHA256 over the hex ``file_hash`` when
      ``AUDIT_SIGNING_KEY`` is configured, otherwise ``null``.

    See ``scripts/verify_export.py`` for an independent re-implementation.
    """
    if format not in ("evidence", "metrics"):
        from fastapi import HTTPException

        raise HTTPException(status_code=422, detail="format must be evidence or metrics")

    if format == "metrics":
        summary = compliance_reporting_summary(days=days, db=db, current_user=current_user)
        effectiveness = compliance_control_effectiveness(days=days, db=db, current_user=current_user)
        audit = compliance_audit_completeness(days=days, db=db, current_user=current_user)

        metric_rows = [
            {"metric": "period_days", "value": str(days)},
            {"metric": "alerts_total", "value": str(summary["kpis"]["alerts_total"])},
            {"metric": "critical_alerts", "value": str(summary["kpis"]["critical_alerts"])},
            {"metric": "blocked_total", "value": str(summary["kpis"]["blocked_total"])},
            {"metric": "blocked_value_eth", "value": str(summary["kpis"]["blocked_value_eth"])},
            {"metric": "policy_rules_active", "value": str(summary["kpis"]["policy_rules_active"])},
            {"metric": "notifications_sent", "value": str(summary["kpis"]["notifications_sent"])},
            {"metric": "notifications_failed", "value": str(summary["kpis"]["notifications_failed"])},
            {"metric": "audit_events", "value": str(summary["kpis"]["audit_events"])},
            {"metric": "block_rate_pct", "value": str(effectiveness["metrics"]["block_rate_pct"])},
            {"metric": "fraud_precision_proxy_pct", "value": str(effectiveness["metrics"]["fraud_precision_proxy_pct"])},
            {"metric": "audit_completeness_pct", "value": str(audit["completeness_pct"])},
        ]

        buffer = StringIO()
        writer = csv.DictWriter(buffer, fieldnames=["metric", "value"])
        writer.writeheader()
        writer.writerows(metric_rows)

        now = datetime.now(timezone.utc)
        response = {
            "generated_at": now.isoformat(),
            "format": "metrics",
            "filename": f"compliance_report_{now.strftime('%Y%m%d_%H%M%S')}.csv",
            "rows": metric_rows,
            "csv": buffer.getvalue(),
        }
        return api_success(data=response, message="Compliance metric export generated", legacy=response)

    now_utc = datetime.now(timezone.utc)
    period_start = now_utc - timedelta(days=days)

    case_records = (
        db.query(Transaction)
        .filter(Transaction.updated_at >= period_start)
        .order_by(Transaction.tx_hash.asc())
        .all()
    )

    case_rows: List[Dict[str, Any]] = []
    for tx in case_records:
        case_rows.append(
            {
                "tx_hash": tx.tx_hash,
                "case_status": tx.case_status,
                "risk_score": float(tx.normalized_risk_score) if tx.normalized_risk_score is not None else None,
                "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
                "decided_by": str(tx.decided_by) if tx.decided_by else None,
                "updated_at": tx.updated_at.isoformat() if tx.updated_at else None,
            }
        )

    row_hashes = [
        hashlib.sha256(_canonical_json(row).encode("utf-8")).hexdigest()
        for row in case_rows
    ]

    chain = verify_audit_chain(db)
    chain_head = {"seq": chain.get("checked"), "hash": chain.get("head_hash")}
    # file_hash commits to the exported rows only (sorted by tx_hash above).
    # chain_head is reported next to it, not folded in, so a verifier holding just
    # this JSON can recompute file_hash = sha256(canonical_json(rows)).
    file_material = _canonical_json(case_rows)
    file_hash = hashlib.sha256(file_material.encode("utf-8")).hexdigest()

    signing_key = (os.getenv("AUDIT_SIGNING_KEY") or "").strip()
    signature = (
        hmac.new(signing_key.encode("utf-8"), file_hash.encode("utf-8"), hashlib.sha256).hexdigest()
        if signing_key
        else None
    )

    csv_buffer = StringIO()
    fieldnames = [
        "tx_hash",
        "case_status",
        "risk_score",
        "assigned_to",
        "decided_by",
        "updated_at",
        "row_hash",
        "file_hash",
        "signature",
    ]
    writer = csv.DictWriter(csv_buffer, fieldnames=fieldnames)
    writer.writeheader()
    for row, row_hash in zip(case_rows, row_hashes):
        writer.writerow({**row, "row_hash": row_hash, "file_hash": file_hash, "signature": signature or ""})

    response = {
        "generated_at": now_utc.isoformat(),
        "format": "evidence",
        "period": {"from": period_start.isoformat(), "to": now_utc.isoformat(), "days": days},
        "chain_head": chain_head,
        "chain_valid": bool(chain.get("valid")),
        "rows": case_rows,
        "row_hashes": row_hashes,
        "file_hash": file_hash,
        "signature": signature,
        "disclaimer": SYNTHETIC_DISCLAIMER,
        "filename": f"compliance_evidence_{now_utc.strftime('%Y%m%d_%H%M%S')}.csv",
        "csv": csv_buffer.getvalue(),
    }
    return api_success(data=response, message="Compliance evidence export generated", legacy=response)


@router.get("/compliance/reporting/str")
def compliance_str_template(
    tx_hash: str = Query(..., description="Transaction hash"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
) -> Dict[str, Any]:
    """Draft a Suspicious Transaction Report (STR) template for one transaction.

    This is a *reference template* (``STR-DRAFT-1``), not a filing-ready
    document: the narrative is a starting point for an analyst and the payload
    carries ``not_legal_advice: true``. Authentication is required for the same
    reason as the evidence export: the report contains case data.

    Integrity contract (stable, auditable by a third party from the JSON alone):

    * ``evidence.subject_row_hash = sha256(canonical_json(subject))``.
    * ``file_hash = sha256(canonical_json({"subject": subject,
      "suspicious_activity": suspicious_activity}))`` -- computed over the
      subject and suspicious-activity material only, so a verifier can recompute
      it from those two fields without any side data. ``audit_chain`` is
      reported next to it, not folded in.
    * ``signature`` is HMAC-SHA256 over the hex ``file_hash`` when
      ``AUDIT_SIGNING_KEY`` is configured, otherwise ``null``.

    Transactions without a risk score or case decision are still draftable;
    ``suspicious_activity.reasons`` may be empty in that case.
    """
    tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
    if tx is None:
        raise HTTPException(status_code=404, detail=f"transaction {tx_hash} not found")

    now_utc = datetime.now(timezone.utc)

    try:
        from app.main import app as _fastapi_app

        reporter_name = _fastapi_app.title or "unknown"
        reporter_version = _fastapi_app.version or "unknown"
    except Exception:
        reporter_name = "evidence-service"
        reporter_version = os.getenv("APP_VERSION", "unknown")

    subject: Dict[str, Any] = {
        "tx_hash": tx.tx_hash,
        "from_address": tx.from_address,
        "to_address": tx.to_address,
        "value_wei": str(tx.value) if tx.value is not None else None,
        "value_eth": _to_eth(tx.value),
        "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
        "case_status": tx.case_status,
        "risk_score": float(tx.normalized_risk_score) if tx.normalized_risk_score is not None else None,
        "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
        "decided_by": str(tx.decided_by) if tx.decided_by else None,
    }

    reasons: List[str] = []
    if tx.flag_reason:
        reasons.append(tx.flag_reason)

    blacklist_rows = (
        db.query(Blacklist)
        .filter(Blacklist.address.in_([tx.from_address, tx.to_address]))
        .all()
    )
    for row in blacklist_rows:
        if row.category:
            reasons.append(f"address {row.address} listed on blacklist: {row.category}")

    alert_rows = (
        db.query(Alert)
        .filter(Alert.wallet_address.in_([tx.from_address, tx.to_address]))
        .filter(Alert.detected_at >= _window_start(7))
        .order_by(Alert.detected_at.desc())
        .limit(20)
        .all()
    )
    alerts = [
        {
            "id": str(a.id),
            "wallet_address": a.wallet_address,
            "alert_type": a.alert_type,
            "severity": a.severity,
            "message": a.message,
            "detected_at": a.detected_at.isoformat() if a.detected_at else None,
        }
        for a in alert_rows
    ]

    suspicious_activity: Dict[str, Any] = {
        "reasons": reasons,
        "risk_score": subject["risk_score"],
        "alerts_captured_7d": alerts,
    }

    chain = verify_audit_chain(db)
    subject_row_hash = hashlib.sha256(_canonical_json(subject).encode("utf-8")).hexdigest()
    evidence = {
        "audit_chain": {
            "seq": chain.get("checked"),
            "hash": chain.get("head_hash"),
            "valid": bool(chain.get("valid")),
        },
        "subject_row_hash": subject_row_hash,
    }

    def _short_addr(addr: Any) -> str:
        text = str(addr or "")
        return f"{text[:4]}..{text[-2:]}" if len(text) > 8 else text

    risk_pct = round(float(subject["risk_score"]) * 100) if subject["risk_score"] is not None else None
    risk_text = f"{risk_pct}%" if risk_pct is not None else "not scored"
    reasons_text = "; ".join(reasons) if reasons else "no flag reason recorded"
    narrative = (
        f"Suspicious Activity Report (draft) for transaction {tx.tx_hash}. "
        f"The transaction transferred {subject['value_eth']:.4f} ETH from "
        f"{_short_addr(tx.from_address)} to {_short_addr(tx.to_address)}. "
        f"The case carries risk score {risk_text} and status {tx.case_status or 'PENDING'}. "
        f"Recorded reasons: {reasons_text}. "
        "This draft is a reference template for analyst review; complete or correct "
        "the narrative and verify the evidence before any internal use."
    )

    file_material = _canonical_json(
        {"subject": subject, "suspicious_activity": suspicious_activity}
    )
    file_hash = hashlib.sha256(file_material.encode("utf-8")).hexdigest()

    signing_key = (os.getenv("AUDIT_SIGNING_KEY") or "").strip()
    signature = (
        hmac.new(signing_key.encode("utf-8"), file_hash.encode("utf-8"), hashlib.sha256).hexdigest()
        if signing_key
        else None
    )

    period_from = tx.created_at or tx.timestamp
    response = {
        "template": "STR-DRAFT-1",
        "reference_id": f"STR-{now_utc.strftime('%Y%m%d')}-{tx_hash[:16]}",
        "generated_at": now_utc.isoformat(),
        "period": {
            "from": period_from.isoformat() if period_from else None,
            "to": now_utc.isoformat(),
        },
        "disclaimer": SYNTHETIC_DISCLAIMER,
        "reporter": {"name": reporter_name, "version": reporter_version},
        "subject": subject,
        "suspicious_activity": suspicious_activity,
        "evidence": evidence,
        "narrative": narrative,
        "file_hash": file_hash,
        "signature": signature,
        "not_legal_advice": True,
    }
    return api_success(data=response, message="STR filing template generated", legacy=response)
