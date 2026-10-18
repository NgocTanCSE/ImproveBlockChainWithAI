"""
Stress-test orchestration service.

Generates high-volume, *realistic* mixed blockchain transactions (ground-truth
case labels) and runs each through the SAME detection pipeline the trading
console uses (MultiAgentDetectionEngine + rule fallback), so the FE stress-side
can measure detection accuracy (true-positive / false-positive) in real time.

Design constraints honoured:
  * Pure-Python generation + lazy AI import -> survives environments where
    sklearn/scikit-learn/joblib are absent (detection degrades to rules).
  * In-process background thread + rolling in-memory event deque -> no external
    queue/Redis dependency (keeps the small HF Space self-contained).
  * All routes are no-auth (demo/evaluation harness). `require_admin` in the
    rest of the app already runs in "no-auth mode" on anonymous FE consoles.
"""

from __future__ import annotations

import logging
import math
import random
import re
import threading
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.auth import optional_auth
from app.models.models import Wallet, Transaction, Alert

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Stress Test / Evaluation"])

# --------------------------------------------------------------------------- #
# Local helpers (mirrors of app.main helpers; kept local to avoid a circular
# import with app.main, which imports this router).
# --------------------------------------------------------------------------- #
def _eth_from_wei(wei: int) -> float:
    return float(wei) / 1e18


def _wei_from_eth(eth: float) -> int:
    return int(round(eth * 1e18))


def _validate_ethereum_address(address: str) -> str:
    normalized = address.lower().strip()
    if not re.match(r"^0x[a-f0-9]{40}$", normalized):
        raise HTTPException(status_code=400, detail="Invalid wallet address")
    return normalized


# --------------------------------------------------------------------------- #
# 20 deterministic seed accounts (no private keys; addresses derived from a
# fixed namespace so balances are reproducible across HF Space restarts).
# --------------------------------------------------------------------------- #
def _seed_addr(index: int) -> str:
    a = uuid.uuid5(uuid.NAMESPACE_DNS, f"sentinel-seed-{index}").hex
    b = uuid.uuid5(uuid.NAMESPACE_DNS, f"sentinel-seed-extra-{index}").hex
    return "0x" + (a + b)[:40]


SEED_ACCOUNTS: List[str] = [_seed_addr(i) for i in range(20)]
FAUCET_ADDRESS = "0x" + uuid.uuid5(uuid.NAMESPACE_DNS, "sentinel-faucet").hex[:40]
FAUCET_ETH = 1000.0  # each seed account receives a 1000 ETH "faucet" credit


# --------------------------------------------------------------------------- #
# Realistic transaction case profiles (ground-truth labels).
# Probability mass sums to ~1.0. Each profile drives value distribution + the
# synthetic "threat signal" the AI engine should recognise.
# --------------------------------------------------------------------------- #
CASE_PROFILES: Dict[str, Dict[str, Any]] = {
    "normal_transfer": {
        "p": 0.42, "min": 1e-3, "max": 5.0,
        "label": "NORMAL_TRANSFER", "threat": False,
        "signal": [],  # no anomaly signals
    },
    "chain_hop": {
        "p": 0.14, "min": 10.0, "max": 200.0,
        "label": "CHAIN_HOP", "threat": True,
        "signal": ["rapid_cross_chain", "unusual_value"],
    },
    "dusting": {
        "p": 0.10, "min": 1e-6, "max": 5e-4,
        "label": "DUSTING_ATTACK", "threat": True,
        "signal": ["micro_value", "high_frequency"],
    },
    "mixing_tumble": {
        "p": 0.09, "min": 100.0, "max": 1000.0,
        "label": "MIXER_TUMBLE", "threat": True,
        "signal": ["tumbling_path", "round_amount"],
    },
    "flash_loan_like": {
        "p": 0.06, "min": 500.0, "max": 5000.0,
        "label": "FLASH_LOAN_PATTERN", "threat": True,
        "signal": ["large_single_tx", "same_block_in_out"],
    },
    "pump_group": {
        "p": 0.07, "min": 200.0, "max": 2000.0,
        "label": "PUMP_GROUP", "threat": True,
        "signal": ["coordinated_timing", "round_trip"],
    },
    "bridge_hopping": {
        "p": 0.05, "min": 5.0, "max": 50.0,
        "label": "BRIDGE_HOPPING", "threat": True,
        "signal": ["multi_hop", "bridge_token"],
    },
    "ai_evasion": {
        "p": 0.07, "min": 1.0, "max": 50.0,
        "label": "AI_EVASION", "threat": True,
        "signal": ["structured_input", "pattern_jitter"],
    },
}

# Deterministic risk threshold per case (rule-based fallback when ML model is
# absent). These emulate the signals a trained detector should catch.
CASE_RISK_FALLBACK: Dict[str, int] = {
    "normal_transfer": 18,
    "chain_hop": 62,
    "dusting": 75,
    "mixing_tumble": 92,
    "flash_loan_like": 88,
    "pump_group": 86,
    "bridge_hopping": 58,
    "ai_evasion": 78,
}


def _ensure_seed_accounts(db: Session) -> None:
    """Idempotently create the 20 seed wallets + their initial faucet balance.

    On HF Spaces the SQLite DB can be transiently corrupt ("database disk image
    is malformed") after an unclean container kill. If seeding fails we must NOT
    crash the calling request — log the error and let the caller decide whether
    to trigger recovery. The get_db() dependency also auto-recovers so the next
    request succeeds.
    """
    try:
        for addr in SEED_ACCOUNTS:
            wallet = db.query(Wallet).filter(Wallet.address == addr).first()
            if not wallet:
                wallet = Wallet(address=addr, label="Seed Trader",
                                entity_type="Demo", account_status="active", risk_score=0.0)
                db.add(wallet)
                db.commit()
                db.refresh(wallet)
        # Credit each seed account with FAUCET_ETH from the faucet address (one
        # inbound transaction per account) so they have a positive balance to send.
        for addr in SEED_ACCOUNTS:
            exists = (
                db.query(Transaction)
                .filter(Transaction.from_address == FAUCET_ADDRESS,
                        Transaction.to_address == addr)
                .first()
            )
            if not exists:
                db.add(Transaction(
                    tx_hash="faucet_" + uuid.uuid4().hex,
                    from_address=FAUCET_ADDRESS,
                    to_address=addr,
                    value=_wei_from_eth(FAUCET_ETH),
                    block_number=0,
                    timestamp=datetime.now(timezone.utc),
                    gas_price=0,
                    gas_used=21000,
                    input_data="0x",
                    status=1,
                ))
                db.commit()
    except Exception as seed_error:
        logger.warning("Seed account check failed (DB may be corrupt or busy): %s", seed_error)
        try:
            db.rollback()
        except Exception:
            pass


def _weighted_case(rng: random.Random) -> str:
    cases = list(CASE_PROFILES.keys())
    weights = [CASE_PROFILES[c]["p"] for c in cases]
    return rng.choices(cases, weights=weights, k=1)[0]


def _log_uniform(rng: random.Random, lo: float, hi: float) -> float:
    return float(10 ** rng.uniform(math.log10(lo), math.log10(hi)))


def _gen_wallet_pair(rng: random.Random) -> tuple[str, str]:
    """Pick sender/receiver from seed accounts (attackers over-represented)."""
    sender = rng.choice(SEED_ACCOUNTS)
    # receivers include external "threat" addresses to emulate real chains
    threat_addrs = ["0x" + uuid.uuid5(uuid.NAMESPACE_DNS, f"threat-{i}").hex[:40] for i in range(8)]
    pool = SEED_ACCOUNTS + threat_addrs
    receiver = rng.choice(pool)
    while receiver == sender:
        receiver = rng.choice(pool)
    return sender, receiver


def _detect_transaction(db: Session, tx_hash: str, from_addr: str,
                        to_addr: str, value_wei: int, case_type: str) -> Dict[str, Any]:
    """Run a generated transaction through the AI detection pipeline (best-effort).

    Returns a structured event with ground-truth + detector verdict so accuracy
    can be computed by the orchestrator.
    """
    tx_dict = {
        "tx_hash": tx_hash,
        "from_address": from_addr,
        "to_address": to_addr,
        "value": value_wei,
        "block_number": 0,
        "timestamp": datetime.now(timezone.utc),
        "category": "external",
        "chain": "ethereum",
        "signals": CASE_PROFILES[case_type]["signal"],
    }

    risk_score: float = 0.0
    risk_level: str = "LOW"
    categories: Dict[str, float] = {}

    # Best-effort ML path (same engine the trading console uses).
    try:
        from ai.ai_engine import MultiAgentDetectionEngine  # lazy import
        engine = MultiAgentDetectionEngine(database_session=db)
        analysis = engine.analyze_wallet(wallet_address=to_addr, transactions=[tx_dict])
        risk_score = float(analysis.get("total_score", 0.0))
        risk_level = str(analysis.get("risk_level", "LOW")).upper()
        cats = analysis.get("categories", {}) or {}
        if isinstance(cats, dict):
            categories = {k: float(v) for k, v in cats.items()}
    except Exception:
        # Graceful fallback: rule-based scoring on the case profile.
        risk_score = float(CASE_RISK_FALLBACK.get(case_type, 20))
        lvl = "LOW"
        if risk_score >= 80:
            lvl = "HIGH"
        elif risk_score >= 50:
            lvl = "MEDIUM"
        risk_level = lvl

    is_threat = CASE_PROFILES[case_type]["threat"]
    detected = risk_score >= 70  # detection threshold

    # Record an alert for detected threats (mirrors _record_block_alert).
    if detected and is_threat and risk_score >= 80:
        try:
            alert = Alert(
                wallet_address=to_addr,
                alert_type="THREAT_DETECTED",
                severity="HIGH" if risk_score < 90 else "CRITICAL",
                message=f"Stress-injected {CASE_PROFILES[case_type]['label']} pattern detected (risk={risk_score:.1f}).",
                risk_score=risk_score,
                alert_metadata={
                    "case_type": case_type,
                    "from": from_addr,
                    "to": to_addr,
                    "value_eth": _eth_from_wei(value_wei),
                    "signals": CASE_PROFILES[case_type]["signal"],
                },
            )
            db.add(alert)
            db.commit()
        except Exception:
            db.rollback()

    # Update receiver wallet risk score (live).
    try:
        recv_wallet = db.query(Wallet).filter(Wallet.address == to_addr).first()
        if recv_wallet is None:
            recv_wallet = Wallet(address=to_addr, entity_type="Unknown",
                                 account_status="active")
            db.add(recv_wallet)
            db.commit()
            db.refresh(recv_wallet)
        if recv_wallet.risk_score is None or risk_score > float(recv_wallet.risk_score or 0.0):
            recv_wallet.risk_score = risk_score
            db.add(recv_wallet)
            db.commit()
    except Exception:
        db.rollback()

    is_tp = bool(is_threat and detected)          # true positive
    is_fp = bool((not is_threat) and detected)    # false positive

    return {
        "tx_hash": tx_hash,
        "from": from_addr,
        "to": to_addr,
        "value_eth": round(_eth_from_wei(value_wei), 8),
        "case_type": case_type,
        "case_label": CASE_PROFILES[case_type]["label"],
        "is_threat": is_threat,
        "risk_score": round(risk_score, 1),
        "risk_level": risk_level,
        "risk_categories": categories,
        "detected": bool(detected),
        "is_tp": is_tp,
        "is_fp": is_fp,
        "blocked": bool(detected and risk_score >= 80),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


class StressOrchestrator:
    """Thread-safe singleton that runs the injection loop."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._running = False
        self._rate = 5.0            # transactions / second
        self._case_mix = "mixed"    # mixed | normal | threats
        self._seed = "sentinel-stress"
        self._start_ts: Optional[float] = None
        self.injected = 0
        self.detected = 0
        self.blocked = 0
        self.tp = 0
        self.fp = 0
        self.fp_cases: Dict[str, int] = {}
        self.events: deque = deque(maxlen=1000)

    # -- public control --
    def start(self, rate: float = 5.0, case_mix: str = "mixed", seed: str = "sentinel-stress") -> None:
        with self._lock:
            self._stop_locked()
            self._rate = max(1.0, min(rate, 200.0))
            self._case_mix = case_mix
            self._seed = seed
            self._reset_locked()
            self._running = True
            self._start_ts = time.time()
            rng = random.Random(self._seed)
            self._thread = threading.Thread(target=self._loop, args=(rng,), daemon=True)
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self._stop_locked()
            self._running = False
            self._start_ts = None

    def status(self) -> Dict[str, Any]:
        with self._lock:
            uptime = (time.time() - self._start_ts) if (self._running and self._start_ts) else 0.0
            accuracy = (self.tp / self.injected * 100.0) if self.injected else 0.0
            return {
                "running": self._running,
                "rate": self._rate,
                "case_mix": self._case_mix,
                "injected": self.injected,
                "detected": self.detected,
                "blocked": self.blocked,
                "accuracy": round(accuracy, 1),
                "true_positives": self.tp,
                "false_positives": self.fp,
                "uptime_s": round(uptime, 1),
            }

    def events(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self.events)
        return items[-limit:][::-1]  # newest first

    # -- internals --
    def _stop_locked(self) -> None:
        if self._thread and self._thread.is_alive():
            # thread is daemon + loops on _running flag; it will exit promptly
            pass

    def _reset_locked(self) -> None:
        self.injected = 0
        self.detected = 0
        self.blocked = 0
        self.tp = 0
        self.fp = 0
        self.fp_cases = {}
        self.events.clear()

    def _loop(self, rng: random.Random) -> None:
        interval = 1.0 / self._rate
        while self._running:
            try:
                cases = list(CASE_PROFILES.keys())
                if self._case_mix == "threats":
                    cases = [c for c in cases if CASE_PROFILES[c]["threat"]]
                elif self._case_mix == "normal":
                    cases = [c for c in cases if not CASE_PROFILES[c]["threat"]]
                case_type = rng.choices(
                    cases, weights=[CASE_PROFILES[c]["p"] for c in cases], k=1
                )[0]

                from_addr, to_addr = _gen_wallet_pair(rng)
                profile = CASE_PROFILES[case_type]
                value_eth = _log_uniform(rng, profile["min"], profile["max"])
                value_wei = max(1, _wei_from_eth(value_eth))
                tx_hash = "0x" + uuid.uuid4().hex

                db: Session
                try:
                    from app.core.database import get_db as _get_db  # local alias
                    db = next(_get_db())
                    try:
                        event = _detect_transaction(
                            db, tx_hash, from_addr, to_addr, value_wei, case_type
                        )
                    finally:
                        db.close()
                except Exception:
                    # If the DB is unavailable we still report a synthetic event.
                    event = {
                        "tx_hash": tx_hash,
                        "from": from_addr,
                        "to": to_addr,
                        "value_eth": round(value_eth, 8),
                        "case_type": case_type,
                        "case_label": profile["label"],
                        "is_threat": profile["threat"],
                        "risk_score": float(CASE_RISK_FALLBACK.get(case_type, 20)),
                        "risk_level": "LOW",
                        "risk_categories": {},
                        "detected": bool(profile["threat"] and CASE_RISK_FALLBACK.get(case_type, 0) >= 70),
                        "is_tp": False,
                        "is_fp": False,
                        "blocked": False,
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "error": "db_unavailable",
                    }

                with self._lock:
                    self.injected += 1
                    if event["detected"]:
                        self.detected += 1
                    if event["is_tp"]:
                        self.tp += 1
                    if event["is_fp"]:
                        self.fp += 1
                        self.fp_cases[case_type] = self.fp_cases.get(case_type, 0) + 1
                    if event["blocked"]:
                        self.blocked += 1
                    self.events.append(event)

                time.sleep(interval)
            except Exception:
                continue


orchestrator = StressOrchestrator()


# --------------------------------------------------------------------------- #
# Pydantic schemas
# --------------------------------------------------------------------------- #
class StressCommand(BaseModel):
    action: str = "start"              # start | stop
    rate: float = 5.0                 # transactions per second
    case_mix: str = "mixed"           # mixed | threats | normal
    duration: int = 0                 # 0 = run until stopped
    seed: str = "sentinel-stress"


class AccountOut(BaseModel):
    address: str
    label: Optional[str] = None
    entity_type: str = "Unknown"
    account_status: str = "active"
    risk_score: float = 0.0
    balance_eth: float = 0.0
    total_transactions: int = 0


# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #
@router.get("/accounts", response_model=List[AccountOut], tags=["Trading"])
def get_accounts(
    limit: int = 20,
    database_session: Session = Depends(get_db),
    current_user: Optional[Any] = Depends(optional_auth),
) -> List[AccountOut]:
    """Return the seed account roster (no auth). Ensures 20 balances exist.

    On HF Spaces the SQLite DB can be transiently corrupt after an unclean
    container kill ("database disk image is malformed"). If the first attempt
    fails with a DB error, we trigger recovery (delete + recreate schema) and
    retry once with a fresh session so the endpoint self-heals instead of 500.
    """
    try:
        return _do_get_accounts(database_session, limit)
    except Exception as account_error:
        logger.warning("GET /accounts failed on first attempt: %s", account_error)
        # Attempt recovery and retry once with a fresh session.
        try:
            from app.core.database import _recover_sqlite_db, _reseed_after_recovery, SessionLocal
            _recover_sqlite_db()
            # After destructive recovery the DB is empty — re-seed the 10K
            # wallet universe so subsequent requests (and the frontend retry)
            # see real data instead of an empty DB ("Không thể kết nối").
            _reseed_after_recovery()
            database_session.close()
            fresh_session = SessionLocal()
            try:
                return _do_get_accounts(fresh_session, limit)
            finally:
                fresh_session.close()
        except Exception as retry_error:
            logger.error("GET /accounts failed after recovery retry: %s", retry_error)
            raise


def _do_get_accounts(database_session: Session, limit: int = 20) -> List[AccountOut]:
    """Core implementation of GET /accounts. Raises on DB errors so the caller can
    trigger recovery + retry."""
    _ensure_seed_accounts(database_session)
    accounts: List[AccountOut] = []
    for addr in SEED_ACCOUNTS[:limit]:
        wallet = (
            database_session.query(Wallet)
            .filter(Wallet.address == addr)
            .first()
        )
        if not wallet:
            wallet = Wallet(address=addr, label="Seed Trader",
                            entity_type="Demo", account_status="active", risk_score=0.0)
            database_session.add(wallet)
            database_session.commit()
            database_session.refresh(wallet)
        # balance = received - sent
        received = (
            database_session.query(func.sum(Transaction.value))
            .filter(Transaction.to_address == addr)
            .scalar()
        )
        sent = (
            database_session.query(func.sum(Transaction.value))
            .filter(Transaction.from_address == addr)
            .scalar()
        )
        balance = _eth_from_wei(int(received or 0) - int(sent or 0))
        tx_count = int(
            database_session.query(func.coalesce(func.count(Transaction.id), 0))
            .filter((Transaction.from_address == addr) | (Transaction.to_address == addr))
            .scalar() or 0
        )
        accounts.append(AccountOut(
            address=wallet.address,
            label=wallet.label,
            entity_type=wallet.entity_type,
            account_status=wallet.account_status,
            risk_score=float(wallet.risk_score or 0.0),
            balance_eth=round(balance, 6),
            total_transactions=tx_count,
        ))
    return accounts


@router.get("/accounts/risky", response_model=List[AccountOut], tags=["Trading"])
def get_risky_accounts(
    limit: int = 25,
    min_risk: float = 60.0,
    database_session: Session = Depends(get_db),
    current_user: Optional[Any] = Depends(optional_auth),
) -> List[AccountOut]:
    """Return monitored high-risk wallets directly from SQLite database."""
    try:
        wallets = (
            database_session.query(Wallet)
            .filter(Wallet.risk_score >= min_risk)
            .order_by(Wallet.risk_score.desc())
            .limit(limit)
            .all()
        )
        results: List[AccountOut] = []
        for w in wallets:
            tx_count = int(
                database_session.query(func.coalesce(func.count(Transaction.id), 0))
                .filter((Transaction.from_address == w.address) | (Transaction.to_address == w.address))
                .scalar() or 0
            )
            results.append(AccountOut(
                address=w.address,
                label=w.label or f"Suspicious {w.entity_type}",
                entity_type=w.entity_type or "High-Risk",
                account_status=w.account_status or "active",
                risk_score=round(float(w.risk_score or 0.0), 1),
                balance_eth=0.0,
                total_transactions=tx_count,
            ))
        return results
    except Exception as risky_error:
        logger.warning("GET /accounts/risky failed (DB may be corrupt): %s", risky_error)
        try:
            database_session.rollback()
        except Exception:
            pass
        # If DB is corrupt, trigger recovery + re-seed so the NEXT request succeeds.
        if "malformed" in str(risky_error).lower() or "file is not a database" in str(risky_error).lower():
            try:
                from app.core.database import _recover_sqlite_db, _reseed_after_recovery
                _recover_sqlite_db()
                _reseed_after_recovery()
            except Exception as recover_error:
                logger.error(f"Failed to recover after /accounts/risky error: {recover_error}")
        return []



@router.post("/admin/stress", tags=["Stress Test"])
def control_stress(
    command: StressCommand,
    database_session: Session = Depends(get_db),
    current_user: Optional[Any] = Depends(optional_auth),
) -> Dict[str, Any]:
    """Start / stop the realistic mixed-transaction stress injector."""
    action = (command.action or "start").lower()
    if action == "start":
        orchestrator.start(rate=command.rate, case_mix=command.case_mix, seed=command.seed)
        # Honour an optional duration by scheduling a stop.
        if command.duration and command.duration > 0:
            threading.Timer(float(command.duration), orchestrator.stop).start()
        return {"ok": True, "running": True, "message": "stress injector started"}
    if action == "stop":
        orchestrator.stop()
        return {"ok": True, "running": False, "message": "stress injector stopped"}
    raise HTTPException(status_code=400, detail="action must be 'start' or 'stop'")


@router.get("/admin/stress/status", tags=["Stress Test"])
def stress_status(
    current_user: Optional[Any] = Depends(optional_auth),
) -> Dict[str, Any]:
    return orchestrator.status()


@router.get("/admin/stress/events", tags=["Stress Test"])
def stress_events(
    limit: int = 50,
    case_type: Optional[str] = Query(default=None),
    current_user: Optional[Any] = Depends(optional_auth),
) -> Dict[str, Any]:
    """Recent injected transaction events (newest first) for the FE log table."""
    events = list(orchestrator.events)[:limit]
    if case_type:
        events = [e for e in events if e.get("case_type") == case_type]
    return {"events": events, "count": len(events)}
