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

"""Append-only, hash-chained audit trail.

Every security-relevant mutation writes one row through
:func:`append_audit`. The row carries a monotonically increasing ``seq`` and a
``hash`` that commits to the previous row, so removing or editing a row breaks
the chain and :func:`verify_audit_chain` reports the first broken sequence.

A database trigger (installed by ``ensure_schema``) rejects UPDATE and DELETE on
``audit_logs``. On non-PostgreSQL connections a process-local lock serialises
sequence allocation; that fallback is for tests only and does not make the table
append-only.

Signature: when ``AUDIT_SIGNING_KEY`` is configured, each row is signed with
HMAC-SHA256 over the same canonical material used for the hash. The key is read
from the environment at call time so rotation does not require a restart.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import threading
import uuid
from typing import Any, Dict, Optional

from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.models import AuditLog, User

logger = logging.getLogger(__name__)

ADVISORY_LOCK_KEY = "audit_logs"
_CHAIN_LOCK = threading.Lock()


def _canonical(value: Any) -> str:
    """Stable JSON encoding used for both hashing and signing."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _signing_key() -> Optional[str]:
    key = os.getenv("AUDIT_SIGNING_KEY", "").strip()
    return key or None


def build_payload(
    *,
    action_type: str,
    entity_type: str,
    entity_id: Optional[str],
    user_identifier: Optional[str],
    actor_id: Optional[str],
    actor_role: Optional[str],
    ip_address: Optional[str],
    details: Dict[str, Any],
) -> str:
    return _canonical(
        {
            "action_type": action_type,
            "entity_type": entity_type,
            "entity_id": str(entity_id) if entity_id else None,
            "user_identifier": user_identifier,
            "actor_id": str(actor_id) if actor_id else None,
            "actor_role": actor_role,
            "ip_address": ip_address,
            "details": details,
        }
    )


def compute_hash(prev_hash: Optional[str], seq: int, payload: str) -> str:
    material = f"{prev_hash or ''}|{seq}|{payload}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


def compute_signature(prev_hash: Optional[str], seq: int, payload: str) -> Optional[str]:
    key = _signing_key()
    if not key:
        return None
    material = f"{prev_hash or ''}|{seq}|{payload}".encode("utf-8")
    return hmac.new(key.encode("utf-8"), material, hashlib.sha256).hexdigest()


def _is_postgres(db: Session) -> bool:
    try:
        return db.get_bind().dialect.name == "postgresql"
    except Exception:
        return False


def _lock(db: Session) -> None:
    """Serialise sequence allocation for the current transaction."""
    if _is_postgres(db):
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": ADVISORY_LOCK_KEY})
        return
    _CHAIN_LOCK.acquire()


def _unlock(db: Session) -> None:
    if not _is_postgres(db):
        _CHAIN_LOCK.release()


def append_audit(
    db: Session,
    *,
    action_type: str,
    entity_type: str,
    entity_id: Optional[Any] = None,
    actor: Optional[User] = None,
    details: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
    user_identifier: Optional[str] = None,
    actor_role: Optional[str] = None,
) -> AuditLog:
    """Append one audit row inside the caller's transaction.

    The actor identity is taken from the authenticated ``User`` object. When no
    user is available (only possible in a dev ``AUTH_DISABLED`` deployment) the
    actor is recorded as ``system`` and the details carry
    ``actor_source="system-fallback"`` so a forged payload cannot pass for a
    real identity in production. ``user_identifier``/``actor_role`` overrides are
    for migration/bootstrap paths only.
    """
    payload_details: Dict[str, Any] = dict(details or {})
    if actor is not None:
        resolved_identifier = actor.username
        resolved_actor_id = actor.id
        resolved_role = actor.role
    else:
        resolved_identifier = user_identifier or "system"
        resolved_actor_id = None
        resolved_role = actor_role or "system"
        if user_identifier is None and actor_role is None:
            payload_details.setdefault("actor_source", "system-fallback")

    serialized_details = json.loads(_canonical(payload_details))
    entity_id_str = str(entity_id) if entity_id else None
    payload = build_payload(
        action_type=action_type,
        entity_type=entity_type,
        entity_id=entity_id_str,
        user_identifier=resolved_identifier,
        actor_id=str(resolved_actor_id) if resolved_actor_id else None,
        actor_role=resolved_role,
        ip_address=ip_address,
        details=serialized_details,
    )

    locked = False
    try:
        _lock(db)
        locked = True
        for attempt in range(2):
            max_seq = db.query(func.coalesce(func.max(AuditLog.seq), 0)).scalar() or 0
            seq = int(max_seq) + 1
            prev_row = (
                db.query(AuditLog)
                .filter(AuditLog.seq == max_seq)
                .first()
                if max_seq
                else None
            )
            prev_hash = prev_row.hash if prev_row else None
            row_hash = compute_hash(prev_hash, seq, payload)
            row = AuditLog(
                id=uuid.uuid4(),
                action_type=action_type,
                entity_type=entity_type,
                entity_id=entity_id if entity_id else None,
                user_identifier=resolved_identifier,
                ip_address=ip_address,
                details=serialized_details,
                seq=seq,
                prev_hash=prev_hash,
                hash=row_hash,
                actor_id=resolved_actor_id,
                actor_role=resolved_role,
                signature=compute_signature(prev_hash, seq, payload),
            )
            # SAVEPOINT: a unique-violation rollback must not discard the
            # caller's other pending work.
            savepoint = db.begin_nested()
            try:
                db.add(row)
                db.flush()
                savepoint.commit()
                return row
            except IntegrityError:
                savepoint.rollback()
                if attempt == 0:
                    logger.warning("audit_logs seq collision; retrying once")
                    continue
                raise
        raise RuntimeError("audit append failed after retry")
    finally:
        if locked:
            try:
                _unlock(db)
            except RuntimeError:
                pass


def verify_audit_chain(db: Session) -> Dict[str, Any]:
    """Walk the chain from seq 1 and report the first inconsistency."""
    rows = db.query(AuditLog).order_by(AuditLog.seq.asc()).all()
    prev_hash: Optional[str] = None
    expected_seq = 1
    checked = 0
    head_hash: Optional[str] = None

    for row in rows:
        seq = int(row.seq or 0)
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
        expected_hash = compute_hash(prev_hash, seq, payload)
        broken = (
            seq != expected_seq
            or (row.prev_hash or None) != (prev_hash or None)
            or (row.hash or None) != expected_hash
        )
        if broken:
            return {
                "valid": False,
                "checked": checked,
                "first_broken_seq": seq,
                "head_hash": head_hash,
            }
        expected_sig = compute_signature(prev_hash, seq, payload)
        if expected_sig is not None and (row.signature or None) != expected_sig:
            return {
                "valid": False,
                "checked": checked,
                "first_broken_seq": seq,
                "head_hash": head_hash,
            }
        prev_hash = row.hash
        head_hash = row.hash
        checked += 1
        expected_seq += 1

    return {
        "valid": True,
        "checked": checked,
        "first_broken_seq": None,
        "head_hash": head_hash,
    }
