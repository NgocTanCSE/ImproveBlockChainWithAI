"""Background auto-assign worker: assigns *flagged* (high-risk) pending cases to
an analyst pool WITHOUT auto-resolving case_status.

Defense-in-depth philosophy (mirrors the rest of the stack):
  * AI/scanner flags & freezes wallets (scanner.create_alert).
  * Ingester auto-tracks every on-chain TX into DB as case_status='PENDING'.
  * THIS worker auto-ASSIGNS high-risk pending cases (normalized_risk_score>=0.8,
    analyst so the "Unassigned / Assignment gap" backlog shrinks for the cases
    that actually matter.
  * An analyst STILL must review + apply_case_action (CONFIRM_FRAUD / DISMISS)
    to change case_status out of PENDING -> role-gated (require_admin). So we
    never set VERIFIED/FRAUD/IGNORED here (that stays analyst-only).

Safety properties:
  * Only mutates Transaction(assigned_to, updated_at) + TransactionCase.
  * Never touches Wallet.*, Alert.*, case_status transitions, or risk_score.
  * Idempotent / re-runnable: filter PENDING + assigned_to IS NULL +
    normalized_risk_score>=0.8 (safe to re-run; only unassigned gets touched).
  * No schema change: "confidence" is recorded inside TransactionCase.note
    (the action/state columns are CHECK-constrained, so no migration needed).

Launched by entrypoint.sh in continuous mode (--interval 30); --once for testing.
Shares PYTHONPATH=/app/backend:/app with scanner/ingester (container env).
"""
from __future__ import annotations

import argparse
import logging
import os
import signal
import time
from datetime import datetime, timezone

from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.core.database import SessionLocal  # tables already ensured by scanner/ingester (STEP 7/7.5)
from app.models.models import Transaction, TransactionCase, User

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s | %(levelname)-8s | %(name)s | %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S',
)
logger = logging.getLogger('auto_assign')

# Roles that may receive case assignments (analyst-capable pool).
ANALYST_ROLES = ('admin', 'analyst', 'security_analyst', 'system_admin')

_shutdown = False
_rotation = {"i": 0}  # round-robin index across ANALYST_ROLES pool


def _signal_handler(signum, frame):
    global _shutdown
    logger.info("Received signal %s; shutting down auto_assign worker...",
                getattr(signal, f'SIG{signum}', signum) if False else signum)
    _shutdown = True


def _analyst_pool(session: Session):
    """Analyst-capable users, oldest first (stable, predictable assignment)."""
    return (session.query(User)
            .filter(User.role.in_(ANALYST_ROLES))
            .order_by(User.created_at.asc(), User.id.asc())
            .all())


def assign_flagged_cases(session: Session, batch: int, min_risk: float) -> int:
    """Assign up to `batch` unassigned flagged PENDING transactions to an analyst."""
    pool = _analyst_pool(session)
    if not pool:
        logger.warning(
            "No analyst users (role in %s) found; skipping assignment. "
            "Seed an analyst user or set the no-auth admin user's role.", ANALYST_ROLES)
        return 0
    # Round-robin across the analyst pool (stable, predictable, fair load).
    global _rotation
    _rotation["i"] = (_rotation["i"] + 1) % len(pool)
    analyst = pool[_rotation["i"]]

    # Only the DANGEROUS cases: flagged (blacklist hit OR risk>=70) and not yet assigned.
    txs = (session.query(Transaction)
           .filter(Transaction.case_status == 'PENDING',
                   Transaction.assigned_to.is_(None),
                   Transaction.normalized_risk_score >= min_risk)
           .order_by(desc(Transaction.normalized_risk_score))
           .limit(batch).all())

    if not txs:
        logger.info("No unassigned high-risk (normalized_risk>=%.2f) PENDING cases to assign.", min_risk)
        return 0

    now = datetime.now(timezone.utc)
    assigned = 0
    lo, hi = 1.0, 0.0
    for tx in txs:
        score = float(tx.normalized_risk_score or 0.0)
        lo, hi = min(lo, score), max(hi, score)
        tx.assigned_to = analyst.id
        tx.updated_at = now
        session.add(TransactionCase(
            tx_hash=tx.tx_hash,
            analyst_id=analyst.id,
            action='ASSIGN',              # valid per ck_case_action
            state='PENDING',              # stays PENDING; analyst resolves later
            note=(f"auto-assign by auto_assign_worker "
                  f"(confidence=nri{risk_score_pct(score)}% flag={tx.flag_reason})"),
        ))
        assigned += 1
    session.commit()
    logger.warning(
        "AUTO_ASSIGN: assigned %d flagged PENDING case(s) -> analyst=%s (risk %.0f%%..%.0f%%).",
        assigned, analyst.username, lo * 100, hi * 100)
    return assigned


def risk_score_pct(score: float) -> str:
    return f"{score * 100:.0f}"


def run_once(batch: int, min_risk: float) -> int:
    session = SessionLocal()
    try:
        # NOTE: ensure_schema() omitted here; scanner.py (STEP 7) and the ingester
        # (STEP 7.5) already run before us and call ensure_schema() at startup, so
        # transactions/transaction_cases/users tables are guaranteed to exist.
        return assign_flagged_cases(session, batch, min_risk)
    except Exception as error:
        logger.error("auto_assign cycle error: %s", error, exc_info=True)
        session.rollback()
        return 0
    finally:
        session.close()


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Auto-assign flagged pending transaction cases to analysts "
                    "(does NOT change case_status out of PENDING).")
    ap.add_argument('--interval', type=int,
                    default=int(os.getenv('AUTO_ASSIGN_INTERVAL', '30')),
                    help='seconds between cycles (default 30)')
    ap.add_argument('--batch', type=int,
                    default=int(os.getenv('AUTO_ASSIGN_BATCH', '50')),
                    help='max cases assigned per cycle (default 50)')
    ap.add_argument('--min-risk', type=float,
                    default=float(os.getenv('AUTO_ASSIGN_MIN_RISK', '0.80')),
                    help='min normalized_risk_score to assign (default 0.80 = FE high_risk threshold)')
    ap.add_argument('--once', action='store_true',
                    help='run a single cycle and exit (testing only)')
    args = ap.parse_args()

    signal.signal(signal.SIGTERM, _signal_handler)
    signal.signal(signal.SIGINT, _signal_handler)

    logger.info("auto_assign_worker started (interval=%ss batch=%d min_risk=%.2f once=%s)",
                args.interval, args.batch, args.min_risk, args.once)
    while not _shutdown:
        run_once(args.batch, args.min_risk)
        if args.once:
            break
        time.sleep(args.interval)
    logger.info("auto_assign_worker exited.")


if __name__ == '__main__':
    main()
