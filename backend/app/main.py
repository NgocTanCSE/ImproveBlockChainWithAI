"""FastAPI application for blockchain wallet risk assessment."""

import logging
import os
import re
import secrets
from datetime import datetime, timezone
from io import StringIO
import csv
from typing import Dict, List, Any, Optional
import uuid
import json

from decimal import Decimal

from fastapi import Body, FastAPI, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

class CorrelationIdFilter(logging.Filter):
    def filter(self, record):
        record.correlation_id = getattr(record, 'correlation_id', 'no-id')
        return True

class JsonFormatter(logging.Formatter):
    def format(self, record):
        log_entry = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "module": record.module,
            "function": record.funcName,
            "line": record.lineno,
            "correlation_id": getattr(record, 'correlation_id', 'no-id'),
            "message": record.getMessage(),
        }
        if record.exc_info and record.exc_info[0]:
            log_entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(log_entry)

use_json = os.getenv("LOG_FORMAT", "").lower() == "json"
if use_json:
    _handler = logging.StreamHandler()
    _handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[_handler])
else:
    logging.basicConfig(
        level=logging.INFO,
        format='[%(correlation_id)s] %(asctime)s - %(name)s - %(levelname)s - %(message)s'
    )

logger = logging.getLogger(__name__)
for handler in logging.root.handlers:
    handler.addFilter(CorrelationIdFilter())

from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import func, case

from app import schemas  # noqa: F401  # ensure schemas are imported for OpenAPI generation
from app.core.database import get_db, ensure_schema
from app.models.models import Wallet, Transaction, TokenTransfer, RiskAssessment, Blacklist, Alert, User, BlockedTransfer, UserWarning, AuditLog, FeedbackLabel, TransactionCase, NodeEndpoint, PipelineMetric, FeatureStoreConfig, ModelRegistry, PolicyRule, DiagnosticEvent, MoneyFlowSnapshot, Organization, ExchangeRate
from app.decision_events import list_decision_events, verify_decision_event
from app.scenario_loader import (
    SCENARIO_RE,
    ScenarioError,
    get_scenario,
    list_scenarios,
    load_scenario,
    reset_scenario,
)
from app.transfer_policy import resolve_transfer_policy
from app.services.persistence import persist_transactions
from app.admin_diagnostics import (
    diagnostic_logger,
    log_diagnostic,
    get_system_status,
    get_seed_data_counts,
    DiagnosticLogType,
)
from app.utils.api_response import api_success, api_error
from app.audit import append_audit, verify_audit_chain
from app.wallet_intelligence import (
    router as wallet_intel_router,
    scan_wallet as run_wallet_scan,
)


# --- DB Transaction Helper (DB-led only) ---
def _fetch_db_transactions(database_session: Session, wallet_address: str,
                           chain: str = "ethereum", max_count: int = 100) -> List[Dict[str, Any]]:
    """Fetch transaction history from the database for a given wallet address.

    Returns transactions in the same dict format previously produced by
    fetch_wallet_history() so downstream AI analysis code requires no changes.
    """
    from app.models.models import Transaction as Tx
    txs = (
        database_session.query(Tx)
        .filter(
            ((Tx.from_address == wallet_address) | (Tx.to_address == wallet_address)) &
            (Tx.chain_id == chain)
        )
        .order_by(Tx.timestamp.desc().nullslast(), Tx.created_at.desc())
        .limit(max_count)
        .all()
    )
    result = []
    for tx in txs:
        result.append({
            "tx_hash": tx.tx_hash,
            "from_address": tx.from_address,
            "to_address": tx.to_address,
            "value": int(tx.value or 0),
            "block_number": tx.block_number,
            "timestamp": tx.timestamp,
            "category": "external",
            "chain": tx.chain_id or "ethereum",
        })
    return result


# --- Pydantic Request Schemas ---

class ProtectedTransferRequest(BaseModel):
    from_wallet_id: str = ""
    to_wallet_id: str = ""
    to_address: str = ""
    amount_eth: float = 0
    confirm_risk: bool = False
    chain: str = "ethereum"
    asset: str = "ETH"

class SendEthRequest(BaseModel):
    sender: str = ""
    receiver: str = ""
    amount: float = 0

class UpdateWalletStatusRequest(BaseModel):
    status: str = ""
    reason: str = ""
    admin_id: str = "system"


class WalletCreateRequest(BaseModel):
    address: str = ""
    label: Optional[str] = None
    entity_type: str = "Unknown"
    risk_score: float = 0.0
    risk_category: Optional[str] = None
    account_status: str = "active"
    is_blacklisted: bool = False
    notes: Optional[str] = None
    scenario_id: Optional[str] = None


class WalletUpdateRequest(BaseModel):
    label: Optional[str] = None
    entity_type: Optional[str] = None
    risk_score: Optional[float] = None
    risk_category: Optional[str] = None
    account_status: Optional[str] = None
    is_blacklisted: Optional[bool] = None
    notes: Optional[str] = None
    scenario_id: Optional[str] = None

class SubmitFeedbackRequest(BaseModel):
    wallet_address: str = ""
    admin_label: str = ""
    admin_category: Optional[str] = None
    admin_notes: Optional[str] = None
    admin_username: str = "anonymous"

class SendWithWarningRequest(BaseModel):
    sender: str = ""
    receiver: str = ""
    amount: float = 0
    force_proceed: bool = False

class BatchTransferItem(BaseModel):
    from_address: str = ""
    to_address: str = ""
    amount_eth: float = 0

class BatchTransferRequest(BaseModel):
    transfers: List[BatchTransferItem] = []

class ExchangeEstimateRequest(BaseModel):
    from_currency: str = "ETH"
    to_currency: str = "USD"
    amount: float = 0


def _get_or_create_wallet(database_session: Session, address: str) -> Wallet:
    wallet = database_session.query(Wallet).filter(Wallet.address == address).first()
    if not wallet:
        wallet = Wallet(address=address)
        database_session.add(wallet)
        database_session.commit()
        database_session.refresh(wallet)

    return wallet


def _wei_from_eth(amount_eth: float) -> int:
    return int(round(amount_eth * 10**18))


def _eth_from_wei(amount_wei: int) -> float:
    return float(amount_wei) / 10**18


def _execute_single_transfer(
    database_session: Session,
    from_addr: str,
    to_addr: str,
    amount_eth: float,
    *,
    screen: bool = True,
) -> Dict[str, Any]:
    """Persist a simulated ledger transfer.

    Screening (blacklist / cached risk / alert risk) and the balance check run
    before any row is written so a rejected item leaves no transaction behind.
    Callers that already screened (batch pre-flight) pass ``screen=False``.
    """
    amount_wei = _wei_from_eth(amount_eth)
    sender_wallet = _get_or_create_wallet(database_session, from_addr)
    receiver_wallet = _get_or_create_wallet(database_session, to_addr)

    if screen:
        screen_transfer(database_session, from_addr, to_addr, amount_eth)
        _ensure_sufficient_balance(database_session, from_addr, amount_wei)

    tx_hash = "0x" + uuid.uuid4().hex
    tx = Transaction(
        tx_hash=tx_hash, from_address=from_addr, to_address=to_addr,
        value=amount_wei, block_number=0, timestamp=datetime.now(timezone.utc),
        status=1
    )
    database_session.add(tx)
    sender_wallet.total_value_sent = int(sender_wallet.total_value_sent or 0) + amount_wei
    sender_wallet.total_transactions = int(sender_wallet.total_transactions or 0) + 1
    sender_wallet.last_activity_at = datetime.now(timezone.utc)
    receiver_wallet.total_value_received = int(receiver_wallet.total_value_received or 0) + amount_wei
    receiver_wallet.total_transactions = int(receiver_wallet.total_transactions or 0) + 1
    receiver_wallet.last_activity_at = datetime.now(timezone.utc)
    database_session.commit()
    return {"tx_hash": tx_hash, "from": from_addr, "to": to_addr, "amount_eth": amount_eth}


def _normalize_chain_name(chain: str) -> str:
    """Normalize chain alias to canonical name (ethereum or bsc)."""
    chain = (chain or "").lower().strip()

    # An omitted/blank `chain` query param means "use the default chain"
    # (the dashboard calls `/statistics/dashboard?chain=`).
    if not chain or chain in ["ethereum", "eth", "1"]:
        return "ethereum"
    elif chain in ["bsc", "binance", "bnb", "56"]:
        return "bsc"
    else:
        raise HTTPException(status_code=400, detail=f"Invalid chain: {chain}. Supported: ethereum, eth, 1, bsc, bnb, binance, 56")


def _validate_ethereum_address(address: str) -> str:
    normalized = address.lower().strip()
    if not re.match(r"^0x[a-f0-9]{40}$", normalized):
        raise HTTPException(status_code=400, detail="Invalid wallet address: must be 0x + 40 hex characters")
    return normalized


def _validate_transaction_hash(tx_hash: str) -> str:
    normalized = tx_hash.lower().strip()
    if not re.match(r"^0x[a-f0-9]{64}$", normalized):
        raise HTTPException(status_code=400, detail="Invalid transaction hash: must be 0x + 64 hex characters")
    return normalized


def _read_wallet_risk(database_session: Session, wallet_address: str) -> float:
    """Rule-based wallet risk score for a receiver.

    Blacklisted wallets -> 100. Otherwise the higher of the latest scan score and
    durable external intelligence (``intel_risk_score``, seeded by scenarios,
    imports or an analyst override). A re-scan that finds a quiet window must not
    downgrade a standing verdict that screening already depends on.
    A missing wallet is legitimate "no data" and returns 0; a query failure is a
    service failure and raises 503 so callers refuse the transfer instead of
    treating an outage as low risk (fail-closed).
    """
    from sqlalchemy.exc import SQLAlchemyError

    try:
        blacklist = database_session.query(Blacklist).filter(
            Blacklist.address == wallet_address
        ).first()
        if blacklist:
            return 100.0
        wallet = database_session.query(Wallet).filter(
            Wallet.address == wallet_address
        ).first()
        if wallet is None:
            return 0.0
        return max(
            float(wallet.risk_score or 0),
            float(wallet.intel_risk_score or 0),
        )
    except SQLAlchemyError as error:
        logger.error("Risk lookup failed for %s: %s", wallet_address, error)
        raise HTTPException(status_code=503, detail="Risk service unavailable") from error


def _ensure_sufficient_balance(database_session: Session, sender: str, amount_wei: int) -> int:
    """Return the sender's pre-transfer balance or raise 400 when too low."""
    received = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.to_address == sender)
        .scalar()
    )
    sent = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.from_address == sender)
        .scalar()
    )
    balance = int(received or 0) - int(sent or 0)
    if balance < amount_wei:
        raise HTTPException(status_code=400, detail="Insufficient balance")
    return balance


def _resolve_transfer_policy(
    database_session: Session,
) -> tuple[Optional[PolicyRule], float, bool, bool, str]:
    """Compatibility tuple used by the screening code below."""
    policy = resolve_transfer_policy(database_session)
    return (
        policy.rule,
        policy.threshold,
        policy.block_blacklisted,
        policy.block_suspended,
        policy.version,
    )


def screen_verdict(
    database_session: Session,
    sender: str,
    receiver: str,
    amount_eth: float,
    *,
    record_blocked: bool = True,
) -> Dict[str, Any]:
    """Shared AML verdict for every transfer entry point.

    The same answer feeds all four routes, so a rule that blocks ``/send`` also
    blocks ``/transfers/batch``, ``/send-with-warning`` and
    ``/transfer/protected``. Checks, in order: active policy rule, active
    blacklist (when the policy enables it), most severe alert risk, persisted
    wallet risk, and a frozen/suspended receiver (when enabled). A database
    failure propagates as 503 from ``_read_wallet_risk`` - never as an allow.

    Returns a plain dict instead of raising so callers keep their own response
    shape (``/transfer/protected`` answers with a body, ``/send`` with a status
    code); ``screen_transfer`` is the thin wrapper that raises for the callers
    which want exceptions.
    """
    policy_rule, threshold, block_blacklisted, block_suspended, policy_version = (
        _resolve_transfer_policy(database_session)
    )
    blacklist_record = (
        database_session.query(Blacklist)
        .filter(Blacklist.address == receiver, Blacklist.is_active.is_(True))
        .first()
    )
    latest_alert = (
        database_session.query(Alert)
        .filter(Alert.wallet_address == receiver)
        .order_by(Alert.detected_at.desc())
        .first()
    )
    # Take the most severe recent risk, not the most recent row: a blocked-attempt
    # alert is logged with risk_score=None and would otherwise mask a real 95.
    alert_risk = (
        database_session.query(func.coalesce(func.max(Alert.risk_score), 0.0))
        .filter(Alert.wallet_address == receiver)
        .scalar()
        or 0.0
    )
    alert_risk = float(alert_risk)
    if latest_alert is not None and float(latest_alert.risk_score or 0.0) > alert_risk:
        alert_risk = float(latest_alert.risk_score or 0.0)
    cached_wallet = (
        database_session.query(Wallet).filter(Wallet.address == receiver).one_or_none()
    )
    cached_risk = float(cached_wallet.risk_score or 0.0) if cached_wallet else 0.0
    account_status = (cached_wallet.account_status if cached_wallet else None) or "unknown"

    live_risk = _read_wallet_risk(database_session, receiver)
    receiver_risk = max(cached_risk, alert_risk, live_risk)
    if blacklist_record and block_blacklisted:
        receiver_risk = 100.0

    warning_count = (
        database_session.query(UserWarning)
        .filter(UserWarning.wallet_address == sender)
        .count()
    )

    block_reason = None
    if blacklist_record and block_blacklisted:
        block_reason = "blacklisted"
    elif account_status in ("frozen", "suspended") and block_suspended:
        block_reason = f"account status={account_status}"
    elif alert_risk >= threshold:
        block_reason = f"alert risk={alert_risk}"
    elif cached_risk >= threshold:
        block_reason = f"cached risk={cached_risk}"
    elif receiver_risk >= threshold:
        block_reason = f"risk={receiver_risk}"

    if block_reason is not None and record_blocked:
        database_session.add(
            BlockedTransfer(
                sender_address=sender,
                receiver_address=receiver,
                amount=_wei_from_eth(amount_eth),
                amount_eth=Decimal(str(amount_eth)),
                risk_score=receiver_risk,
                block_reason="high_risk_receiver",
                user_warning_count=warning_count,
            )
        )
        database_session.commit()

    return {
        "action": "block" if block_reason else ("warning" if receiver_risk >= 50 else "ok"),
        "risk": float(receiver_risk),
        "reason": block_reason,
        "blacklisted": bool(blacklist_record),
        "account_status": account_status,
        "warning_count": int(warning_count),
        "threshold": threshold,
        "policy_rule": policy_rule.rule_name if policy_rule is not None else None,
        "policy_version": policy_version,
    }


def screen_transfer(
    database_session: Session,
    sender: str,
    receiver: str,
    amount_eth: float,
    *,
    record_blocked: bool = True,
) -> tuple[float, bool]:
    """``screen_verdict`` for callers that want exceptions on a blocked transfer.

    Returns ``(receiver_risk, risk_at_or_above_policy_threshold)`` when allowed
    and raises ``HTTPException(403)`` when blocked. A DB failure raises 503.
    """
    verdict = screen_verdict(
        database_session, sender, receiver, amount_eth, record_blocked=record_blocked
    )
    receiver_risk = verdict["risk"]
    if verdict["action"] == "block":
        raise HTTPException(
            status_code=403,
            detail=f"Receiver blocked ({verdict['reason']})",
        )
    return receiver_risk, receiver_risk >= float(verdict["threshold"])


def _ensure_service_user(session) -> None:
    """Create/refresh the console service account from the environment.

    The browser no longer logs in; the axum tier authenticates as this service
    identity. Credentials stay in the environment, never in the web bundle.
    Idempotent: updates the password hash when the configured secret changes.
    """
    username = (os.getenv("SERVICE_USERNAME") or "").strip().lower()
    password = os.getenv("SERVICE_PASSWORD") or ""
    if not username or not password:
        return
    from app.auth import get_password_hash, verify_password
    from app.models.models import User as UserModel

    user = session.query(UserModel).filter(UserModel.username == username).first()
    if user is None:
        user = UserModel(
            username=username,
            email=f"{username}@sentinel.local",
            password_hash=get_password_hash(password),
            role="admin",
            is_active=True,
        )
        session.add(user)
    elif not verify_password(password, user.password_hash):
        user.password_hash = get_password_hash(password)
    else:
        return
    session.commit()


def _initialize_database() -> None:
    try:
        ensure_schema()
    except Exception as error:
        logger.warning(f"Database schema initialization skipped or failed: {error}")

    try:
        from app.core.database import SessionLocal
        from app.models.models import User
        session = SessionLocal()
        try:
            # Always (re)seed demo compliance data — idempotent and independent of
            # the 10K wallet seed (which only runs on a fully empty DB). HF Spaces
            # has no live TX / ML model, so policy_rules + transactions stay empty
            # and the Compliance / Security boards render "No matching ...".
            from seed_10k_universe import seed_policy_rules, seed_investigation_cases
            seed_policy_rules(session)
            seed_investigation_cases(session)

            _ensure_service_user(session)

            user_count = session.query(User).count()
            if user_count == 0:
                logger.info("Database is empty; running 10K wallet universe seed...")
                try:
                    from seed_10k_universe import seed_universe
                    seed_universe()
                    logger.info("10K wallet universe seed data inserted")
                except Exception as seed_err:
                    logger.warning(f"10K universe seed skipped: {seed_err}")
            else:
                logger.info(f"Database has {user_count} users; skipping seed")
        finally:
            session.close()
    except Exception as seed_error:
        logger.warning(f"Auto-seed failed (non-critical): {seed_error}")

_initialize_database()

_sentry_dsn = os.getenv("SENTRY_DSN", "")
if _sentry_dsn:
    try:
        import sentry_sdk
        sentry_sdk.init(dsn=_sentry_dsn, traces_sample_rate=0.1)
        logger.info("Sentry SDK initialized")
    except Exception as e:
        logger.warning(f"Sentry SDK init failed: {e}")

import threading

def _refresh_high_risk_wallets_loop():
    import time
    while True:
        time.sleep(300)
        try:
            from app.core.database import engine
            from sqlalchemy import text
            with engine.connect() as conn:
                exists = conn.execute(
                    text("SELECT to_regclass('public.high_risk_wallets')")
                ).scalar()
                if exists is None:
                    return
                conn.execute(text("REFRESH MATERIALIZED VIEW CONCURRENTLY high_risk_wallets"))
                conn.commit()
            logger.info("Refreshed high_risk_wallets materialized view")
        except Exception as e:
            logger.warning(f"Failed to refresh high_risk_wallets: {e}")

try:
    _mv_thread = threading.Thread(target=_refresh_high_risk_wallets_loop, daemon=True)
    _mv_thread.start()
except Exception as e:
    logger.warning(f"Could not start materialized view refresh thread: {e}")

app = FastAPI(
    title="Blockchain Risk Assessment API",
    version="3.0.0",
    description="Financial risk analysis for Ethereum wallets (database-sourced data)"
)

# Rate limiting setup
_disable_limiter = os.environ.get("DISABLE_RATE_LIMIT", "").lower() in ("1", "true", "yes")
if _disable_limiter:
    limiter = Limiter(key_func=get_remote_address, default_limits=["1000000/minute"])
else:
    limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# Prometheus metrics
try:
    from prometheus_fastapi_instrumentator import Instrumentator
    Instrumentator().instrument(app).expose(app, endpoint="/metrics")
    logger.info("Prometheus metrics exposed at /metrics")
except Exception as e:
    logger.warning(f"Prometheus instrumentation failed: {e}")

@app.middleware("http")
async def add_correlation_id(request: Request, call_next):
    correlation_id = request.headers.get("x-correlation-id") or f"internal-{uuid.uuid4()}"
    request.state.correlation_id = correlation_id
    response = await call_next(request)
    response.headers["x-correlation-id"] = correlation_id
    return response

@app.middleware("http")
async def log_requests(request: Request, call_next):
    start_time = datetime.now()
    response = await call_next(request)
    duration = (datetime.now() - start_time).total_seconds() * 1000
    logger.info(f"[{getattr(request.state, 'correlation_id', 'no-id')}] {request.method} {request.url.path} {response.status_code} - {duration:.2f}ms")
    return response

# Add CORS middleware; use explicit origins in production.
raw_cors_origins = os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000")
cors_allowed_origins = [item.strip() for item in raw_cors_origins.split(",") if item.strip()]
if not cors_allowed_origins:
    cors_allowed_origins = ["http://localhost:3000"]

cors_allow_credentials = "*" not in cors_allowed_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allowed_origins,
    allow_credentials=cors_allow_credentials,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Requested-With"],
)

# ---------------------------------------------------------------------------
# Security Headers
# ---------------------------------------------------------------------------
@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

# ---------------------------------------------------------------------------
# CSRF Protection – only enforced when cookie auth is used without Bearer
# ---------------------------------------------------------------------------
@app.middleware("http")
async def csrf_protection(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        exempt = ("/auth/login", "/auth/register", "/auth/csrf-token")
        if not any(request.url.path.startswith(p) for p in exempt):
            auth_header = request.headers.get("Authorization", "")
            csrf_cookie = request.cookies.get("auth_token")
            if csrf_cookie and not auth_header.startswith("Bearer "):
                csrf_header = request.headers.get("X-CSRF-Token", "")
                if not csrf_header or not verify_csrf_token(csrf_header):
                    log_diagnostic(
                        DiagnosticLogType.API_ERROR,
                        f"CSRF rejection on {request.method} {request.url.path}",
                        status_code=403,
                        endpoint=str(request.url.path),
                    )
                    return JSONResponse(
                        status_code=status.HTTP_403_FORBIDDEN,
                        content={"detail": "CSRF token missing or invalid"},
                    )
    response = await call_next(request)
    return response

# ---------------------------------------------------------------------------
# Global exception handlers – standardise all error responses
# ---------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    log_diagnostic(
        DiagnosticLogType.API_ERROR,
        f"HTTP {exc.status_code}: {exc.detail}",
        status_code=exc.status_code,
        endpoint=str(request.url.path),
    )
    body = api_error(
        message=exc.detail if isinstance(exc.detail, str) else exc.detail.get("reason") or exc.detail.get("detail") or str(exc.detail),
        code=f"HTTP_{exc.status_code}",
        details=exc.detail if isinstance(exc.detail, dict) else {"path": request.url.path, "method": request.method},
    )
    return JSONResponse(status_code=exc.status_code, content=body, headers=getattr(exc, "headers", None))


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception(f"Unhandled exception on {request.method} {request.url.path}: {exc}")
    log_diagnostic(
        DiagnosticLogType.ERROR,
        f"Unhandled exception: {type(exc).__name__}: {exc}",
        status_code=500,
        endpoint=str(request.url.path),
    )
    body = api_error(
        message="Internal server error",
        code="INTERNAL_ERROR",
        details={"path": request.url.path, "method": request.method, "type": type(exc).__name__},
    )
    return JSONResponse(status_code=500, content=body)

# Mount authentication router
from app.auth import router as auth_router, optional_auth, require_admin, admin_or_analyst, require_csrf, verify_csrf_token
app.include_router(auth_router)

# Mount case-management router
from app.case_management import router as case_router
app.include_router(case_router)
app.include_router(case_router, prefix="/api")

# Mount Phase 3 governance router.
# The reporting cockpit fetches `/api/ops/compliance/...` (same /api/ops prefix
# the AI routes already use at `/api/ops/ai/...`). Mounting phase3 under /api/ops
# as well fixes the 404 that left the Compliance rulebook empty ("No matching
# policies found"). The plain /api mount is kept for any direct callers.
from app.phase3_governance import router as phase3_governance_router
app.include_router(phase3_governance_router)
app.include_router(phase3_governance_router, prefix="/api")
app.include_router(phase3_governance_router, prefix="/api/ops")

# Mount Phase 4 reporting router (same /api/ops requirement: the dashboard calls
# `/api/ops/compliance/reporting/...`).
from app.phase4_reporting import router as phase4_reporting_router
app.include_router(phase4_reporting_router)
app.include_router(phase4_reporting_router, prefix="/api")
app.include_router(phase4_reporting_router, prefix="/api/ops")

# Mount on-chain trace router (drives the /tress site's on-chain injection)
from app.trace_onchain import router as trace_router
app.include_router(trace_router)

# Mount assistant + user-feedback router (consumed by the frontend assistant
# widget and feedback form; restored after the routes were lost).
from app.assistant_feedback import (
    ops_router as model_ops_router,
    router as assistant_feedback_router,
)
app.include_router(assistant_feedback_router)
# Manual retrain trigger for the gated feedback loop; mounted at the root and
# under /api like the other /ops routers.
app.include_router(model_ops_router)
app.include_router(model_ops_router, prefix="/api")

# Mount wallet-intelligence router (AI risk scan + multi-hop network graph).
# Mounted at the root and under /api, matching the other routers.
app.include_router(wallet_intel_router)
app.include_router(wallet_intel_router, prefix="/api")


@app.get("/", tags=["Health"])
def health_check() -> Dict[str, str]:
    """API health check endpoint."""
    return {"status": "operational", "service": "Blockchain Risk Assessment API v3.0"}


@app.get("/health", tags=["Health"])
def health_alias() -> Dict[str, str]:
    """Probe-friendly alias.

    The container healthcheck, load balancers and orchestrators all probe
    `/health`, which used to 404 every 30s and fill the logs with noise. Same
    payload as `/`; the web tier keeps its own `/healthz`.
    """
    return health_check()

@app.get("/version", tags=["Info"])
def get_version() -> Dict[str, str]:
    """Return service version."""
    return {"service": "Financial Risk Analysis API", "version": os.getenv("APP_VERSION", "1.0")}



# ============================================================================
# ADMIN DIAGNOSTICS ENDPOINTS
# ============================================================================

@app.get("/admin/diagnostics/status", tags=["Admin Diagnostics"])
def get_diagnostics_status(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Get comprehensive system status for admin dashboard."""
    try:
        status = get_system_status(database_session)
        log_diagnostic(
            DiagnosticLogType.INFO,
            "Admin diagnostics status checked",
            status_code=200,
            endpoint="/admin/diagnostics/status"
        )
        return api_success(data=status, message="Diagnostics status fetched", legacy=status)
    except Exception as e:
        logger.exception(f"Failed to get diagnostics status: {e}")
        log_diagnostic(
            DiagnosticLogType.ERROR,
            f"Diagnostics status failed: {str(e)}",
            status_code=500,
            endpoint="/admin/diagnostics/status"
        )
        fallback = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "error": str(e),
            "database": {"health": {"status": "error", "error": str(e)}},
            "seed_data": {},
            "endpoints": {},
            "recent_errors": [],
        }
        return api_error(message="Failed to get diagnostics status", code="DIAGNOSTICS_STATUS_FAILED", details={"error": str(e)}, legacy=fallback)


class DiagnosticLogCreatePayload(BaseModel):
    log_type: str
    message: str
    details: Dict[str, Any] | None = None
    status_code: int | None = None
    endpoint: str | None = None


class DiagnosticLogArchivePayload(BaseModel):
    archived: bool = True


class DiagnosticLogDeletePayload(BaseModel):
    hard_delete: bool = False


class DiagnosticLogBulkArchivePayload(BaseModel):
    archived: bool = True
    log_type: str | None = None
    search: str | None = None
    endpoint: str | None = None
    min_status_code: int | None = None
    include_archived: bool = False
    max_rows: int = 500


def _parse_diagnostic_uuid(raw_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(raw_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid diagnostic log id") from exc


@app.get("/admin/diagnostics/logs", tags=["Admin Diagnostics"])
def get_diagnostics_logs(
    admin: User = Depends(require_admin),
    limit: int = 50,
    log_type: str = None,
    endpoint: str | None = None,
    min_status_code: int | None = None,
    include_archived: bool = False,
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Get recent diagnostic logs.

    The database is the source of truth. The in-memory ring buffer is used only
    when the DB query fails, and rows are then tagged ``source="memory-fallback"``
    so callers can tell durable evidence from an ephemeral copy.
    """
    limit = max(1, min(int(limit or 50), 1000))
    try:
        query = database_session.query(DiagnosticEvent)
        if not include_archived:
            query = query.filter(DiagnosticEvent.is_archived.is_(False))

        if log_type:
            query = query.filter(DiagnosticEvent.log_type == log_type)
        if endpoint:
            query = query.filter(DiagnosticEvent.endpoint.ilike(f"%{endpoint.strip()}%"))
        if min_status_code is not None:
            query = query.filter(DiagnosticEvent.status_code.isnot(None), DiagnosticEvent.status_code >= int(min_status_code))

        rows = query.order_by(DiagnosticEvent.timestamp.desc()).limit(limit).all()
        logs = [
            {
                "id": str(row.id),
                "timestamp": row.timestamp.isoformat() if row.timestamp else None,
                "log_type": row.log_type,
                "type": row.log_type,
                "message": row.message,
                "details": row.details or {},
                "status_code": row.status_code,
                "endpoint": row.endpoint,
                "source": row.source,
                "is_archived": bool(row.is_archived),
                "archived_at": row.archived_at.isoformat() if row.archived_at else None,
            }
            for row in rows
        ]
        response = {
            "count": len(logs),
            "logs": logs,
            "source": "database",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        return api_success(data=response, message="Diagnostics logs fetched", legacy=response)
    except Exception as db_error:
        logger.warning("Diagnostics DB read failed, using memory fallback: %s", db_error)
        try:
            database_session.rollback()
        except Exception:
            pass
        memory_rows = diagnostic_logger.get_recent_logs(limit=limit, log_type=log_type)
        logs = [
            {
                "id": None,
                "timestamp": row.get("timestamp"),
                "log_type": row.get("log_type"),
                "type": row.get("type"),
                "message": row.get("message"),
                "details": row.get("details") or {},
                "status_code": row.get("status_code"),
                "endpoint": row.get("endpoint"),
                "source": "memory-fallback",
                "is_archived": False,
                "archived_at": None,
            }
            for row in memory_rows
        ]
        response = {
            "count": len(logs),
            "logs": logs,
            "source": "memory-fallback",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        return api_success(data=response, message="Diagnostics logs fetched from memory fallback", legacy=response)


@app.post("/admin/diagnostics/logs", tags=["Admin Diagnostics"])
def create_diagnostics_log(payload: DiagnosticLogCreatePayload, admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    event = DiagnosticEvent(
        log_type=payload.log_type.strip().lower(),
        message=payload.message,
        details=payload.details or {},
        status_code=payload.status_code,
        endpoint=payload.endpoint,
        source="admin",
    )
    database_session.add(event)
    database_session.commit()
    database_session.refresh(event)

    response = {
        "id": str(event.id),
        "log_type": event.log_type,
        "message": event.message,
        "timestamp": event.timestamp.isoformat() if event.timestamp else None,
    }
    return api_success(data=response, message="Diagnostic log created", legacy=response)


@app.patch("/admin/diagnostics/logs/{log_id}/archive", tags=["Admin Diagnostics"])
def archive_diagnostics_log(log_id: str, payload: DiagnosticLogArchivePayload, admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    event_id = _parse_diagnostic_uuid(log_id)
    event = database_session.query(DiagnosticEvent).filter(DiagnosticEvent.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Diagnostic log not found")

    event.is_archived = bool(payload.archived)
    event.archived_at = datetime.now(timezone.utc) if payload.archived else None
    database_session.commit()

    response = {
        "id": str(event.id),
        "is_archived": bool(event.is_archived),
        "archived_at": event.archived_at.isoformat() if event.archived_at else None,
    }
    return api_success(data=response, message="Diagnostic log archive status updated", legacy=response)


@app.post("/admin/diagnostics/logs/archive", tags=["Admin Diagnostics"])
def archive_diagnostics_logs(payload: DiagnosticLogBulkArchivePayload, admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    max_rows = max(1, min(int(payload.max_rows or 500), 5000))
    query = database_session.query(DiagnosticEvent)

    if not payload.include_archived:
        query = query.filter(DiagnosticEvent.is_archived.is_(False))
    if payload.log_type:
        query = query.filter(DiagnosticEvent.log_type == payload.log_type.strip().lower())
    if payload.endpoint:
        query = query.filter(DiagnosticEvent.endpoint.ilike(f"%{payload.endpoint.strip()}%"))
    if payload.search:
        search_term = f"%{payload.search.strip()}%"
        query = query.filter((DiagnosticEvent.message.ilike(search_term)) | (DiagnosticEvent.endpoint.ilike(search_term)))
    if payload.min_status_code is not None:
        query = query.filter(DiagnosticEvent.status_code.isnot(None), DiagnosticEvent.status_code >= int(payload.min_status_code))

    rows = query.order_by(DiagnosticEvent.timestamp.desc()).limit(max_rows).all()
    archive_state = bool(payload.archived)
    archive_time = datetime.now(timezone.utc) if archive_state else None

    archived_ids: List[str] = []
    for item in rows:
        item.is_archived = archive_state
        item.archived_at = archive_time
        archived_ids.append(str(item.id))

    database_session.commit()

    response = {
        "archived": archive_state,
        "matched": len(rows),
        "archived_ids": archived_ids,
    }
    return api_success(data=response, message="Diagnostics logs archive operation completed", legacy=response)


@app.delete("/admin/diagnostics/logs/{log_id}", tags=["Admin Diagnostics"])
def delete_diagnostics_log(
    log_id: str,
    payload: Optional[DiagnosticLogDeletePayload] = Body(default=None),
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Soft-archive one diagnostic log. Hard deletion is refused.

    Diagnostic events are forensic evidence; a normal admin action archives them
    (``is_archived=true`` plus ``archived_at``) and they stay queryable with
    ``include_archived=true``. ``{"hard_delete": true}`` returns 403.
    """
    body = payload or DiagnosticLogDeletePayload()
    if body.hard_delete:
        raise HTTPException(
            status_code=403,
            detail="Hard deletion of diagnostic evidence is not permitted; archive instead",
        )

    event_id = _parse_diagnostic_uuid(log_id)
    event = database_session.query(DiagnosticEvent).filter(DiagnosticEvent.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Diagnostic log not found")

    event.is_archived = True
    event.archived_at = datetime.now(timezone.utc)
    append_audit(
        database_session,
        action_type="DIAGNOSTIC_LOG_ARCHIVE",
        entity_type="diagnostic_event",
        entity_id=event.id,
        actor=admin,
        details={"log_id": str(event.id), "mode": "soft-archive"},
    )
    database_session.commit()

    response = {
        "id": log_id,
        "deleted": False,
        "is_archived": True,
        "archived_at": event.archived_at.isoformat() if event.archived_at else None,
    }
    return api_success(data=response, message="Diagnostic log archived", legacy=response)


@app.get("/admin/diagnostics/logs/export", tags=["Admin Diagnostics"])
def export_diagnostics_logs(
    date: str | None = Query(default=None, description="YYYY-MM-DD in UTC"),
    include_archived: bool = False,
    database_session: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> Dict[str, Any]:
    query = database_session.query(DiagnosticEvent)
    if not include_archived:
        query = query.filter(DiagnosticEvent.is_archived.is_(False))

    selected_date = None
    if date:
        try:
            selected_date = datetime.strptime(date, "%Y-%m-%d").date()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD") from exc

    rows = query.order_by(DiagnosticEvent.timestamp.desc()).limit(5000).all()
    if selected_date is not None:
        rows = [item for item in rows if item.timestamp and item.timestamp.date() == selected_date]

    csv_buffer = StringIO()
    writer = csv.DictWriter(csv_buffer, fieldnames=["id", "timestamp", "log_type", "message", "status_code", "endpoint", "source", "is_archived"])
    writer.writeheader()
    export_rows = []
    for row in rows:
        row_data = {
            "id": str(row.id),
            "timestamp": row.timestamp.isoformat() if row.timestamp else None,
            "log_type": row.log_type,
            "message": row.message,
            "status_code": row.status_code,
            "endpoint": row.endpoint,
            "source": row.source,
            "is_archived": bool(row.is_archived),
        }
        writer.writerow(row_data)
        export_rows.append(row_data)

    filename_date = selected_date.isoformat() if selected_date else datetime.now(timezone.utc).strftime("%Y-%m-%d")
    response = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "date": filename_date,
        "count": len(export_rows),
        "filename": f"diagnostics_logs_{filename_date}.csv",
        "rows": export_rows,
        "csv": csv_buffer.getvalue(),
    }
    return api_success(data=response, message="Diagnostics export generated", legacy=response)


@app.get("/admin/diagnostics/endpoint-stats", tags=["Admin Diagnostics"])
def get_endpoint_statistics(admin: User = Depends(require_admin)) -> Dict[str, Any]:
    """Get API endpoint statistics and health."""
    log_diagnostic(
        DiagnosticLogType.API_CALL,
        "Endpoint statistics requested",
        status_code=200,
        endpoint="/admin/diagnostics/endpoint-stats"
    )
    stats = diagnostic_logger.get_endpoint_stats()
    response = {
        "endpoints": stats,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    return api_success(data=response, message="Endpoint statistics fetched", legacy=response)


@app.get("/admin/diagnostics/seed-data", tags=["Admin Diagnostics"])
def get_seed_data_status(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Get seed data counts for all tables."""
    try:
        counts = get_seed_data_counts(database_session)
        log_diagnostic(
            DiagnosticLogType.SEED_DATA,
            "Seed data status checked",
            details=counts,
            status_code=200,
            endpoint="/admin/diagnostics/seed-data"
        )
        response = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "counts": counts,
        }
        return api_success(data=response, message="Seed data status fetched", legacy=response)
    except Exception as e:
        logger.exception(f"Failed to get seed data counts: {e}")
        log_diagnostic(
            DiagnosticLogType.ERROR,
            f"Seed data check failed: {str(e)}",
            status_code=500,
            endpoint="/admin/diagnostics/seed-data"
        )
        fallback = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "error": str(e),
            "counts": {},
        }
        return api_error(message="Failed to fetch seed data status", code="SEED_STATUS_FAILED", details={"error": str(e)}, legacy=fallback)


@app.delete("/admin/diagnostics/logs", tags=["Admin Diagnostics"])
def clear_diagnostics_logs(
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
    hard_delete: bool = False,
    log_type: str | None = None,
    endpoint: str | None = None,
) -> Dict[str, Any]:
    """Archive diagnostic logs instead of deleting them.

    Diagnostic events are forensic evidence, so this bulk operation is a soft
    archive: ``is_archived=true`` and ``archived_at=now()`` on every row (or on
    the rows matching ``log_type``/``endpoint`` when supplied). Rows are never
    removed from the table; they stay reachable with ``include_archived=true``.
    Only the process-local ring buffer is cleared, which is an ephemeral cache of
    the same events, not the source of truth.

    ``hard_delete=true`` is refused with 403: there is no hard-delete path for
    audit evidence through the normal admin API.
    """
    if hard_delete:
        raise HTTPException(
            status_code=403,
            detail="hard delete of audit evidence is not permitted",
        )

    now = datetime.now(timezone.utc)
    query = database_session.query(DiagnosticEvent).filter(DiagnosticEvent.is_archived.is_(False))
    if log_type:
        query = query.filter(DiagnosticEvent.log_type == log_type.strip().lower())
    if endpoint:
        query = query.filter(DiagnosticEvent.endpoint.ilike(f"%{endpoint.strip()}%"))

    archived_rows = query.update(
        {DiagnosticEvent.is_archived: True, DiagnosticEvent.archived_at: now},
        synchronize_session=False,
    )
    append_audit(
        database_session,
        action_type="DIAGNOSTIC_LOG_ARCHIVE",
        entity_type="diagnostic_event",
        entity_id=None,
        actor=admin,
        details={
            "mode": "bulk-soft-archive",
            "archived_rows": int(archived_rows),
            "log_type": log_type,
            "endpoint": endpoint,
        },
    )
    database_session.commit()

    # In-memory ring buffer is a cache only; dropping it is safe because the DB
    # still holds every event.
    diagnostic_logger.clear()
    log_diagnostic(
        DiagnosticLogType.INFO,
        "Diagnostic logs archived by admin",
        details={"archived_rows": int(archived_rows)},
        status_code=200,
        endpoint="/admin/diagnostics/logs",
    )

    response = {
        "status": "archived",
        "archived_rows": int(archived_rows),
        "timestamp": now.isoformat(),
    }
    return api_success(data=response, message="Diagnostics logs archived", legacy=response)


@app.get("/api/admin/diagnostics/logs", tags=["Admin Diagnostics"])
def get_diagnostics_logs_api(
    admin: User = Depends(require_admin),
    limit: int = 50,
    log_type: str = None,
    endpoint: str | None = None,
    min_status_code: int | None = None,
    include_archived: bool = False,
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    return get_diagnostics_logs(admin, limit, log_type, endpoint, min_status_code, include_archived, database_session)


@app.delete("/api/admin/diagnostics/logs", tags=["Admin Diagnostics"])
def clear_diagnostics_logs_api(
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
    hard_delete: bool = False,
    log_type: str | None = None,
    endpoint: str | None = None,
) -> Dict[str, Any]:
    return clear_diagnostics_logs(admin, database_session, hard_delete, log_type, endpoint)


@app.get("/api/admin/diagnostics/status", tags=["Admin Diagnostics"])
def get_diagnostics_status_api(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_diagnostics_status(admin, database_session)


@app.get("/api/admin/diagnostics/seed-data", tags=["Admin Diagnostics"])
def get_seed_data_status_api(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_seed_data_status(admin, database_session)


@app.get("/api/admin/diagnostics/endpoint-stats", tags=["Admin Diagnostics"])
def get_endpoint_statistics_api(admin: User = Depends(require_admin)) -> Dict[str, Any]:
    return get_endpoint_statistics(admin)


# END ADMIN DIAGNOSTICS ENDPOINTS
# ============================================================================


@app.get("/alerts/recent", tags=["Alerts"])
def get_recent_alerts(
    limit: int = 50,
    severity: str | None = None,
    search: str | None = None,
    chain: str = Query(default="ethereum"),
    database_session: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    """
    Retrieve recent security alerts with optional filtering.

    Args:
        limit: Maximum number of alerts to return
        severity: Filter by severity (CRITICAL, HIGH, MEDIUM, LOW)
        search: Search by wallet_address, alert_type, or message
        database_session: Database session dependency

    Returns:
        Dictionary containing filtered alerts list and statistics
    """
    from datetime import timedelta

    try:
        # Normalize chain parameter
        try:
            canonical_chain = _normalize_chain_name(chain)
        except HTTPException as e:
            raise e

        query = database_session.query(Alert).order_by(Alert.detected_at.desc())

        # Apply chain filter
        query = query.filter(Alert.chain_id == canonical_chain)

        # Apply severity filter
        if severity and severity.upper() != "ALL":
            query = query.filter(Alert.severity == severity.upper())

        # Apply search filter
        if search:
            search_term = f"%{search.lower()}%"
            query = query.filter(
                (Alert.wallet_address.ilike(search_term)) |
                (Alert.alert_type.ilike(search_term)) |
                (Alert.message.ilike(search_term))
            )

        # Get total count before limit
        total_count = query.count()

        # Apply limit
        recent_alerts = query.limit(limit).all()

        today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        alerts_today = database_session.query(Alert).filter(
            Alert.detected_at >= today_start
        ).count()

        critical_alerts = database_session.query(Alert).filter(
            Alert.severity == "CRITICAL"
        ).count()

        return {
            "alerts": [
                {
                    "alert_id": str(alert.id),
                    "wallet_address": alert.wallet_address,
                    "alert_type": alert.alert_type,
                    "severity": alert.severity,
                    "message": alert.message,
                    "risk_score": alert.risk_score,
                    "context": alert.alert_metadata or {},
                    "detected_at": alert.detected_at.isoformat(),
                    "acknowledged": bool(alert.acknowledged),
                    "acknowledged_at": (
                        alert.acknowledged_at.isoformat() if alert.acknowledged_at else None
                    ),
                    "acknowledged_by": alert.acknowledged_by,
                }
                for alert in recent_alerts
            ],
            "statistics": {
                "total_alerts_today": alerts_today,
                "critical_count": critical_alerts,
                "total_matching": total_count,
                "returned_count": len(recent_alerts)
            }
        }
    except Exception as e:
        logger.warning(f"Database error in get_recent_alerts: {e}")
        return {
            "alerts": [],
            "statistics": {
                "total_alerts_today": 0,
                "critical_count": 0,
                "total_matching": 0,
                "returned_count": 0
            }
        }


@app.get("/alerts/latest", tags=["Alerts"])
def get_latest_alerts(
    limit: int = 5,
    database_session: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    """
    Retrieve latest security alerts for real-time ticker display.

    Optimized endpoint for polling - returns minimal data frequently.

    Args:
        limit: Maximum number of alerts to return (default: 5)
        database_session: Database session dependency

    Returns:
        Dictionary containing latest alerts list
    """
    latest_alerts = database_session.query(Alert).order_by(
        Alert.detected_at.desc()
    ).limit(limit).all()

    return {
        "alerts": [
            {
                "id": str(alert.id),
                "wallet_address": alert.wallet_address or "",  # Return FULL address

                "alert_type": alert.alert_type,
                "severity": alert.severity,
                "message": alert.message,
                "risk_score": alert.risk_score,
                "metadata": alert.alert_metadata,
                "detected_at": alert.detected_at.isoformat()
            }
            for alert in latest_alerts
        ],
        "count": len(latest_alerts),
        "timestamp": datetime.now(timezone.utc).isoformat()
    }


@app.post("/alerts/{alert_id}/acknowledge", tags=["Alerts"])
def acknowledge_alert(
    alert_id: str,
    database_session: Session = Depends(get_db),
    admin: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Acknowledge one alert.

    Analysts triage alerts; without this the queue could only ever grow and
    ``acknowledged``/``acknowledged_at``/``acknowledged_by`` stayed dead. The
    actor comes from the token, never from the request body, so the trail says
    who really acted. Acknowledging twice is idempotent and keeps the first
    acknowledgement.
    """
    try:
        parsed = uuid.UUID(str(alert_id))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid alert id")

    alert = database_session.query(Alert).filter(Alert.id == parsed).first()
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")

    if alert.acknowledged:
        return api_success(
            data={
                "alert_id": str(alert.id),
                "acknowledged": True,
                "acknowledged_at": (
                    alert.acknowledged_at.isoformat() if alert.acknowledged_at else None
                ),
                "acknowledged_by": alert.acknowledged_by,
                "already_acknowledged": True,
            },
            message="Alert already acknowledged",
        )

    alert.acknowledged = True
    alert.acknowledged_at = datetime.now(timezone.utc)
    alert.acknowledged_by = admin.username
    append_audit(
        database_session,
        action_type="ALERT_ACKNOWLEDGE",
        entity_type="alert",
        entity_id=alert.id,
        actor=admin,
        details={
            "wallet_address": alert.wallet_address,
            "severity": alert.severity,
            "alert_type": alert.alert_type,
        },
    )
    database_session.commit()
    database_session.refresh(alert)

    return api_success(
        data={
            "alert_id": str(alert.id),
            "acknowledged": True,
            "acknowledged_at": alert.acknowledged_at.isoformat(),
            "acknowledged_by": alert.acknowledged_by,
            "already_acknowledged": False,
        },
        message="Alert acknowledged",
    )


@app.get("/wallet/{wallet_address}/balance", tags=["Wallet"])
def get_wallet_balance(wallet_address: str, database_session: Session = Depends(get_db), current_user: Optional[User] = Depends(optional_auth)) -> Dict[str, Any]:
    """Return balance computed from transactions table (in - out)."""
    normalized_address = _validate_ethereum_address(wallet_address)
    wallet = _get_or_create_wallet(database_session, normalized_address)

    received_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.to_address == normalized_address)
        .scalar()
    )
    sent_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.from_address == normalized_address)
        .scalar()
    )
    balance_wei = int(received_wei or 0) - int(sent_wei or 0)

    return {
        "address": normalized_address,
        "balance_wei": balance_wei,
        "balance_eth": _eth_from_wei(balance_wei),
        "risk_score": wallet.risk_score,
        "total_transactions": int(wallet.total_transactions or 0)
    }


@app.get("/transactions/{wallet_address}", tags=["Transaction"])
@app.get("/wallet/{wallet_address}/transactions", tags=["Transaction"])
def get_wallet_transactions(
    wallet_address: str,
    limit: int = 20,
    chain: str = Query("ethereum"),
    database_session: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    """Return recent transactions for a wallet, enriched with direction.

    The frontend needs ``direction`` + ``counterparty`` to render movement
    arrows and clickable counterparties. They were previously missing, which
    made every row look like an incoming transfer and produced links to
    ``/insights/wallet/undefined``.
    """
    normalized_address = _validate_ethereum_address(wallet_address)

    txs = (
        database_session.query(Transaction)
        .filter(
            ((Transaction.from_address == normalized_address) | (Transaction.to_address == normalized_address)) &
            (Transaction.chain_id == chain)
        )
        .order_by(Transaction.timestamp.desc().nullslast(), Transaction.created_at.desc())
        .limit(max(1, min(limit, 500)))
        .all()
    )

    counterparties = set()
    for tx in txs:
        from_addr = (tx.from_address or "").lower()
        to_addr = (tx.to_address or "").lower()
        counterparty = to_addr if from_addr == normalized_address else from_addr
        if counterparty:
            counterparties.add(counterparty)

    wallet_rows = (
        database_session.query(Wallet)
        .filter(Wallet.address.in_(counterparties))
        .all()
        if counterparties
        else []
    )
    wallet_map = {wallet.address: wallet for wallet in wallet_rows}

    rows = []
    for tx in txs:
        from_addr = (tx.from_address or "").lower()
        to_addr = (tx.to_address or "").lower()
        is_outgoing = from_addr == normalized_address
        counterparty = to_addr if is_outgoing else from_addr
        counterparty_wallet = wallet_map.get(counterparty)
        rows.append(
            {
                "id": str(tx.id),
                "tx_hash": tx.tx_hash,
                "from_address": tx.from_address,
                "to_address": tx.to_address,
                "value_wei": int(tx.value or 0),
                "value_eth": _eth_from_wei(int(tx.value or 0)),
                "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
                "status": int(tx.status or 1),
                "is_flagged": bool(tx.is_flagged),
                "flag_reason": tx.flag_reason,
                "gas_price": str(tx.gas_price or 0),
                "gas_used": int(tx.gas_used or 0),
                "block_number": int(tx.block_number or 0),
                "direction": "sent" if is_outgoing else "received",
                "counterparty": counterparty,
                "counterparty_label": counterparty_wallet.label if counterparty_wallet else None,
                "counterparty_risk": float(counterparty_wallet.risk_score or 0) if counterparty_wallet else 0.0,
            }
        )

    payload = {"address": normalized_address, "count": len(rows), "transactions": rows}
    return api_success(data=payload, legacy=payload)

@app.post("/transfer/protected", tags=["Transaction"])
def protected_transfer(
    payload: ProtectedTransferRequest,
    database_session: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> Dict[str, Any]:
    """
    Protected transfer endpoint with wallet ID validation and AI risk assessment.

    Supports 3-strike warning system:
    - Risk 0-50: Auto-approve
    - Risk 50-80: Require user confirmation
    - Risk >80 or blacklisted: Block immediately

    Args:
        from_wallet_id: Source wallet ID
        to_wallet_id: Destination wallet ID
        to_address: Destination Ethereum address
        amount_eth: Amount in ETH
        confirm_risk: User acknowledged the risk (for 50-80 case)
    """
    from_wallet_id = payload.from_wallet_id.strip()
    to_wallet_id = payload.to_wallet_id.strip()
    to_address = payload.to_address.lower().strip()
    amount_eth = payload.amount_eth
    confirm_risk = payload.confirm_risk

    # Validate inputs
    if not from_wallet_id or not to_wallet_id or amount_eth <= 0:
        raise HTTPException(
            status_code=400,
            detail="from_wallet_id, to_wallet_id, and amount_eth are required"
        )

    # Rate limiting check
    from app.services.rate_limiter import check_transfer_rate_limit, record_transfer
    rate_allowed, rate_error, retry_after = check_transfer_rate_limit(from_wallet_id)
    if not rate_allowed:
        raise HTTPException(
            status_code=429,
            detail=rate_error,
            headers={"Retry-After": str(retry_after)} if retry_after else None
        )

    # Helper function to find wallet by ID or address
    def find_wallet(identifier: str):
        # Try as UUID first
        try:
            import uuid as uuid_module
            wallet_id = uuid_module.UUID(identifier)
            wallet = database_session.query(Wallet).filter(Wallet.id == wallet_id).first()
            if wallet:
                return wallet
        except (ValueError, AttributeError):
            pass
        # Try as address (0x...)
        normalized = identifier.lower().strip()
        return database_session.query(Wallet).filter(Wallet.address == normalized).first()

    # Get source wallet by ID or address
    from_wallet = find_wallet(from_wallet_id)
    if not from_wallet:
        raise HTTPException(status_code=404, detail="Source wallet not found")

    sender = from_wallet.address

    # Check if sender is suspended
    if from_wallet.account_status == 'suspended':
        raise HTTPException(
            status_code=403,
            detail="Your account is suspended due to multiple risk warnings. Contact support."
        )

    # Get destination wallet by ID or address
    to_wallet = find_wallet(to_wallet_id)
    if not to_wallet:
        # If wallet not found in DB, use to_address or to_wallet_id as the receiver address
        receiver_address = to_address if to_address else to_wallet_id.lower().strip()
        # Create a new wallet record for this address
        if receiver_address.startswith('0x') and len(receiver_address) == 42:
            to_wallet = Wallet(address=receiver_address, entity_type='Unknown', account_status='active')
            database_session.add(to_wallet)
            database_session.commit()
            database_session.refresh(to_wallet)
        else:
            raise HTTPException(status_code=404, detail="Destination wallet not found and invalid address format")

    receiver = to_wallet.address

    # Get sender's current warning count
    warning_count = database_session.query(UserWarning).filter(
        UserWarning.wallet_address == sender
    ).count()

    # Check receiver risk through the shared AML verdict: blacklist + latest
    # alert + cached wallet risk + live risk in one place. A DB failure raises 503
    # here (fail-closed) instead of silently continuing with cached/default risk.
    verdict = screen_verdict(database_session, sender, receiver, amount_eth)
    receiver_risk = verdict["risk"]
    receiver_status = verdict["account_status"]

    if verdict["reason"] is None and to_wallet.risk_score is None:
        to_wallet.risk_score = receiver_risk
        to_wallet.last_activity_at = datetime.now(timezone.utc)
        database_session.commit()

    # Critical risk (>80 or blacklisted) - Block immediately.
    # HTTP 403 matches /send and /send-with-warning so every caller sees the same
    # status code for a refused transfer; the body keeps the legacy "blocked"
    # shape for clients that read the payload.
    if verdict["action"] == "block":
        raise HTTPException(
            status_code=403,
            detail={
                "blocked": True,
                "status": "blocked",
                "requires_confirmation": False,
                "receiver_risk": receiver_risk,
                "receiver_status": receiver_status,
                "block_reason": verdict["reason"],
                "policy_rule": verdict["policy_rule"],
                "policy_version": verdict["policy_version"],
                "risk_threshold": verdict["threshold"],
                "reason": "Receiver is high-risk or blocked",
                "message": f"Transfer blocked: Receiver is high-risk (score: {receiver_risk}%)",
            },
        )

    # Medium risk (50-80) - Show warning if not confirmed
    if receiver_risk >= 50 and not confirm_risk:
        return {
            "status": "warning",
            "requires_confirmation": True,
            "receiver_risk": receiver_risk,
            "policy_rule": verdict["policy_rule"],
            "policy_version": verdict["policy_version"],
            "risk_threshold": verdict["threshold"],
            "current_warnings": warning_count,
            "max_warnings": 3,
            "message": f"⚠️ This wallet has a risk score of {receiver_risk}%. Are you sure you want to proceed?",
            "warning_text": f"You have {3 - warning_count} warnings remaining before account suspension."
        }

    # User chose to proceed despite warning
    if confirm_risk and receiver_risk >= 50:
        # Record warning
        new_warning = UserWarning(
            wallet_address=sender,
            target_address=receiver,
            warning_type="RISK_IGNORED",
            risk_score=receiver_risk,
            user_action="ignored",
            warning_number=warning_count + 1
        )
        database_session.add(new_warning)
        warning_count += 1

        # Check if 3 strikes reached
        if warning_count >= 3:
            from_wallet.account_status = 'suspended'
            from_wallet.flagged_at = datetime.now(timezone.utc)
            from_wallet.flagged_by = 'SYSTEM_AUTO_SUSPEND'
            from_wallet.notes = f"{from_wallet.notes or ''}\n[{datetime.now(timezone.utc).isoformat()}] Auto-suspended after 3 risk warnings."

            # Create alert for admin
            suspend_alert = Alert(
                wallet_address=sender,
                alert_type="USER_SUSPENDED",
                severity="HIGH",
                message=f"User account auto-suspended after ignoring 3 risk warnings. Last attempted transfer to {receiver}.",
                risk_score=receiver_risk,
                alert_metadata={
                    "warning_count": warning_count,
                    "last_target": receiver,
                    "last_risk": receiver_risk
                }
            )
            database_session.add(suspend_alert)
            database_session.commit()

            return {
                "status": "blocked",
                "suspended": True,
                "message": "Account suspended after 3 ignored risk warnings",
                "warning_count": warning_count
            }

        database_session.commit()

    # Proceed with transaction (low risk or user accepted warning)
    amount_wei = _wei_from_eth(amount_eth)

    # Check balance
    sender_received_wei = database_session.query(
        func.coalesce(func.sum(Transaction.value), 0)
    ).filter(Transaction.to_address == sender).scalar()

    sender_sent_wei = database_session.query(
        func.coalesce(func.sum(Transaction.value), 0)
    ).filter(Transaction.from_address == sender).scalar()

    sender_balance_wei = int(sender_received_wei or 0) - int(sender_sent_wei or 0)

    if sender_balance_wei < amount_wei:
        return {
            "status": "blocked",
            "message": f"Insufficient balance. Available: {_eth_from_wei(sender_balance_wei)} ETH",
            "available_balance": _eth_from_wei(sender_balance_wei)
        }

    # Create transaction
    import uuid as uuid_module
    tx_hash = f"sim_{uuid_module.uuid4().hex}"
    tx = Transaction(
        tx_hash=tx_hash,
        from_address=sender,
        to_address=receiver,
        value=amount_wei,
        block_number=0,
        timestamp=datetime.now(timezone.utc),
        gas_price=0,
        gas_used=0,
        input_data="0x",
        status=1
    )
    database_session.add(tx)

    # Update wallets
    from_wallet.total_value_sent = int(from_wallet.total_value_sent or 0) + amount_wei
    from_wallet.total_transactions = int(from_wallet.total_transactions or 0) + 1
    from_wallet.last_activity_at = datetime.now(timezone.utc)

    to_wallet.total_value_received = int(to_wallet.total_value_received or 0) + amount_wei
    to_wallet.total_transactions = int(to_wallet.total_transactions or 0) + 1
    to_wallet.last_activity_at = datetime.now(timezone.utc)

    database_session.commit()

    # Calculate new balance
    new_balance_wei = sender_balance_wei - amount_wei

    return {
        "status": "success",
        "tx_hash": tx_hash,
        "from": sender,
        "to": receiver,
        "amount_eth": amount_eth,
        "receiver_risk_score": receiver_risk,
        "warning_count": warning_count,
        "sender_balance_eth": _eth_from_wei(new_balance_wei),
        "message": "Transaction completed successfully" + (f" (Warning #{warning_count} recorded)" if confirm_risk and receiver_risk >= 50 else "")
    }


@app.post("/send", tags=["Transaction"])
def send_eth(
    payload: SendEthRequest,
    database_session: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> Dict[str, Any]:
    """Simulate send ETH with real risk check and DB-ledger updates (no on-chain transfer)."""
    sender = payload.sender.lower().strip()
    receiver = payload.receiver.lower().strip()
    amount = payload.amount

    if not sender or not receiver:
        raise HTTPException(status_code=400, detail="sender and receiver are required")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be positive")

    def _record_block_alert(reason: str, risk_score: float | None = None) -> None:
        try:
            alert = Alert(
                wallet_address=receiver,
                alert_type="BLOCKED_TRANSFER",
                severity="HIGH",
                message=f"Blocked transfer attempt from {sender} to {receiver}: {reason}",
                risk_score=risk_score,
                alert_metadata={
                    "sender": sender,
                    "receiver": receiver,
                    "amount": amount,
                    "reason": reason,
                },
                detected_at=datetime.now(timezone.utc),
            )
            database_session.add(alert)
            database_session.commit()
        except Exception:
            database_session.rollback()

    # Shared AML pre-flight: blacklist, alert risk, cached risk, live rule risk.
    # A DB failure raises 503 here and no transaction is written.
    try:
        receiver_risk, _ = screen_transfer(database_session, sender, receiver, amount)
    except HTTPException as blocked_error:
        if blocked_error.status_code == 403:
            _record_block_alert(str(blocked_error.detail), risk_score=None)
        raise
    # /send has no confirmation step, so the 50-80 warning band is still refused
    # rather than silently allowed (matches the pre-refactor behaviour).
    if receiver_risk >= 50:
        _record_block_alert("elevated risk (requires confirmation flow)", risk_score=receiver_risk)
        raise HTTPException(
            status_code=403,
            detail=f"Receiver blocked (elevated risk={receiver_risk}); use /transfer/protected to confirm",
        )
    receiver_level = "CRITICAL" if receiver_risk >= 90 else (
        "HIGH" if receiver_risk >= 50 else "LOW")

    sender_wallet = _get_or_create_wallet(database_session, sender)
    receiver_wallet = _get_or_create_wallet(database_session, receiver)

    amount_wei = _wei_from_eth(amount)
    _ensure_sufficient_balance(database_session, sender, amount_wei)

    # Update internal ledger stats
    sender_wallet.total_value_sent = int(sender_wallet.total_value_sent or 0) + amount_wei
    sender_wallet.total_transactions = int(sender_wallet.total_transactions or 0) + 1
    sender_wallet.last_activity_at = datetime.now(timezone.utc)

    receiver_wallet.total_value_received = int(receiver_wallet.total_value_received or 0) + amount_wei
    receiver_wallet.total_transactions = int(receiver_wallet.total_transactions or 0) + 1
    receiver_wallet.last_activity_at = datetime.now(timezone.utc)
    receiver_wallet.risk_score = receiver_risk

    # Record a simulated tx into transactions table
    import uuid
    tx_hash = f"sim_{uuid.uuid4().hex}"
    tx = Transaction(
        tx_hash=tx_hash,
        from_address=sender,
        to_address=receiver,
        value=amount_wei,
        block_number=0,
        timestamp=datetime.now(timezone.utc),
        gas_price=0,
        gas_used=0,
        input_data="0x",
        status=1
    )
    database_session.add(tx)
    database_session.commit()

    # Recompute post-tx balance from transactions table
    sender_received_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.to_address == sender)
        .scalar()
    )
    sender_sent_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.from_address == sender)
        .scalar()
    )
    new_sender_balance_wei = int(sender_received_wei or 0) - int(sender_sent_wei or 0)
    return {
        "status": "success",
        "tx_hash": tx_hash,
        "from": sender,
        "to": receiver,
        "amount_eth": amount,
        "amount_wei": amount_wei,
        "receiver_risk_score": receiver_risk,
        "receiver_risk_level": receiver_level,
        "sender_balance_wei": new_sender_balance_wei,
        "sender_balance_eth": _eth_from_wei(new_sender_balance_wei)
    }


# ==========================================
# ADMIN DASHBOARD ENDPOINTS
# ==========================================

def _wallet_fixture_payload(wallet: Wallet) -> Dict[str, Any]:
    return {
        "id": str(wallet.id),
        "address": wallet.address,
        "label": wallet.label,
        "entity_type": wallet.entity_type,
        "account_status": wallet.account_status,
        "risk_score": float(wallet.risk_score or 0),
        "risk_category": wallet.risk_category,
        "is_blacklisted": bool(wallet.is_blacklisted),
        "scenario_id": wallet.scenario_id,
        "notes": wallet.notes,
    }


@app.post("/wallets", tags=["Admin - Wallets"])
def create_wallet_fixture(
    payload: WalletCreateRequest,
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Create a test/demo wallet fixture. Not a production account layer."""
    address = _validate_ethereum_address(payload.address)
    if database_session.query(Wallet).filter(Wallet.address == address).first():
        raise HTTPException(status_code=409, detail="Wallet already exists")
    status = (payload.account_status or "active").lower()
    if status not in {"active", "suspended", "frozen", "under_review"}:
        raise HTTPException(status_code=400, detail="Invalid account_status")
    score = float(payload.risk_score or 0.0)
    if not 0.0 <= score <= 100.0:
        raise HTTPException(status_code=400, detail="risk_score must be 0..100")

    wallet = Wallet(
        address=address,
        label=payload.label,
        entity_type=payload.entity_type or "Unknown",
        risk_score=score,
        risk_category=payload.risk_category,
        account_status=status,
        is_blacklisted=bool(payload.is_blacklisted),
        notes=payload.notes,
        scenario_id=payload.scenario_id,
        chain_id="ethereum",
    )
    database_session.add(wallet)
    database_session.flush()
    append_audit(
        database_session,
        action_type="WALLET_FIXTURE_CREATE",
        entity_type="wallet",
        entity_id=wallet.id,
        actor=admin,
        details={"wallet_address": address, "scenario_id": wallet.scenario_id},
    )
    database_session.commit()
    return {"success": True, "wallet": _wallet_fixture_payload(wallet)}


@app.patch("/wallets/{wallet_address}", tags=["Admin - Wallets"])
def update_wallet_fixture(
    wallet_address: str,
    payload: WalletUpdateRequest,
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    address = _validate_ethereum_address(wallet_address)
    wallet = database_session.query(Wallet).filter(Wallet.address == address).first()
    if wallet is None:
        raise HTTPException(status_code=404, detail="Wallet not found")

    values = payload.model_dump(exclude_unset=True)
    if "account_status" in values and values["account_status"] is not None:
        values["account_status"] = str(values["account_status"]).lower()
        if values["account_status"] not in {
            "active",
            "suspended",
            "frozen",
            "under_review",
        }:
            raise HTTPException(status_code=400, detail="Invalid account_status")
    if "risk_score" in values and values["risk_score"] is not None:
        values["risk_score"] = float(values["risk_score"])
        if not 0.0 <= values["risk_score"] <= 100.0:
            raise HTTPException(status_code=400, detail="risk_score must be 0..100")
        # An explicit analyst override is durable intelligence: the next scan
        # must not silently erase it by overwriting the cached column.
        values["intel_risk_score"] = values["risk_score"]
    for field, value in values.items():
        setattr(wallet, field, value)
    wallet.updated_at = datetime.now(timezone.utc)
    append_audit(
        database_session,
        action_type="WALLET_FIXTURE_UPDATE",
        entity_type="wallet",
        entity_id=wallet.id,
        actor=admin,
        details={"wallet_address": address, "fields": sorted(values)},
    )
    database_session.commit()
    return {"success": True, "wallet": _wallet_fixture_payload(wallet)}


@app.delete("/wallets/{wallet_address}", tags=["Admin - Wallets"])
def delete_wallet_fixture(
    wallet_address: str,
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Delete a wallet fixture only when it has no transactions.

    Transactions are evidence-bearing; blocking the delete is safer than a
    silent cascade. Reset a scenario through `/ops/lab/...` when it owns the
    transactions.
    """
    address = _validate_ethereum_address(wallet_address)
    wallet = database_session.query(Wallet).filter(Wallet.address == address).first()
    if wallet is None:
        raise HTTPException(status_code=404, detail="Wallet not found")
    tx_count = (
        database_session.query(Transaction)
        .filter(
            (Transaction.from_address == address) | (Transaction.to_address == address)
        )
        .count()
    )
    if tx_count:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Wallet has {tx_count} transaction(s); reset its scenario or "
                "delete the transactions first."
            ),
        )
    wallet_id = wallet.id
    database_session.delete(wallet)
    append_audit(
        database_session,
        action_type="WALLET_FIXTURE_DELETE",
        entity_type="wallet",
        entity_id=wallet_id,
        actor=admin,
        details={"wallet_address": address},
    )
    database_session.commit()
    return {"success": True, "wallet_address": address}


@app.get("/wallets", tags=["Admin - Wallets"])
def get_all_wallets(
    current_user: User = Depends(admin_or_analyst),
    status: str = None,
    account_status: str = None,  # Alias for status (frontend uses this)
    risk_category: str = None,
    min_risk: float = None,
    min_risk_score: float = None,  # Alias for min_risk (frontend uses this)
    limit: int = 100,
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get all monitored wallets with optional filtering.

    Args:
        status: Filter by account_status (active, suspended, frozen, under_review)
        account_status: Alias for status parameter
        risk_category: Filter by risk_category (money_laundering, manipulation, scam)
        min_risk: Minimum risk score filter
        min_risk_score: Alias for min_risk parameter
        limit: Maximum results to return
    """
    query = database_session.query(Wallet)

    # Support both parameter names
    actual_status = status or account_status
    actual_min_risk = min_risk if min_risk is not None else min_risk_score

    if actual_status:
        query = query.filter(Wallet.account_status == actual_status)
    if risk_category:
        query = query.filter(Wallet.risk_category == risk_category)
    if actual_min_risk is not None:
        query = query.filter(Wallet.risk_score >= actual_min_risk)

    wallets = query.order_by(Wallet.risk_score.desc()).limit(limit).all()

    # Get statistics — computed from the same filtered query (pre-limit) so
    # counts match the risk-category / status filters applied above.
    total_wallets = query.count()
    high_risk_count = query.filter(Wallet.risk_score >= 80).count()
    suspended_count = query.filter(Wallet.account_status == 'suspended').count()
    frozen_count = query.filter(Wallet.account_status == 'frozen').count()

    return {
        "wallets": [
            {
                "id": str(w.id),
                "address": w.address,
                "label": w.label,
                "entity_type": w.entity_type,
                "account_status": w.account_status,
                "risk_score": float(w.risk_score or 0),
                "risk_category": w.risk_category,
                "total_transactions": int(w.total_transactions or 0),
                "first_seen_at": w.first_seen_at.isoformat() if w.first_seen_at else None,
                "last_activity_at": w.last_activity_at.isoformat() if w.last_activity_at else None,
                "flagged_at": w.flagged_at.isoformat() if w.flagged_at else None,
                "notes": w.notes
            }
            for w in wallets
        ],
        "statistics": {
            "total_wallets": total_wallets,
            "high_risk_count": high_risk_count,
            "suspended_count": suspended_count,
            "frozen_count": frozen_count
        },
        "count": len(wallets)
    }


@app.put("/wallet/{wallet_address}/status", tags=["Admin - Wallets"])
def update_wallet_status(
    wallet_address: str,
    payload: UpdateWalletStatusRequest,
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Update wallet account status (active, suspended, frozen, under_review).

    Args:
        wallet_address: Target wallet address
        payload: { "status": "suspended", "reason": "...", "admin_id": "..." }
    """
    normalized_address = _validate_ethereum_address(wallet_address)
    new_status = payload.status.lower()
    reason = payload.reason

    valid_statuses = ["active", "suspended", "frozen", "under_review"]
    if new_status not in valid_statuses:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {valid_statuses}")

    wallet = database_session.query(Wallet).filter(Wallet.address == normalized_address).first()
    if not wallet:
        raise HTTPException(status_code=404, detail="Wallet not found")

    old_status = wallet.account_status
    wallet.account_status = new_status
    wallet.flagged_at = datetime.now(timezone.utc) if new_status in ["suspended", "frozen"] else wallet.flagged_at
    # Actor identity comes from the token, never from the request payload.
    wallet.flagged_by = admin.username if new_status in ["suspended", "frozen"] else wallet.flagged_by
    wallet.notes = f"{wallet.notes or ''}\n[{datetime.now(timezone.utc).isoformat()}] Status changed: {old_status} -> {new_status}. Reason: {reason}"
    wallet.updated_at = datetime.now(timezone.utc)

    append_audit(
        database_session,
        action_type="WALLET_STATUS_CHANGE",
        entity_type="wallet",
        entity_id=wallet.id,
        actor=admin,
        details={
            "old_status": old_status,
            "new_status": new_status,
            "reason": reason,
            "wallet_address": normalized_address,
        },
    )

    # Create alert for status change
    alert = Alert(
        wallet_address=normalized_address,
        alert_type="STATUS_CHANGED",
        severity="MEDIUM" if new_status == "under_review" else "HIGH",
        message=f"Wallet status changed from {old_status} to {new_status}. Reason: {reason}",
        risk_score=wallet.risk_score,
        alert_metadata={"old_status": old_status, "new_status": new_status, "changed_by": admin.username}
    )
    database_session.add(alert)

    database_session.commit()

    return {
        "success": True,
        "wallet_address": normalized_address,
        "old_status": old_status,
        "new_status": new_status,
        "updated_at": wallet.updated_at.isoformat()
    }


@app.get("/wallets/{wallet_address}/stats", tags=["Admin - Tracking"])
def get_wallet_stats(
    wallet_address: str,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """
    Get detailed wallet statistics including ETH sent/received.
    """
    normalized_address = _validate_ethereum_address(wallet_address)

    # Calculate total ETH sent
    sent_result = database_session.query(
        func.sum(Transaction.value).label('total_sent'),
        func.count(Transaction.id).label('sent_count')
    ).filter(
        Transaction.from_address == normalized_address
    ).first()

    # Calculate total ETH received
    received_result = database_session.query(
        func.sum(Transaction.value).label('total_received'),
        func.count(Transaction.id).label('received_count')
    ).filter(
        Transaction.to_address == normalized_address
    ).first()

    total_sent_wei = int(sent_result.total_sent or 0) if sent_result else 0
    total_received_wei = int(received_result.total_received or 0) if received_result else 0
    sent_count = sent_result.sent_count or 0 if sent_result else 0
    received_count = received_result.received_count or 0 if received_result else 0

    # Get wallet info
    wallet = database_session.query(Wallet).filter(Wallet.address == normalized_address).first()

    stats_data = {
        "address": normalized_address,
        "eth_sent": _eth_from_wei(total_sent_wei),
        "eth_received": _eth_from_wei(total_received_wei),
        # NOTE: this is net flow (in - out), not the on-chain balance. The
        # field name is kept for backward compatibility; `net_flow_eth` is the
        # truthful alias the UI now labels as "Net flow".
        "eth_balance": _eth_from_wei(total_received_wei - total_sent_wei),
        "net_flow_eth": _eth_from_wei(total_received_wei - total_sent_wei),
        "sent_count": sent_count,
        "received_count": received_count,
        "total_transactions": sent_count + received_count,
        "wallet_info": {
            "label": wallet.label if wallet else None,
            "entity_type": wallet.entity_type if wallet else "Unknown",
            "risk_score": float(wallet.risk_score or 0) if wallet else 0,
            "account_status": wallet.account_status if wallet else None
        } if wallet else None
    }

    return api_success(
        data=stats_data,
        message=f"Wallet stats for {normalized_address} fetched successfully",
        legacy=stats_data
    )


@app.get("/wallet/{wallet_address}/connections", tags=["Admin - Tracking"])
def get_wallet_connections(
    wallet_address: str,
    chain: str = Query(default="ethereum"),
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """
    Get all wallet connections (who this wallet interacted with).
    Used for the tracking page to show relationship graph.
    """
    normalized_address = _validate_ethereum_address(wallet_address)

    # Get wallets this address sent to
    sent_to = database_session.query(
        Transaction.to_address,
        func.count(Transaction.id).label('tx_count'),
        func.sum(Transaction.value).label('total_value')
    ).filter(
        Transaction.from_address == normalized_address,
        Transaction.chain_id == chain,
    ).group_by(Transaction.to_address).all()

    # Get wallets this address received from
    received_from = database_session.query(
        Transaction.from_address,
        func.count(Transaction.id).label('tx_count'),
        func.sum(Transaction.value).label('total_value')
    ).filter(
        Transaction.to_address == normalized_address,
        Transaction.chain_id == chain,
    ).group_by(Transaction.from_address).all()

    # Merge by address: the same counterparty used to appear twice (once per
    # direction), which doubled nodes in the relationship graph.
    merged: Dict[str, Dict[str, Any]] = {}
    for addr, tx_count, total_value in sent_to:
        if not addr:
            continue
        item = merged.setdefault(
            addr.lower(),
            {
                "address": addr.lower(),
                "in_tx_count": 0,
                "out_tx_count": 0,
                "in_value_eth": 0.0,
                "out_value_eth": 0.0,
            },
        )
        item["out_tx_count"] += int(tx_count or 0)
        item["out_value_eth"] += _eth_from_wei(int(total_value or 0))

    for addr, tx_count, total_value in received_from:
        if not addr:
            continue
        item = merged.setdefault(
            addr.lower(),
            {
                "address": addr.lower(),
                "in_tx_count": 0,
                "out_tx_count": 0,
                "in_value_eth": 0.0,
                "out_value_eth": 0.0,
            },
        )
        item["in_tx_count"] += int(tx_count or 0)
        item["in_value_eth"] += _eth_from_wei(int(total_value or 0))

    wallet_rows = (
        database_session.query(Wallet)
        .filter(Wallet.address.in_(list(merged.keys())))
        .all()
        if merged
        else []
    )
    wallet_map = {wallet.address: wallet for wallet in wallet_rows}

    connections = []
    for address, item in merged.items():
        wallet_info = wallet_map.get(address)
        in_count = int(item["in_tx_count"])
        out_count = int(item["out_tx_count"])
        direction = (
            "both" if in_count and out_count
            else "outgoing" if out_count
            else "incoming"
        )
        connections.append({
            "address": address,
            "direction": direction,
            "tx_count": in_count + out_count,
            "total_value_eth": round(item["in_value_eth"] + item["out_value_eth"], 8),
            "in_tx_count": in_count,
            "out_tx_count": out_count,
            "in_value_eth": round(item["in_value_eth"], 8),
            "out_value_eth": round(item["out_value_eth"], 8),
            "label": wallet_info.label if wallet_info else None,
            "entity_type": wallet_info.entity_type if wallet_info else "Unknown",
            "risk_score": float(wallet_info.risk_score or 0) if wallet_info else 0,
            "account_status": wallet_info.account_status if wallet_info else None
        })
    connections.sort(key=lambda item: item["total_value_eth"], reverse=True)

    # Get main wallet info
    main_wallet = database_session.query(Wallet).filter(Wallet.address == normalized_address).first()

    response_data = {
        "wallet": {
            "address": normalized_address,
            "label": main_wallet.label if main_wallet else None,
            "risk_score": float(main_wallet.risk_score or 0) if main_wallet else 0,
            "entity_type": main_wallet.entity_type if main_wallet else "Unknown",
            "account_status": main_wallet.account_status if main_wallet else None
        },
        "connections": connections,
        "total_connections": len(connections)
    }

    return api_success(
        data=response_data,
        message=f"Wallet connections for {normalized_address} fetched successfully",
        legacy=response_data
    )


@app.get("/blocked-transfers", tags=["Admin - History"])
def get_blocked_transfers(
    current_user: Optional[User] = Depends(optional_auth),
    limit: int = 100,
    search: str | None = None,
    min_risk: float | None = None,
    chain: str = Query(default="ethereum"),
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get history of all blocked transfers with optional filtering.

    Args:
        limit: Maximum number to return
        search: Search by sender or receiver address
        min_risk: Minimum risk score filter
    """
    limit = max(1, min(int(limit or 100), 500))

    try:
        # Normalize chain parameter
        try:
            canonical_chain = _normalize_chain_name(chain)
        except HTTPException as e:
            raise e

        query = database_session.query(BlockedTransfer).order_by(
            BlockedTransfer.blocked_at.desc()
        )

        # Apply chain filter
        query = query.filter(BlockedTransfer.chain_id == canonical_chain)

        # Apply search filter
        if search:
            search_term = f"%{search.lower()}%"
            query = query.filter(
                (BlockedTransfer.sender_address.ilike(search_term)) |
                (BlockedTransfer.receiver_address.ilike(search_term))
            )

        # Apply min_risk filter
        if min_risk is not None:
            query = query.filter(BlockedTransfer.risk_score >= min_risk)

        # Get total count before limit
        total_count = query.count()
        blocked = query.limit(limit).all()

        total_blocked = database_session.query(BlockedTransfer).count()
        today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        blocked_today = database_session.query(BlockedTransfer).filter(
            BlockedTransfer.blocked_at >= today_start
        ).count()

        total_value_blocked = database_session.query(
            func.sum(BlockedTransfer.amount)
        ).scalar() or 0

        return {
            "blocked_transfers": [
                {
                    "id": str(b.id),
                    "sender_address": b.sender_address,
                    "receiver_address": b.receiver_address,
                    "amount_eth": _eth_from_wei(int(b.amount or 0)),
                    "risk_score": float(b.risk_score or 0),
                    "block_reason": b.block_reason,
                    "user_warning_count": b.user_warning_count,
                    "blocked_at": b.blocked_at.isoformat() if b.blocked_at else None
                }
                for b in blocked
            ],
            "statistics": {
                "total_blocked": total_blocked,
                "blocked_today": blocked_today,
                "total_value_blocked_eth": _eth_from_wei(int(total_value_blocked)),
                "total_matching": total_count
            },
            "count": len(blocked)
        }
    except Exception as blocked_error:
        logger.exception(f"Failed to fetch blocked transfers: {blocked_error}")
        return {
            "blocked_transfers": [],
            "statistics": {
                "total_blocked": 0,
                "blocked_today": 0,
                "total_value_blocked_eth": 0,
            },
            "count": 0,
            "error": "blocked_transfers_unavailable",
        }


@app.get("/statistics/dashboard", tags=["Admin - Dashboard"])
def get_dashboard_statistics(
    current_user: Optional[User] = Depends(optional_auth),
    chain: str = Query(default="ethereum"),
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get comprehensive statistics for admin dashboard cards, filtered by chain.
    """
    # Normalize chain parameter
    try:
        canonical_chain = _normalize_chain_name(chain)
    except HTTPException as e:
        raise e

    # Aggregated in SQL. Loading every wallet into the ORM just to count it in
    # Python cost seconds once the universe passed ~18k rows, on a 2s poll.
    score = func.coalesce(Wallet.risk_score, 0.0)
    category = func.lower(func.coalesce(Wallet.risk_category, ""))

    wallet_counts = (
        database_session.query(
            func.count(Wallet.id),
            func.sum(
                case(
                    (
                        category.in_(("scam", "fraud")) | (score >= 85),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(
                case(
                    (
                        category.in_(("manipulation", "wash_trading", "market_manipulation"))
                        | (score >= 65),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(
                case(
                    (
                        category.in_(
                            (
                                "money_laundering",
                                "suspicious_activity",
                                "layering",
                                "structuring",
                            )
                        )
                        | (score >= 45),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(case((score >= 85, 1), else_=0)),
            func.sum(case(((score >= 70) & (score < 85), 1), else_=0)),
            func.sum(case(((score >= 50) & (score < 70), 1), else_=0)),
        )
        .filter(Wallet.chain_id == canonical_chain)
        .one()
    )
    (
        total_wallets,
        scam_wallets,
        manip_wallets,
        ml_wallets,
        risk_critical,
        risk_high,
        risk_medium,
    ) = (int(value or 0) for value in wallet_counts)

    alert_type = func.upper(func.coalesce(Alert.alert_type, ""))
    alert_counts = (
        database_session.query(
            func.sum(
                case(
                    (
                        alert_type.contains("STRUCTUR")
                        | alert_type.contains("MIXER")
                        | alert_type.contains("LAYER")
                        | alert_type.contains("RISK")
                        | alert_type.contains("AML"),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(
                case(
                    (
                        alert_type.contains("WASH")
                        | alert_type.contains("PUMP")
                        | alert_type.contains("DUMP")
                        | alert_type.contains("CYCLE")
                        | alert_type.contains("MANIP")
                        | alert_type.contains("VELOCITY"),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(
                case(
                    (
                        alert_type.contains("BLACKLIST")
                        | alert_type.contains("SCAM")
                        | alert_type.contains("HONEYPOT")
                        | alert_type.contains("PHISH")
                        | alert_type.contains("FRAUD"),
                        1,
                    ),
                    else_=0,
                )
            ),
        )
        .filter(Alert.chain_id == canonical_chain)
        .one()
    )
    ml_alerts, manip_alerts, scam_alerts = (int(value or 0) for value in alert_counts)

    # General stats (filtered by chain)
    total_alerts = (
        database_session.query(func.count(Alert.id))
        .filter(Alert.chain_id == canonical_chain)
        .scalar()
        or 0
    )
    critical_alerts = database_session.query(Alert).filter(Alert.chain_id == canonical_chain, Alert.severity == 'CRITICAL').count()
    total_blocked = database_session.query(BlockedTransfer).filter(BlockedTransfer.chain_id == canonical_chain).count()

    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    alerts_today = database_session.query(Alert).filter(Alert.detected_at >= today_start).count()
    total_transactions = (
        database_session.query(Transaction)
        .filter(Transaction.chain_id == canonical_chain)
        .count()
    )

    risk_low = max(total_wallets - risk_critical - risk_high - risk_medium, 0)

    # Graph-first cluster count over a bounded recent window; this keeps the
    # dashboard cheap enough for the 2s poll while remaining real transaction data.
    try:
        from app.wallet_intelligence import _global_clusters

        # 300 recent transactions is enough for a headline count and keeps the
        # 2s poll honest; the Clusters panel runs its own, larger query.
        total_clusters = len(_global_clusters(database_session, limit=300, tx_limit=300))
    except Exception:
        total_clusters = 0

    events = (
        database_session.query(AuditLog)
        .filter(AuditLog.action_type == "DECISION_EVENT")
        .order_by(AuditLog.seq.desc())
        .limit(200)
        .all()
    )
    latencies = sorted(
        float((event.details or {}).get("latency_ms") or 0.0) for event in events
    )
    if latencies:
        index = min(len(latencies) - 1, max(0, int(len(latencies) * 0.95) - 1))
        scan_latency_p95 = round(latencies[index], 2)
    else:
        scan_latency_p95 = 0.0

    return {
        "money_laundering": {
            "wallet_count": ml_wallets,
            "alert_count": ml_alerts,
            "icon": "Droplets",
            "color": "blue"
        },
        "manipulation": {
            "wallet_count": manip_wallets,
            "alert_count": manip_alerts,
            "icon": "LineChart",
            "color": "orange"
        },
        "scam": {
            "wallet_count": scam_wallets,
            "alert_count": scam_alerts,
            "icon": "Fish",
            "color": "red"
        },
        "overview": {
            "total_wallets": total_wallets,
            "total_alerts": total_alerts,
            "critical_alerts": critical_alerts,
            "alerts_today": alerts_today,
            "total_blocked": total_blocked,
            "total_transactions": total_transactions,
            "total_clusters": total_clusters,
            "scan_latency_p95_ms": scan_latency_p95,
            "risk_critical": risk_critical,
            "risk_high": risk_high,
            "risk_medium": risk_medium,
            "risk_low": risk_low,
        }
    }


@app.get("/statistics/flow", tags=["Admin - History"])
def get_money_flow_statistics(
    current_user: Optional[User] = Depends(optional_auth),
    wallet_address: str = None,
    minutes: int = 5,
    chain: str = Query(default="ethereum"),
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get money flow statistics (in/out) for charts, filtered by chain.
    Shows recent per-second/minute flows for specified wallet or network-wide.
    """
    from datetime import timedelta

    # Normalize chain parameter
    try:
        canonical_chain = _normalize_chain_name(chain)
    except HTTPException as e:
        raise e

    minutes = max(1, min(int(minutes or 5), 1440))
    normalized_wallet = (wallet_address or "").lower().strip() or None
    end_date = datetime.now(timezone.utc)
    start_date = end_date - timedelta(minutes=minutes)

    try:
        # Attempt to fetch aggregated snapshots from the new reporting table
        snapshots = (
            database_session.query(MoneyFlowSnapshot)
            .filter(
                MoneyFlowSnapshot.chain_id == canonical_chain,
                MoneyFlowSnapshot.timestamp >= start_date,
                MoneyFlowSnapshot.wallet_address == (normalized_wallet if normalized_wallet else None)
            )
            .order_by(MoneyFlowSnapshot.timestamp.asc())
            .all()
        )

        results = []
        if snapshots:
            aggregated = {}
            for s in snapshots:
                # Truncate to second for smooth chart
                time_str = s.timestamp.strftime("%H:%M:%S")
                if time_str not in aggregated:
                    aggregated[time_str] = {"inflow": 0.0, "outflow": 0.0}
                aggregated[time_str]["inflow"] += float(s.inflow_eth or 0)
                aggregated[time_str]["outflow"] += float(s.outflow_eth or 0)
            
            for time_str, data in aggregated.items():
                results.append({
                    "date": time_str,  # Keep 'date' key for frontend compatibility
                    "inflow_eth": round(data["inflow"], 4),
                    "outflow_eth": round(data["outflow"], 4)
                })
        
        return {
            "flow_data": results,
            "period_minutes": minutes,
            "wallet_address": normalized_wallet
        }
    except Exception as flow_error:
        logger.exception(f"Failed to compute flow stats: {flow_error}")
        return {
            "flow_data": [],
            "period_minutes": minutes,
            "wallet_address": normalized_wallet,
            "error": "flow_stats_unavailable"
        }


# ==========================================
# USER WARNING SYSTEM (3 STRIKES)
# ==========================================

@app.post("/send-with-warning", tags=["Transaction"])
def send_eth_with_warning_system(
    payload: SendWithWarningRequest,
    database_session: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> Dict[str, Any]:
    """
    Enhanced send endpoint with 3-strike warning system.

    Flow:
    1. Check receiver risk
    2. If risky but not critical (50-80): Show warning, allow user to proceed
    3. If user proceeds despite warning: Record warning, increment count
    4. After 3 warnings: Auto-suspend sender account
    5. If critical (>80): Block immediately
    """
    sender = payload.sender.lower().strip()
    receiver = payload.receiver.lower().strip()
    amount = payload.amount
    force_proceed = payload.force_proceed  # User clicked "proceed anyway"

    if not sender or not receiver:
        raise HTTPException(status_code=400, detail="sender and receiver are required")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be positive")

    # Get sender's current warning count
    sender_wallet = database_session.query(Wallet).filter(Wallet.address == sender).first()
    if not sender_wallet:
        sender_wallet = Wallet(address=sender)
        database_session.add(sender_wallet)
        database_session.commit()
        database_session.refresh(sender_wallet)

    # Check if sender is already suspended
    if sender_wallet.account_status == 'suspended':
        raise HTTPException(
            status_code=403,
            detail="Your account is suspended due to multiple risk warnings. Contact support."
        )

    # Get current warning count for this sender
    warning_count = database_session.query(UserWarning).filter(
        UserWarning.wallet_address == sender
    ).count()

    # Shared AML verdict: same blacklist / alert / cached / live rules as /send.
    # Blocked transfers are recorded once, inside screen_verdict.
    verdict = screen_verdict(database_session, sender, receiver, amount)
    receiver_risk = verdict["risk"]
    receiver_status = verdict["account_status"]
    warning_count = verdict["warning_count"]

    # Critical risk (>80 or blacklisted) - Block immediately
    if verdict["action"] == "block":
        raise HTTPException(
            status_code=403,
            detail={
                "blocked": True,
                "reason": "Receiver is high-risk or blocked",
                "receiver_risk": receiver_risk,
                "receiver_status": receiver_status,
                "block_reason": verdict["reason"],
                "policy_rule": verdict["policy_rule"],
                "policy_version": verdict["policy_version"],
                "risk_threshold": verdict["threshold"],
            }
        )

    # Medium risk (50-80) - Show warning
    if receiver_risk >= 50 and not force_proceed:
        return {
            "status": "warning",
            "requires_confirmation": True,
            "receiver_risk": receiver_risk,
            "policy_rule": verdict["policy_rule"],
            "policy_version": verdict["policy_version"],
            "risk_threshold": verdict["threshold"],
            "current_warnings": warning_count,
            "max_warnings": 3,
            "message": f"⚠️ This wallet has a risk score of {receiver_risk}%. Are you sure you want to proceed?",
            "warning_text": f"You have {3 - warning_count} warnings remaining before account suspension."
        }

    # User chose to proceed despite warning
    if force_proceed and receiver_risk >= 50:
        # Record warning
        new_warning = UserWarning(
            wallet_address=sender,
            target_address=receiver,
            warning_type="RISK_IGNORED",
            risk_score=receiver_risk,
            user_action="ignored",
            warning_number=warning_count + 1
        )
        database_session.add(new_warning)
        warning_count += 1

        # Check if 3 strikes reached
        if warning_count >= 3:
            sender_wallet.account_status = 'suspended'
            sender_wallet.flagged_at = datetime.now(timezone.utc)
            sender_wallet.flagged_by = 'SYSTEM_AUTO_SUSPEND'
            sender_wallet.notes = f"{sender_wallet.notes or ''}\n[{datetime.now(timezone.utc).isoformat()}] Auto-suspended after 3 risk warnings."

            # Create alert for admin
            suspend_alert = Alert(
                wallet_address=sender,
                alert_type="USER_SUSPENDED",
                severity="HIGH",
                message=f"User account auto-suspended after ignoring 3 risk warnings. Last attempted transfer to {receiver}.",
                risk_score=receiver_risk,
                alert_metadata={
                    "warning_count": warning_count,
                    "last_target": receiver,
                    "last_risk": receiver_risk
                }
            )
            database_session.add(suspend_alert)
            database_session.commit()

            raise HTTPException(
                status_code=403,
                detail={
                    "suspended": True,
                    "reason": "Account suspended after 3 ignored risk warnings",
                    "warning_count": warning_count
                }
            )

        database_session.commit()

    # Proceed with transaction (low risk or user accepted warning)
    amount_wei = _wei_from_eth(amount)

    # Check balance
    sender_received_wei = database_session.query(
        func.coalesce(func.sum(Transaction.value), 0)
    ).filter(Transaction.to_address == sender).scalar()

    sender_sent_wei = database_session.query(
        func.coalesce(func.sum(Transaction.value), 0)
    ).filter(Transaction.from_address == sender).scalar()

    sender_balance_wei = int(sender_received_wei or 0) - int(sender_sent_wei or 0)

    if sender_balance_wei < amount_wei:
        raise HTTPException(status_code=400, detail="Insufficient balance")

    # Create transaction
    import uuid as uuid_module
    tx_hash = f"sim_{uuid_module.uuid4().hex}"
    receiver_wallet = database_session.query(Wallet).filter(Wallet.address == receiver).first()
    if not receiver_wallet:
        receiver_wallet = Wallet(address=receiver)
        database_session.add(receiver_wallet)
    tx = Transaction(
        tx_hash=tx_hash,
        from_address=sender,
        to_address=receiver,
        value=amount_wei,
        block_number=0,
        timestamp=datetime.now(timezone.utc),
        gas_price=0,
        gas_used=0,
        input_data="0x",
        status=1
    )
    database_session.add(tx)

    # Update wallets
    sender_wallet.total_value_sent = int(sender_wallet.total_value_sent or 0) + amount_wei
    sender_wallet.total_transactions = int(sender_wallet.total_transactions or 0) + 1
    sender_wallet.last_activity_at = datetime.now(timezone.utc)

    receiver_wallet.total_value_received = int(receiver_wallet.total_value_received or 0) + amount_wei
    receiver_wallet.total_transactions = int(receiver_wallet.total_transactions or 0) + 1
    receiver_wallet.last_activity_at = datetime.now(timezone.utc)

    database_session.commit()

    # Calculate new balance
    new_balance_wei = sender_balance_wei - amount_wei

    return {
        "status": "success",
        "tx_hash": tx_hash,
        "from": sender,
        "to": receiver,
        "amount_eth": amount,
        "receiver_risk_score": receiver_risk,
        "warning_count": warning_count,
        "sender_balance_eth": _eth_from_wei(new_balance_wei),
        "message": "Transaction completed successfully" + (f" (Warning #{warning_count} recorded)" if force_proceed and receiver_risk >= 50 else "")
    }


@app.post("/transfers/batch", tags=["Transaction"])
def batch_transfer(
    payload: BatchTransferRequest,
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Apply up to 100 verified transfers, all-or-nothing.

    Every item is validated and screened first. If any item is invalid or
    blocked, no transaction is written and the response lists the failures.
    Admin-only: batch transfers are bulk money movement.
    """
    transfers = payload.transfers
    if not transfers:
        raise HTTPException(status_code=400, detail="No transfers provided")
    if len(transfers) > 100:
        raise HTTPException(status_code=400, detail="Batch limit is 100 transfers")

    prepared: List[Dict[str, Any]] = []
    failures: List[Dict[str, Any]] = []
    for index, item in enumerate(transfers):
        from_addr = item.from_address.lower().strip()
        to_addr = item.to_address.lower().strip()
        amount = item.amount_eth
        if not from_addr or not to_addr or amount <= 0:
            failures.append(
                {
                    "index": index,
                    "from": from_addr,
                    "to": to_addr,
                    "amount_eth": amount,
                    "status": "invalid",
                    "error": "Missing or invalid fields",
                }
            )
            continue
        try:
            _validate_ethereum_address(from_addr)
            _validate_ethereum_address(to_addr)
            # Screening writes BlockedTransfer rows by design; pass
            # record_blocked=False so a failed pre-flight leaves the ledger and
            # blocked-transfer table untouched (all-or-nothing).
            screen_transfer(
                database_session, from_addr, to_addr, amount, record_blocked=False
            )
            _ensure_sufficient_balance(
                database_session, from_addr, _wei_from_eth(amount)
            )
        except HTTPException as error:
            failures.append(
                {
                    "index": index,
                    "from": from_addr,
                    "to": to_addr,
                    "amount_eth": amount,
                    "status": "blocked",
                    "error": error.detail,
                }
            )
            continue
        prepared.append(
            {"index": index, "from": from_addr, "to": to_addr, "amount_eth": amount}
        )

    if failures:
        database_session.rollback()
        return JSONResponse(
            status_code=400,
            content={
                "status": "error",
                "message": "Batch rejected; no transfers were applied",
                "total": len(transfers),
                "success_count": 0,
                "failed_count": len(failures),
                "failures": failures,
            },
        )

    results = []
    try:
        for item in prepared:
            result = _execute_single_transfer(
                database_session,
                item["from"],
                item["to"],
                item["amount_eth"],
                screen=False,
            )
            results.append({**result, "status": "success"})
    except HTTPException:
        database_session.rollback()
        raise
    except Exception:
        database_session.rollback()
        raise

    return {
        "total": len(transfers),
        "success_count": len(results),
        "failed_count": 0,
        "results": results,
    }


@app.get("/user/{wallet_address}/history", tags=["User"])
def get_user_history(
    wallet_address: str,
    current_user: Optional[User] = Depends(optional_auth),
    database_session: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get user's transaction history including blocked transfers, successful transactions, and warnings.
    """
    normalized_address = _validate_ethereum_address(wallet_address)

    # Get blocked transfers where user was the sender
    blocked = database_session.query(BlockedTransfer).filter(
        BlockedTransfer.sender_address == normalized_address
    ).order_by(BlockedTransfer.blocked_at.desc()).limit(50).all()

    # Get successful transactions (both sent and received)
    transactions = database_session.query(Transaction).filter(
        (Transaction.from_address == normalized_address) | (Transaction.to_address == normalized_address)
    ).order_by(Transaction.timestamp.desc().nullslast()).limit(50).all()

    # Get warnings for this wallet
    warnings = database_session.query(UserWarning).filter(
        UserWarning.wallet_address == normalized_address
    ).order_by(UserWarning.created_at.desc()).limit(20).all()

    return {
        "wallet_address": normalized_address,
        "blocked_transfers": [
            {
                "id": str(b.id),
                "sender_address": b.sender_address,
                "receiver_address": b.receiver_address,
                "amount_eth": _eth_from_wei(int(b.amount or 0)),
                "risk_score": float(b.risk_score or 0),
                "block_reason": b.block_reason,
                "user_warning_count": b.user_warning_count,
                "blocked_at": b.blocked_at.isoformat() if b.blocked_at else None
            }
            for b in blocked
        ],
        "successful_transactions": [
            {
                "id": str(tx.id),
                "tx_hash": tx.tx_hash,
                "from_address": tx.from_address,
                "to_address": tx.to_address,
                "value_eth": _eth_from_wei(int(tx.value or 0)),
                "direction": "sent" if tx.from_address == normalized_address else "received",
                "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
                "status": int(tx.status or 1),
                "is_flagged": bool(tx.is_flagged),
                "flag_reason": tx.flag_reason
            }
            for tx in transactions
        ],
        "warnings": [
            {
                "id": str(w.id),
                "wallet_address": w.wallet_address,
                "target_address": w.target_address,
                "warning_type": w.warning_type,
                "risk_score": float(w.risk_score or 0),
                "user_action": w.user_action,
                "warning_number": w.warning_number,
                "created_at": w.created_at.isoformat() if w.created_at else None
            }
            for w in warnings
        ],
        "summary": {
            "total_blocked": len(blocked),
            "total_transactions": len(transactions),
            "total_warnings": len(warnings),
            "warning_count": len([w for w in warnings if w.user_action == 'ignored'])
        }
    }


# ============================================================================
class OrganizationCreate(BaseModel):
    name: str
    slug: str
    contact_email: str
    is_active: bool = True
    category: Optional[str] = None
    tier: Optional[str] = None
    status: Optional[str] = "ACTIVE"
    sla: Optional[str] = None
    chains: Optional[List[str]] = None
    api_calls: int = 0

@app.get("/ops/system/audit/verify", tags=["System Admin"])
def verify_audit(
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Walk the audit hash chain and report the first broken sequence."""
    result = verify_audit_chain(database_session)
    return api_success(data=result, message="Audit chain verified", legacy=result)


@app.get("/evidence", tags=["Evidence"])
def list_decision_evidence(
    limit: int = 50,
    database_session: Session = Depends(get_db),
    _: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """List recent decision events with a fresh hash verification."""
    items = list_decision_events(database_session, limit=limit)
    return api_success(
        data={"count": len(items), "items": items},
        message="Decision evidence listed",
    )


@app.get("/evidence/{event_id}", tags=["Evidence"])
def get_decision_evidence(
    event_id: str,
    database_session: Session = Depends(get_db),
    _: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Return one decision event and re-compute its audit-chain hash."""
    event = verify_decision_event(database_session, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Decision event not found")
    return api_success(data=event, message="Decision evidence fetched")


@app.get("/ops/lab/scenarios", tags=["Lab"])
def get_lab_scenarios(
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    """List deterministic fixture scenarios available to the Lab."""
    items = list_scenarios()
    return api_success(data={"count": len(items), "items": items}, message="Scenarios listed")


@app.get("/ops/lab/scenarios/{scenario_id}", tags=["Lab"])
def get_lab_scenario(
    scenario_id: str,
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    try:
        scenario = get_scenario(scenario_id)
    except ScenarioError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return api_success(
        data={
            "id": scenario["id"],
            "description": scenario["description"],
            "wallet_count": len(scenario["wallets"]),
            "transaction_count": len(scenario["transactions"]),
            "expected": scenario["expected"],
        },
        message="Scenario fetched",
    )


@app.post("/ops/lab/scenarios/{scenario_id}/load", tags=["Lab"])
def load_lab_scenario(
    scenario_id: str,
    reset: bool = True,
    database_session: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    try:
        result = load_scenario(database_session, scenario_id, reset=reset)
    except ScenarioError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return api_success(
        data={
            "scenario_id": result["scenario"]["id"],
            "reset": result["reset"],
            "created_wallets": result["created_wallets"],
            "updated_wallets": result["updated_wallets"],
            "created_transactions": result["created_transactions"],
            "skipped_transactions": result["skipped_transactions"],
        },
        message="Scenario loaded",
    )


@app.post("/ops/lab/scenarios/{scenario_id}/reset", tags=["Lab"])
def reset_lab_scenario(
    scenario_id: str,
    database_session: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    if not SCENARIO_RE.match(scenario_id):
        raise HTTPException(status_code=400, detail="Invalid scenario id")
    result = reset_scenario(database_session, scenario_id)
    return api_success(data=result, message="Scenario reset")


@app.post("/ops/lab/eval", tags=["Lab"])
def run_lab_eval(
    payload: Dict[str, Any] = Body(default={}),
    database_session: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    """Run the scenario evaluation from the UI and persist a report.

    Thresholds default to the CLI values so a UI run and `scripts/eval_engine.py`
    agree. Synthetic fixtures only; the report says so in its own header.
    """
    from app import lab_runs

    scenarios = payload.get("scenarios")
    if scenarios is not None and not isinstance(scenarios, list):
        raise HTTPException(status_code=400, detail="scenarios must be a list of ids")
    try:
        result = lab_runs.run_eval(
            database_session,
            scenarios=[str(item) for item in scenarios] if scenarios else None,
            threshold=float(payload.get("threshold", 70.0)),
            min_wallet_f1=float(payload.get("min_wallet_f1", 0.5)),
            min_cluster_f1=float(payload.get("min_cluster_f1", 0.5)),
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return api_success(data=result, message="Engine evaluation complete")


@app.post("/ops/lab/load", tags=["Lab"])
def run_lab_load(
    payload: Dict[str, Any] = Body(default={}),
    database_session: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> Dict[str, Any]:
    """Run a bounded synthetic load test from the UI and persist a report.

    The wallet/sample counts are capped in `lab_runs` so UI calls cannot be
    turned into an unbounded load generator. Cleanup defaults to on: the seeded
    universe is removed before the response is returned.
    """
    from app import lab_runs

    try:
        result = lab_runs.run_load(
            database_session,
            wallets=int(payload.get("wallets", 10_000)),
            tx_per_wallet=int(payload.get("tx_per_wallet", 10)),
            scan_sample=int(payload.get("scan_sample", 50)),
            scenario_id=payload.get("scenario_id") or None,
            cleanup=bool(payload.get("cleanup", True)),
            max_error_rate=float(payload.get("max_error_rate", 0.05)),
            max_p95_ms=float(payload.get("max_p95_ms", 5000.0)),
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return api_success(data=result, message="Load test complete")


@app.get("/ops/lab/reports", tags=["Lab"])
def list_lab_reports(_: User = Depends(require_admin)) -> Dict[str, Any]:
    from app import lab_runs

    items = lab_runs.list_reports()
    return api_success(data={"count": len(items), "items": items}, message="Reports listed")


@app.get("/ops/lab/reports/{name}", tags=["Lab"])
def get_lab_report(name: str, _: User = Depends(require_admin)) -> Dict[str, Any]:
    from app import lab_runs

    payload = lab_runs.read_report(name)
    if payload is None:
        raise HTTPException(status_code=404, detail="Report not found")
    return api_success(data=payload, message="Report fetched")


@app.get("/ops/system/organizations", tags=["System Admin"])
def get_organizations(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Get all organizations from database without hardcoded fallbacks."""
    try:
        orgs = database_session.query(Organization).order_by(Organization.name).all()
        items = []
        for org in orgs:
            user_count = database_session.query(User).filter(User.organization_id == org.id).count()
            items.append({
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "category": org.category,
                "tier": org.tier,
                "status": org.status or ("Active" if org.is_active else "Suspended"),
                "api_calls": org.api_calls or 0,
                "sla": org.sla,
                "chains": org.chains,
                "contact_email": org.contact_email,
                "is_active": org.is_active,
                "users": user_count,
            })
        return {"count": len(items), "items": items}
    except Exception as e:
        logger.exception(f"Failed to fetch organizations: {e}")
        return {"count": 0, "items": [], "error": str(e)}

@app.post("/ops/system/organizations", tags=["System Admin"])
def create_organization(payload: OrganizationCreate, admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Create a new organization."""
    try:
        existing = database_session.query(Organization).filter(
            (Organization.name == payload.name) | (Organization.slug == payload.slug)
        ).first()
        if existing:
            raise HTTPException(status_code=400, detail="Organization with this name or slug already exists.")
            
        org = Organization(
            name=payload.name,
            slug=payload.slug,
            contact_email=payload.contact_email,
            is_active=payload.is_active,
            category=getattr(payload, "category", None),
            tier=getattr(payload, "tier", None),
            status=getattr(payload, "status", "ACTIVE") or "ACTIVE",
            sla=getattr(payload, "sla", None),
            chains=getattr(payload, "chains", None),
            api_calls=getattr(payload, "api_calls", 0) or 0,
            api_key=f"sk_live_{payload.slug}_{uuid.uuid4().hex[:6]}"
        )
        database_session.add(org)
        database_session.commit()
        database_session.refresh(org)
        return {
            "success": True,
            "organization": {
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "category": org.category,
                "tier": org.tier,
                "status": org.status or ("Active" if org.is_active else "Suspended"),
                "api_calls": org.api_calls or 0,
                "sla": org.sla,
                "chains": org.chains,
                "contact_email": org.contact_email,
                "is_active": org.is_active,
                "users": 0,
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Failed to create organization: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/ops/system/api-keys", tags=["System Admin"])
def get_api_keys(admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Get active API keys from organizations."""
    try:
        orgs = database_session.query(Organization).filter(Organization.api_key.is_not(None)).all()
        items = [
            {
                "id": str(org.id),
                "name": f"{org.name} Gateway",
                "key": org.api_key,
                "created": org.created_at.strftime("%Y-%m-%d") if org.created_at else datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                "usage": "0"
            }
            for org in orgs
        ]
        return {"count": len(items), "items": items}
    except Exception as e:
        logger.exception(f"Failed to fetch API keys: {e}")
        return {"count": 0, "items": [], "error": str(e)}

@app.post("/ops/system/api-keys", tags=["System Admin"])
def generate_api_key(org_id: str = Query(...), admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Generate or regenerate API key for an organization."""
    try:
        org = database_session.query(Organization).filter(Organization.id == org_id).first()
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        org.api_key = f"sk_live_{org.slug}_{uuid.uuid4().hex[:6]}"
        database_session.commit()
        return {
            "success": True,
            "key": {
                "id": str(org.id),
                "name": f"{org.name} Gateway",
                "key": org.api_key,
                "created": datetime.now().strftime("%Y-%m-%d"),
                "usage": "Low"
            }
        }
    except Exception as e:
        logger.exception(f"Failed to generate API key: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/ops/system/api-keys/{org_id}", tags=["System Admin"])
def revoke_api_key(org_id: str, admin: User = Depends(require_admin), database_session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Revoke (clear) API key for an organization."""
    try:
        try:
            uuid.UUID(str(org_id))
        except (ValueError, AttributeError, TypeError):
            raise HTTPException(status_code=404, detail="Organization not found")
        org = database_session.query(Organization).filter(Organization.id == org_id).first()
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        org.api_key = None
        database_session.commit()
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Failed to revoke API key: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/ops/system/webhooks/ping", tags=["System Admin"])
def ping_webhooks(
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Ping all configured webhook endpoints and report live delivery status.

    Endpoints are read from the ``WEBHOOK_PING_ENDPOINTS`` env var (comma
    separated). Falls back to the demo endpoints surfaced in the API Access
    panel when unset. Uses only the stdlib (``urllib``) so no extra deps ship.
    """
    import time
    import urllib.error
    import urllib.request
    from concurrent.futures import ThreadPoolExecutor

    default_urls = [
        "https://api.sentinel.network/v1/webhook",
        "https://api.techcombank.vn/aml-stream",
        "https://gbv.backup.endpoint/alerts",
    ]
    env = (os.environ.get("WEBHOOK_PING_ENDPOINTS") or "").strip()
    urls = [u.strip() for u in env.split(",") if u.strip()] if env else default_urls

    def _ping(u: str) -> Dict[str, Any]:
        start = time.time()
        try:
            req = urllib.request.Request(u, method="GET", headers={"User-Agent": "blockchain-ai-ops/1.0"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                return {
                    "url": u,
                    "ok": 200 <= resp.status < 300,
                    "status": resp.status,
                    "latency_ms": round((time.time() - start) * 1000),
                    "error": None,
                }
        except urllib.error.HTTPError as exc:
            return {"url": u, "ok": False, "status": exc.code, "latency_ms": round((time.time() - start) * 1000), "error": str(exc)}
        except Exception as exc:  # noqa: BLE001 - surface any transport failure
            return {"url": u, "ok": False, "status": 0, "latency_ms": round((time.time() - start) * 1000), "error": exc.__class__.__name__}

    with ThreadPoolExecutor(max_workers=min(6, max(1, len(urls)))) as pool:
        results = list(pool.map(_ping, urls))
    online = sum(1 for r in results if r["ok"])
    return {"success": True, "count": len(results), "online": online, "failed": len(results) - online, "results": results}


@app.put("/ops/system/organizations/{org_id}", tags=["System Admin"])
def update_organization(
    org_id: str,
    payload: Dict[str, Any] = Body(...),
    admin: User = Depends(require_admin),
    database_session: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Update editable fields for an organization (name, contact_email, is_active).

    The Organization id is a UUID; ``api_key``/``slug``/``is_active`` are managed
    through dedicated routes and are intentionally not mutated here from the UI.
    """
    try:
        try:
            uuid.UUID(str(org_id))
        except (ValueError, AttributeError, TypeError):
            raise HTTPException(status_code=404, detail="Organization not found")
        org = database_session.query(Organization).filter(Organization.id == org_id).first()
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        if payload.get("name") is not None:
            org.name = str(payload["name"])
        if payload.get("slug") is not None:
            org.slug = str(payload["slug"])
        if payload.get("contact_email") is not None:
            org.contact_email = payload["contact_email"]
        if payload.get("is_active") is not None:
            org.is_active = bool(payload["is_active"])
        if payload.get("category") is not None:
            org.category = payload["category"]
        if payload.get("tier") is not None:
            org.tier = payload["tier"]
        if payload.get("status") is not None:
            org.status = payload["status"]
        if payload.get("sla") is not None:
            org.sla = payload["sla"]
        if payload.get("chains") is not None:
            org.chains = payload["chains"]
        if "api_calls" in payload and payload.get("api_calls") is not None:
            org.api_calls = int(payload["api_calls"])
        database_session.commit()
        database_session.refresh(org)
        return {
            "success": True,
            "organization": {
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "category": org.category,
                "tier": org.tier,
                "status": org.status or ("Active" if org.is_active else "Suspended"),
                "api_calls": org.api_calls or 0,
                "sla": org.sla,
                "chains": org.chains,
                "contact_email": org.contact_email,
                "is_active": org.is_active,
                "created_at": org.created_at.isoformat() if org.created_at else None,
                "updated_at": org.updated_at.isoformat() if org.updated_at else None,
            },
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Failed to update organization: {e}")
        raise HTTPException(status_code=500, detail=str(e))



# ============================================================
# Ops system & AI/ML dashboard data sources
# Serve the Feature Store, Model Registry, Pipeline Ops,
# Data Integrity and Trade Terminal panels. Data already lives in
# feature_store_configs / model_registry / node_endpoints /
# pipeline_metrics / wallets tables — these routes only expose them.
# ============================================================

def _wallet_balance_eth(database_session: Session, address: str) -> float:
    received_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.to_address == address)
        .scalar()
    )
    sent_wei = (
        database_session.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.from_address == address)
        .scalar()
    )
    return _eth_from_wei(int(received_wei or 0) - int(sent_wei or 0))


def _wallet_to_account(wallet: Wallet, balance_eth: float) -> Dict[str, Any]:
    return {
        "address": wallet.address,
        "label": wallet.label,
        "entity_type": wallet.entity_type,
        "account_status": wallet.account_status,
        "risk_score": float(wallet.risk_score or 0),
        "balance_eth": balance_eth,
        "total_transactions": int(wallet.total_transactions or 0),
    }


@app.get("/accounts", tags=["Admin - Accounts"])
def get_accounts(
    limit: int = 20,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> List[Dict[str, Any]]:
    """Monitored wallet accounts for the trade terminal watchlist."""
    wallets = (
        database_session.query(Wallet)
        .order_by(Wallet.risk_score.desc())
        .limit(limit)
        .all()
    )
    return [_wallet_to_account(w, _wallet_balance_eth(database_session, w.address)) for w in wallets]


@app.get("/accounts/risky", tags=["Admin - Accounts"])
def get_risky_accounts(
    limit: int = 25,
    min_risk: float = 60,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> List[Dict[str, Any]]:
    """Risky wallet accounts (risk_score >= min_risk) for the trade terminal."""
    wallets = (
        database_session.query(Wallet)
        .filter(Wallet.risk_score >= min_risk)
        .order_by(Wallet.risk_score.desc())
        .limit(limit)
        .all()
    )
    return [_wallet_to_account(w, _wallet_balance_eth(database_session, w.address)) for w in wallets]


def _feature_item(c: FeatureStoreConfig) -> Dict[str, Any]:
    return {
        "id": str(c.id),
        "feature_key": c.feature_key,
        "enabled": c.enabled,
        "expression": c.expression,
        "owner_user_id": str(c.owner_user_id) if c.owner_user_id else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


@app.get("/ops/ai/feature-store", tags=["AI / ML"])
def get_feature_store(
    limit: int = 100,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    configs = (
        database_session.query(FeatureStoreConfig)
        .order_by(FeatureStoreConfig.updated_at.desc())
        .limit(limit)
        .all()
    )
    items = [_feature_item(c) for c in configs]
    return {"count": len(items), "items": items}


def _model_item(m: ModelRegistry) -> Dict[str, Any]:
    return {
        "id": str(m.id),
        "model_name": m.model_name,
        "version": m.version,
        "artifact_uri": m.artifact_uri,
        "framework": m.framework,
        "is_active": m.is_active,
        "promoted_by": str(m.promoted_by) if m.promoted_by else None,
        "promoted_at": m.promoted_at.isoformat() if m.promoted_at else None,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


@app.get("/ops/ai/model-registry", tags=["AI / ML"])
def get_model_registry(
    limit: int = 100,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    models = (
        database_session.query(ModelRegistry)
        .order_by(ModelRegistry.created_at.desc())
        .limit(limit)
        .all()
    )
    items = [_model_item(m) for m in models]
    return {"count": len(items), "items": items}


@app.get("/ops/ai/model-registry/active", tags=["AI / ML"])
def get_active_models(
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    models = (
        database_session.query(ModelRegistry)
        .filter(ModelRegistry.is_active)
        .order_by(ModelRegistry.created_at.desc())
        .all()
    )
    items = [_model_item(m) for m in models]
    return {"count": len(items), "items": items}


@app.get("/ops/system/node-endpoints", tags=["System Admin"])
def get_node_endpoints(
    only_active: bool = False,
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    q = database_session.query(NodeEndpoint).order_by(NodeEndpoint.priority.asc())
    if only_active:
        q = q.filter(NodeEndpoint.is_active)
    endpoints = q.all()
    items = [{
        "id": str(e.id),
        "provider_name": e.provider_name,
        "chain": e.chain,
        "endpoint_url": e.endpoint_url,
        "protocol": e.protocol,
        "priority": e.priority,
        "is_active": e.is_active,
        "health_status": e.health_status,
        "last_error": e.last_error,
        "last_checked_at": e.last_checked_at.isoformat() if e.last_checked_at else None,
        "latency_ms": None,
    } for e in endpoints]
    return {"count": len(items), "items": items}


@app.get("/ops/system/pipeline-metrics", tags=["System Admin"])
def get_pipeline_metrics(
    limit: int = 12,
    kind: str = Query(default="ingestion", pattern="^(ingestion|scan_fetch|all)$"),
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    # Default to block-ingestion samples; `kind=scan_fetch` returns the scanner's
    # own wallet-fetch timings, which are a different measurement.
    query = database_session.query(PipelineMetric)
    if kind == "scan_fetch":
        query = query.filter(PipelineMetric.block_number.is_(None))
    elif kind == "ingestion":
        query = query.filter(PipelineMetric.block_number.isnot(None))
    rows = query.order_by(PipelineMetric.inserted_at.desc()).limit(limit).all()
    items = [{
        "id": m.id,
        "chain": m.chain,
        # Rows without a block number are scanner wallet-fetch timings, not block
        # ingestion. Labelling them keeps the two out of one table's average.
        "kind": "ingestion" if m.block_number is not None else "scan_fetch",
        "block_number": int(m.block_number) if m.block_number is not None else None,
        "throughput_tps": float(m.throughput_tps) if m.throughput_tps is not None else None,
        "ingestion_latency_ms": m.ingestion_latency_ms,
        "decode_latency_ms": m.decode_latency_ms,
        "inserted_at": m.inserted_at.isoformat() if m.inserted_at else None,
    } for m in rows]
    return {"count": len(items), "items": items}


@app.get("/ops/system/pipeline-metrics/summary", tags=["System Admin"])
def get_pipeline_summary(
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    # Block-ingestion rows only: the scanner writes its own PipelineMetric rows
    # (no block number) and mixing them in would average two measurements.
    # Aggregated in SQL: pulling every row into Python took seconds at 68k rows,
    # on an endpoint the dashboard polls.
    total, avg_tps, avg_ingest, avg_decode, last_block = (
        database_session.query(
            func.count(PipelineMetric.id),
            func.avg(PipelineMetric.throughput_tps),
            func.avg(PipelineMetric.ingestion_latency_ms),
            func.avg(PipelineMetric.decode_latency_ms),
            func.max(PipelineMetric.block_number),
        )
        .filter(PipelineMetric.block_number.isnot(None))
        .one()
    )
    return {
        "total_points": int(total or 0),
        "avg_throughput_tps": round(float(avg_tps), 2) if avg_tps is not None else None,
        "avg_ingestion_latency_ms": round(float(avg_ingest), 1) if avg_ingest is not None else None,
        "avg_decode_latency_ms": round(float(avg_decode), 1) if avg_decode is not None else None,
        "last_block_number": int(last_block) if last_block is not None else None,
    }


def _data_integrity_report(database_session: Session) -> Dict[str, Any]:
    """Computed DB-first readiness report (matches frontend DataIntegrityReport)."""
    feature_count = database_session.query(FeatureStoreConfig).count()
    model_count = database_session.query(ModelRegistry).count()
    active_models = database_session.query(ModelRegistry).filter(ModelRegistry.is_active).count()
    node_count = database_session.query(NodeEndpoint).count()
    pipeline_points = database_session.query(PipelineMetric).count()
    diagnostic_rows = database_session.query(DiagnosticEvent).count()
    alert_count = database_session.query(Alert).count()
    case_count = database_session.query(TransactionCase).count()

    checks = [
        {"key": "feature_store", "ok": feature_count >= 5, "required_min": 5, "actual": feature_count, "owner_role": "ai_ml"},
        {"key": "model_registry", "ok": model_count >= 3, "required_min": 3, "actual": model_count, "owner_role": "ai_ml"},
        {"key": "active_models", "ok": active_models >= 1, "required_min": 1, "actual": active_models, "owner_role": "ai_ml"},
        {"key": "node_endpoints", "ok": node_count >= 2, "required_min": 2, "actual": node_count, "owner_role": "system"},
        {"key": "pipeline_metrics", "ok": pipeline_points >= 10, "required_min": 10, "actual": pipeline_points, "owner_role": "system"},
        {"key": "diagnostic_events", "ok": diagnostic_rows >= 1, "required_min": 1, "actual": diagnostic_rows, "owner_role": "system"},
        {"key": "alerts", "ok": alert_count >= 1, "required_min": 1, "actual": alert_count, "owner_role": "security"},
        {"key": "cases", "ok": case_count >= 1, "required_min": 1, "actual": case_count, "owner_role": "security"},
    ]
    missing = [
        {
            "key": c["key"],
            "owner_role": c["owner_role"],
            "required_min": c["required_min"],
            "actual": c["actual"],
            "severity": "medium",
            "recommended_next_step": (
                f"Configure at least {c['required_min']} real {c['key']} records; "
                "auto-fix will not fabricate them"
            ),
        }
        for c in checks if not c["ok"]
    ]
    overall_ok = len(missing) == 0
    counts = {
        "feature_store": feature_count,
        "model_registry": model_count,
        "active_models": active_models,
        "node_endpoints": node_count,
        "pipeline_metrics": pipeline_points,
        "diagnostic_events": diagnostic_rows,
        "alerts": alert_count,
        "cases": case_count,
    }
    return {
        "overall_ok": overall_ok,
        "counts": counts,
        "checks": checks,
        "missing_controls": missing,
        "role_readiness": {
            "overview": alert_count >= 1 and pipeline_points >= 10,
            "operations": node_count >= 2,
            "security": alert_count >= 1 and case_count >= 1,
            "compliance": True,
            "ai_ml": feature_count >= 5 and active_models >= 1,
            "system": node_count >= 2 and diagnostic_rows >= 1,
        },
    }


@app.get("/ops/system/data-integrity", tags=["System Admin"])
def get_data_integrity(
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    return _data_integrity_report(database_session)


@app.get("/ops/system/coverage", tags=["System Admin"])
def get_capability_coverage(
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Entity attribution + sanctions ingestion, measured and reported apart.

    Kept as separate blocks because they answer different questions and are
    missing for different reasons: attribution needs a licensed provider, the
    blacklist needs a sanctions feed. Reporting them as one "coverage" number
    would hide both gaps.
    """
    from app.coverage_report import entity_attribution_report, sanctions_ingestion_report

    return {
        "entity_attribution": entity_attribution_report(database_session),
        "sanctions_ingestion": sanctions_ingestion_report(database_session),
    }


@app.get("/ops/system/ingestion-lag", tags=["System Admin"])
def get_ingestion_lag(
    limit: int = Query(default=200, ge=1, le=2000),
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    """Chain-follow lag, separate from the pipeline's own processing latency."""
    from app.coverage_report import ingestion_lag_report

    return ingestion_lag_report(database_session, limit=limit)


@app.post("/ops/system/data-integrity/auto-fix", tags=["System Admin"])
def auto_fix_data_integrity(
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    # Auto-fix may repair derived state, but must never invent seed rows: a
    # missing model/feature is real evidence of an unconfigured engine, not a
    # condition to paper over. The integrity report below stays truthful.
    fixed: list[str] = []
    active_count = (
        database_session.query(ModelRegistry).filter(ModelRegistry.is_active).count()
    )
    if active_count < 1:
        model = database_session.query(ModelRegistry).first()
        if model:
            model.is_active = True
            fixed.append(f"activated model {model.model_name}")
    database_session.commit()
    return {"ok": True, "fixed": fixed}


@app.get("/ops/system/data-integrity/export", tags=["System Admin"])
def export_data_integrity(
    format: str = "json",
    database_session: Session = Depends(get_db),
    current_user: User = Depends(admin_or_analyst),
) -> Dict[str, Any]:
    import csv as _csv
    import io as _io
    report = _data_integrity_report(database_session)
    if format == "csv":
        buf = _io.StringIO()
        writer = _csv.DictWriter(buf, fieldnames=["key", "owner_role", "required_min", "actual", "ok"])
        writer.writeheader()
        for c in report["checks"]:
            writer.writerow(c)
        return {"data": {"filename": "data_integrity.csv", "csv": buf.getvalue()}}
    return {"data": {"filename": "data_integrity.json", "report": report}}


def _risk_level_from_score(score: float) -> str:
    """Keep the API bands aligned with the detection engine (90/70/50)."""
    if score >= 90:
        return "CRITICAL"
    if score >= 70:
        return "HIGH"
    if score >= 50:
        return "MEDIUM"
    return "LOW"


@app.get("/analyze/{address}", tags=["Analysis"])
def analyze_wallet(
    address: str,
    database_session: Session = Depends(get_db),
    current_user: Optional[User] = Depends(optional_auth),
) -> Dict[str, Any]:
    """Risk analysis for a single wallet (used by Stress scan + wallet insights).

    Now runs the real local pipeline (heuristics + RandomForest + deep scan)
    instead of only reading the (previously always-empty) risk_assessments
    table. Kept additive so existing callers keep their keys.
    """
    normalized = _validate_ethereum_address(address)
    wallet = database_session.query(Wallet).filter(Wallet.address == normalized).first()
    if not wallet:
        raise HTTPException(status_code=404, detail="Wallet not found")

    data = run_wallet_scan(
        database_session,
        normalized,
        persist=False,
        force=True,
    )
    payload: Dict[str, Any] = dict(data)
    # Legacy shape: `details` used to be the risk_assessments JSON blob.
    details = data.get("details") or {}
    payload["details"] = details.get("breakdown") or {}
    payload["recent_transactions"] = []
    payload["risk_score"] = round(float(data.get("risk_score") or 0), 2)
    payload["risk_level"] = data.get("risk_level") or _risk_level_from_score(
        payload["risk_score"]
    )
    return payload


# ============================================================
# Stress-test orchestration routes (demo / evaluation harness)
# Mounted here at the end so the router is registered after the
# app factory. No circular import: stress_service does not import
# from app.main.
# ============================================================
from app.services.stress_service import router as stress_router  # noqa: E402
app.include_router(stress_router)
