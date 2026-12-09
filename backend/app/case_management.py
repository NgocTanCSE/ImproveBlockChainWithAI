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

"""Case management APIs for analyst workflow (assign, confirm fraud, dismiss, escalate).

CONFIRM_FRAUD is a two-person control: the first caller opens a CaseDecision in
REQUESTED state and the transaction state does not change. A different admin
must approve it via ``POST /cases/{tx_hash}/approve``. This blocks a single
compromised analyst account from marking a transaction as fraud unilaterally.
DISMISS and ESCALATE stay single-step: they do not assert criminal liability, so
the extra approval round would only slow triage without adding a control.

Actors are always taken from the authenticated token. Payload fields such as
``analyst_id``/``assigned_by`` are recorded as notes only and never determine who
the audit trail says acted.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.audit import append_audit
from app.core.database import get_db
from app.models.models import CaseDecision, Transaction, TransactionCase, User
from app.auth import admin_or_analyst, require_admin

router = APIRouter(prefix="/cases", tags=["Case Management"])

TX_STATES = {"PENDING", "VERIFIED", "FRAUD", "IGNORED"}
CASE_ACTIONS = {"ASSIGN", "CONFIRM_FRAUD", "DISMISS", "ESCALATE"}
FOUR_EYES_ACTIONS = {"CONFIRM_FRAUD"}


class AssignCaseRequest(BaseModel):
    assigned_to: Optional[str] = Field(default=None, description="User UUID of analyst")
    assigned_by: Optional[str] = None
    note: Optional[str] = None


class CaseActionRequest(BaseModel):
    action: str = Field(description="CONFIRM_FRAUD | DISMISS | ESCALATE")
    analyst_id: Optional[str] = None
    note: Optional[str] = None


class CaseApprovalRequest(BaseModel):
    note: Optional[str] = None


class BulkAssignRequest(BaseModel):
    tx_hashes: List[str]
    assigned_to: Optional[str] = None
    assigned_by: Optional[str] = None
    note: Optional[str] = None


def _parse_uuid(raw_id: Optional[str], field_name: str) -> Optional[uuid.UUID]:
    if not raw_id:
        return None
    try:
        return uuid.UUID(raw_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid UUID for {field_name}") from exc


def _load_user_if_present(db: Session, user_id: Optional[uuid.UUID], field_name: str) -> Optional[User]:
    if not user_id:
        return None
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail=f"User not found for {field_name}")
    return user


def _validate_transition(current_state: str, next_state: str) -> None:
    allowed = {
        "PENDING": {"VERIFIED", "FRAUD", "IGNORED"},
        "VERIFIED": {"FRAUD", "IGNORED"},
        "FRAUD": set(),
        "IGNORED": set(),
    }

    if next_state not in TX_STATES:
        raise HTTPException(status_code=400, detail=f"Invalid target state: {next_state}")

    if next_state == current_state:
        return

    if next_state not in allowed.get(current_state, set()):
        raise HTTPException(
            status_code=409,
            detail=f"Invalid state transition: {current_state} -> {next_state}",
        )


@router.get("", summary="List cases for analyst board")
def list_cases(
    min_risk: float = Query(default=0.80, ge=0, le=1),
    status: Optional[str] = Query(default=None),
    assigned_to: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    assigned_uuid = _parse_uuid(assigned_to, "assigned_to") if assigned_to else None

    query = db.query(Transaction)

    if status:
        normalized_status = status.upper().strip()
        if normalized_status not in TX_STATES:
            raise HTTPException(status_code=400, detail="Invalid status filter")
        query = query.filter(Transaction.case_status == normalized_status)

    if assigned_uuid:
        query = query.filter(Transaction.assigned_to == assigned_uuid)

    query = query.filter(
        or_(
            Transaction.normalized_risk_score >= min_risk,
            Transaction.is_flagged.is_(True),
        )
    )

    records = (
        query.order_by(
            Transaction.updated_at.desc().nullslast(),
            Transaction.timestamp.desc().nullslast(),
            Transaction.created_at.desc(),
        )
        .limit(limit)
        .all()
    )

    return {
        "count": len(records),
        "min_risk": min_risk,
        "statistics": {"matching_cases": len(records)},
        "cases": [
            {
                "tx_hash": tx.tx_hash,
                "from_address": tx.from_address,
                "to_address": tx.to_address,
                "value": str(tx.value or 0),
                "risk_score": float(tx.normalized_risk_score) if tx.normalized_risk_score is not None else None,
                "status": tx.case_status,
                "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
                "decided_by": str(tx.decided_by) if tx.decided_by else None,
                "is_flagged": bool(tx.is_flagged),
                "flag_reason": tx.flag_reason,
                "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
                "updated_at": tx.updated_at.isoformat() if tx.updated_at else None,
            }
            for tx in records
        ],
    }


@router.post("/{tx_hash}/assign", summary="Assign transaction case to analyst")
def assign_case(tx_hash: str, payload: AssignCaseRequest, db: Session = Depends(get_db), admin: User = Depends(require_admin)) -> Dict[str, Any]:
    tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    assigned_uuid = _parse_uuid(payload.assigned_to, "assigned_to")
    _load_user_if_present(db, assigned_uuid, "assigned_to")

    tx.assigned_to = assigned_uuid
    if not tx.case_status:
        tx.case_status = "PENDING"
    tx.updated_at = datetime.now(timezone.utc)

    db.add(
        TransactionCase(
            tx_hash=tx.tx_hash,
            analyst_id=assigned_uuid,
            action="ASSIGN",
            state=tx.case_status,
            note=payload.note,
            requested_by=admin.id,
        )
    )

    details: Dict[str, Any] = {
        "tx_hash": tx.tx_hash,
        "assigned_to": str(assigned_uuid) if assigned_uuid else None,
        "note": payload.note,
    }
    if payload.assigned_by:
        details["payload_assigned_by_ignored"] = payload.assigned_by

    append_audit(
        db,
        action_type="CASE_ASSIGN",
        entity_type="transaction",
        entity_id=tx.id,
        actor=admin,
        details=details,
    )

    db.commit()

    return {
        "message": "Case assigned",
        "tx_hash": tx.tx_hash,
        "status": tx.case_status,
        "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
    }


@router.post("/bulk-assign", summary="Bulk assign cases")
def bulk_assign_cases(payload: BulkAssignRequest, db: Session = Depends(get_db), admin: User = Depends(require_admin)) -> Dict[str, Any]:
    if not payload.tx_hashes:
        raise HTTPException(status_code=400, detail="tx_hashes cannot be empty")

    assigned_uuid = _parse_uuid(payload.assigned_to, "assigned_to")
    assigned_user = _load_user_if_present(db, assigned_uuid, "assigned_to")

    updated_count = 0
    for tx_hash in payload.tx_hashes:
        tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
        if not tx:
            continue

        tx.assigned_to = assigned_uuid
        if not tx.case_status:
            tx.case_status = "PENDING"
        tx.updated_at = datetime.now(timezone.utc)

        db.add(
            TransactionCase(
                tx_hash=tx.tx_hash,
                analyst_id=assigned_uuid,
                action="ASSIGN",
                state=tx.case_status,
                note=payload.note,
                requested_by=admin.id,
            )
        )

        append_audit(
            db,
            action_type="CASE_ASSIGN",
            entity_type="transaction",
            entity_id=tx.id,
            actor=admin,
            details={
                "tx_hash": tx.tx_hash,
                "assigned_to": str(assigned_uuid) if assigned_uuid else None,
                "bulk": True,
                "note": payload.note,
            },
        )
        updated_count += 1

    db.commit()

    return {
        "message": "Bulk assignment completed",
        "requested": len(payload.tx_hashes),
        "updated": updated_count,
        "assigned_to": assigned_user.username if assigned_user else None,
    }


@router.post("/{tx_hash}/action", summary="Apply case action")
def apply_case_action(tx_hash: str, payload: CaseActionRequest, db: Session = Depends(get_db), admin: User = Depends(require_admin)) -> Dict[str, Any]:
    from fastapi.responses import JSONResponse

    tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    action = payload.action.upper().strip()
    if action not in CASE_ACTIONS:
        raise HTTPException(status_code=400, detail="Invalid action")

    current_status = (tx.case_status or "PENDING").upper()

    # Four-eyes: CONFIRM_FRAUD only opens a request; it never changes state here.
    if action in FOUR_EYES_ACTIONS:
        existing = (
            db.query(CaseDecision)
            .filter(
                CaseDecision.tx_hash == tx.tx_hash,
                CaseDecision.action == "CONFIRM_FRAUD",
                CaseDecision.status == "REQUESTED",
            )
            .first()
        )
        if existing:
            raise HTTPException(
                status_code=409,
                detail="A fraud confirmation request is already pending second review",
            )
        if current_status == "FRAUD":
            raise HTTPException(status_code=409, detail="Case is already FRAUD")

        request = CaseDecision(
            tx_hash=tx.tx_hash,
            action="CONFIRM_FRAUD",
            analyst_id=_parse_uuid(payload.analyst_id, "analyst_id"),
            requested_by=admin.id,
            status="REQUESTED",
            note=payload.note,
        )
        db.add(request)
        append_audit(
            db,
            action_type="CASE_CONFIRM_FRAUD_REQUEST",
            entity_type="transaction",
            entity_id=tx.id,
            actor=admin,
            details={
                "tx_hash": tx.tx_hash,
                "previous_status": current_status,
                "note": payload.note,
                "requires_second_review": True,
            },
        )
        db.commit()
        return JSONResponse(
            status_code=202,
            content={
                "status": "pending_second_review",
                "tx_hash": tx.tx_hash,
                "action": "CONFIRM_FRAUD",
                "previous_status": current_status,
                "current_status": current_status,
                "request_id": str(request.id),
                "requested_by": admin.username,
            },
        )

    analyst_uuid = _parse_uuid(payload.analyst_id, "analyst_id")
    _load_user_if_present(db, analyst_uuid, "analyst_id")

    target_status = current_status
    if action == "DISMISS":
        target_status = "IGNORED"
    elif action == "ESCALATE":
        target_status = "VERIFIED" if current_status == "PENDING" else current_status

    _validate_transition(current_status, target_status)

    tx.case_status = target_status
    tx.updated_at = datetime.now(timezone.utc)
    tx.decided_by = admin.id
    if analyst_uuid:
        tx.assigned_to = analyst_uuid

    db.add(
        TransactionCase(
            tx_hash=tx.tx_hash,
            analyst_id=analyst_uuid or admin.id,
            action=action,
            state=target_status,
            note=payload.note,
            requested_by=admin.id,
            decided_by=admin.id,
        )
    )

    details: Dict[str, Any] = {
        "tx_hash": tx.tx_hash,
        "previous_status": current_status,
        "new_status": target_status,
        "note": payload.note,
    }
    if payload.analyst_id:
        details["payload_analyst_id_ignored"] = payload.analyst_id

    append_audit(
        db,
        action_type=f"CASE_{action}",
        entity_type="transaction",
        entity_id=tx.id,
        actor=admin,
        details=details,
    )

    db.commit()

    return {
        "message": "Case action applied",
        "tx_hash": tx.tx_hash,
        "action": action,
        "previous_status": current_status,
        "new_status": target_status,
        "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
    }


@router.post("/{tx_hash}/approve", summary="Approve a pending fraud confirmation (second reviewer)")
def approve_case_action(
    tx_hash: str,
    payload: Optional[CaseApprovalRequest] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> Dict[str, Any]:
    """Approve the latest REQUESTED CONFIRM_FRAUD decision as a different admin."""
    body = payload or CaseApprovalRequest()

    tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    request = (
        db.query(CaseDecision)
        .filter(
            CaseDecision.tx_hash == tx.tx_hash,
            CaseDecision.action == "CONFIRM_FRAUD",
            CaseDecision.status == "REQUESTED",
        )
        .order_by(CaseDecision.created_at.desc())
        .first()
    )
    if not request:
        raise HTTPException(status_code=409, detail="No pending fraud confirmation request")

    if request.requested_by == admin.id:
        raise HTTPException(
            status_code=403,
            detail="Four-eyes control: the requester cannot approve their own fraud decision",
        )

    current_status = (tx.case_status or "PENDING").upper()
    _validate_transition(current_status, "FRAUD")

    now = datetime.now(timezone.utc)
    request.status = "APPROVED"
    request.approved_by = admin.id
    request.decision_note = body.note
    request.decided_at = now

    tx.case_status = "FRAUD"
    tx.updated_at = now
    tx.decided_by = admin.id

    db.add(
        TransactionCase(
            tx_hash=tx.tx_hash,
            analyst_id=request.analyst_id or admin.id,
            action="CONFIRM_FRAUD",
            state="FRAUD",
            note=body.note or request.note,
            requested_by=request.requested_by,
            decided_by=admin.id,
        )
    )

    append_audit(
        db,
        action_type="CASE_CONFIRM_FRAUD",
        entity_type="transaction",
        entity_id=tx.id,
        actor=admin,
        details={
            "tx_hash": tx.tx_hash,
            "previous_status": current_status,
            "new_status": "FRAUD",
            "request_id": str(request.id),
            "requested_by": str(request.requested_by),
            "decided_by": str(admin.id),
            "note": body.note,
        },
    )

    db.commit()

    return {
        "message": "Fraud confirmation approved",
        "status": "FRAUD",
        "tx_hash": tx.tx_hash,
        "request_id": str(request.id),
        "requested_by": str(request.requested_by),
        "approved_by": str(admin.id),
    }


@router.get("/{tx_hash}", summary="Get case details and history")
def get_case_detail(tx_hash: str, db: Session = Depends(get_db), current_user: User = Depends(admin_or_analyst)) -> Dict[str, Any]:
    return get_case_history(tx_hash=tx_hash, db=db, current_user=current_user)


@router.get("/{tx_hash}/history", summary="Get case history and transaction details")
def get_case_history(tx_hash: str, db: Session = Depends(get_db), current_user: User = Depends(admin_or_analyst)) -> Dict[str, Any]:
    tx = db.query(Transaction).filter(Transaction.tx_hash == tx_hash).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    history = (
        db.query(TransactionCase)
        .filter(TransactionCase.tx_hash == tx_hash)
        .order_by(TransactionCase.created_at.desc())
        .all()
    )

    decisions = (
        db.query(CaseDecision)
        .filter(CaseDecision.tx_hash == tx_hash)
        .order_by(CaseDecision.created_at.desc())
        .all()
    )

    value_raw = tx.value or 0
    try:
        value_eth = float(value_raw) / 1e18
    except Exception:
        value_eth = 0.0

    return {
        "tx_hash": tx_hash,
        "status": tx.case_status,
        "assigned_to": str(tx.assigned_to) if tx.assigned_to else None,
        "decided_by": str(tx.decided_by) if tx.decided_by else None,
        "transaction": {
            "tx_hash": tx.tx_hash,
            "from_address": tx.from_address,
            "to_address": tx.to_address,
            "value_wei": str(value_raw),
            "value_eth": value_eth,
            "block_number": tx.block_number,
            "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
            "risk_score": float(tx.normalized_risk_score) if tx.normalized_risk_score is not None else None,
            "is_flagged": bool(tx.is_flagged),
            "flag_reason": tx.flag_reason,
            "chain_id": tx.chain_id or "ethereum",
            "gas_price": str(tx.gas_price or 0) if tx.gas_price else None,
            "gas_used": tx.gas_used,
            "status": tx.status,
            "updated_at": tx.updated_at.isoformat() if tx.updated_at else None,
        },
        "history": [
            {
                "id": str(entry.id),
                "action": entry.action,
                "state": entry.state,
                "analyst_id": str(entry.analyst_id) if entry.analyst_id else None,
                "requested_by": str(entry.requested_by) if entry.requested_by else None,
                "decided_by": str(entry.decided_by) if entry.decided_by else None,
                "note": entry.note,
                "created_at": entry.created_at.isoformat() if entry.created_at else None,
            }
            for entry in history
        ],
        "decisions": [
            {
                "id": str(decision.id),
                "action": decision.action,
                "status": decision.status,
                "requested_by": str(decision.requested_by),
                "approved_by": str(decision.approved_by) if decision.approved_by else None,
                "note": decision.note,
                "decision_note": decision.decision_note,
                "created_at": decision.created_at.isoformat() if decision.created_at else None,
                "decided_at": decision.decided_at.isoformat() if decision.decided_at else None,
            }
            for decision in decisions
        ],
    }
