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

"""Background wallet scanner service for continuous risk monitoring.

Enhanced with:
- Retry logic with exponential backoff
- Structured logging for production
- Graceful shutdown handling
- Health check endpoint support
"""

import logging
import time
import random
import signal
import sys
from datetime import datetime, timezone
from functools import wraps
from typing import Optional, Callable, Any

from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from app.core.database import SessionLocal, engine, Base, ensure_schema
from app.models.models import Wallet, Blacklist
from ai.ai_engine import MultiAgentDetectionEngine
from app.services.persistence import persist_transactions
import os


logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s | %(levelname)-8s | %(name)s | %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)
logger = logging.getLogger('scanner')


SCAN_INTERVAL_SECONDS = 3
ALERT_RISK_THRESHOLD = 80
# Safety gates for the score-calibration rollout. The Decimal/ensemble fixes
# can move many wallets from LOW to HIGH, so writes are OFF by default: the
# scanner only logs until an operator reviews the backfill distribution and
# explicitly sets these env vars to true.
SCANNER_WRITE_ENABLED = os.getenv("SCANNER_WRITE_ENABLED", "false").lower() in (
    "1", "true", "yes", "on",
)
AUTO_STATUS_ENABLED = os.getenv("AUTO_STATUS_ENABLED", "false").lower() in (
    "1", "true", "yes", "on",
)
MAX_RETRIES = 3
INITIAL_RETRY_DELAY = 1.0
MAX_RETRY_DELAY = 30.0


_shutdown_requested = False


def retry_with_backoff(
    max_retries: int = MAX_RETRIES,
    initial_delay: float = INITIAL_RETRY_DELAY,
    max_delay: float = MAX_RETRY_DELAY,
    exceptions: tuple = (Exception,)
) -> Callable:
    """
    Decorator for retry logic with exponential backoff.

    Args:
        max_retries: Maximum number of retry attempts
        initial_delay: Initial delay between retries in seconds
        max_delay: Maximum delay cap
        exceptions: Tuple of exceptions to catch and retry
    """
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrapper(*args, **kwargs) -> Any:
            delay = initial_delay
            last_exception = None

            for attempt in range(max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except exceptions as e:
                    last_exception = e
                    if attempt < max_retries:
                        logger.warning(
                            f"[RETRY] {func.__name__} failed (attempt {attempt + 1}/{max_retries + 1}): {e}"
                        )
                        time.sleep(delay)
                        delay = min(delay * 2, max_delay) 
                    else:
                        logger.error(f"[FAILED] {func.__name__} exhausted all retries: {e}")

            raise last_exception
        return wrapper
    return decorator


def signal_handler(signum, frame):
    """Handle shutdown signals gracefully."""
    global _shutdown_requested
    signal_name = signal.Signals(signum).name
    logger.info(f"Received {signal_name}, initiating graceful shutdown...")
    _shutdown_requested = True


def get_random_target_wallet(session: Session) -> str:
    """
    Select a wallet address to scan.

    Prioritizes blacklisted wallets, falls back to random generation.

    Args:
        session: Database session

    Returns:
        Wallet address string
    """
   
    total_wallets = session.query(Wallet).count()
    if total_wallets > 0:
        offset_idx = random.randint(0, max(0, total_wallets - 1))
        target_wallet = session.query(Wallet.address).offset(offset_idx).limit(1).scalar()
        if target_wallet:
            return target_wallet

    blacklist_address = session.query(Blacklist.address).limit(1).scalar()
    if blacklist_address:
        return blacklist_address

   
    return ""


def create_alert(session: Session, wallet_address: str, risk_score: float, risk_level: str) -> None:
    """
    Create alert record in database for high-risk wallet detection.
    """
    if not SCANNER_WRITE_ENABLED:
        logger.info(
            f"SCANNER_WRITE_DISABLED | address={wallet_address} | risk={risk_score}%"
        )
        return

    wallet = session.query(Wallet).filter(Wallet.address == wallet_address).first()
    if not wallet:
        wallet = Wallet(address=wallet_address)
        session.add(wallet)

    wallet.risk_score = max(float(wallet.risk_score or 0.0), float(risk_score or 0.0))
    wallet.last_activity_at = datetime.now(timezone.utc)
    wallet.updated_at = datetime.now(timezone.utc)

   
    if AUTO_STATUS_ENABLED:
        if risk_score >= 90:
            wallet.account_status = 'frozen'
            wallet.flagged_at = datetime.now(timezone.utc)
            wallet.flagged_by = 'SCANNER_AUTO_FREEZE'
            logger.warning(f"WALLET_FROZEN | address={wallet_address} | risk={risk_score}%")
        elif risk_score >= 80:
            if wallet.account_status not in ['frozen']:
                wallet.account_status = 'suspended'
                wallet.flagged_at = datetime.now(timezone.utc)
                wallet.flagged_by = 'SCANNER_AUTO_SUSPEND'
                logger.warning(f"WALLET_SUSPENDED | address={wallet_address} | risk={risk_score}%")
        elif risk_score >= 50:
            if wallet.account_status not in ['frozen', 'suspended']:
                wallet.account_status = 'under_review'
                logger.info(f"WALLET_REVIEW | address={wallet_address} | risk={risk_score}%")

    session.commit()
    logger.info(f"WALLET_STATUS_UPDATED | address={wallet_address} | risk={risk_score}%")

   
    from app.models.models import Alert as AlertModel
    try:
        alert = AlertModel(
            wallet_address=wallet_address,
            alert_type="HIGH_RISK_DETECTION",
            severity=risk_level,
            message=f"Autonomous Scanner detected high-risk activity ({risk_score}%) from wallet {wallet_address}",
            risk_score=float(risk_score),
            chain_id="ethereum",
        )
        session.add(alert)
        session.commit()
        logger.info(f"ALERT_INSERTED | wallet={wallet_address}")
    except Exception as e:
        logger.warning(f"ALERT_DB_INSERT_FAILED | {e}")
        session.rollback()


@retry_with_backoff(max_retries=2, exceptions=(Exception,))
def fetch_transactions_with_retry(wallet_address: str) -> list:
    """Fetch wallet transactions from DB only.

    The caller (scan_wallet) already queries the DB first; this function
    returns empty since there is no live chain data source anymore.
    """
    return []

def scan_wallet(session: Session, wallet_address: str) -> Optional[dict]:
    """
    Perform risk assessment on a wallet address.

    Args:
        session: Database session
        wallet_address: Address to scan

    Returns:
        Risk result dict or None if skipped
    """
    if not wallet_address:
        return None

    start_time = time.time()
    try:
        from app.models.models import Transaction
        db_txs = session.query(Transaction).filter(
            (Transaction.from_address == wallet_address) | (Transaction.to_address == wallet_address)
        ).order_by(Transaction.timestamp.desc()).limit(500).all()
        
        if db_txs:
            transactions = [
                {"tx_hash": tx.tx_hash,
                 "from_address": (tx.from_address or "").lower(),
                 "to_address": (tx.to_address or "").lower(),
                 # Explicit wei, so a float value cannot be re-read as ETH.
                 "value_wei": float(tx.value or 0),
                 "value": float(tx.value or 0), "block_number": tx.block_number,
                 "timestamp": tx.timestamp, "chain": tx.chain_id or "ethereum",
                 "chain_id": tx.chain_id or "ethereum",
                 "is_flagged": bool(tx.is_flagged), "flag_reason": tx.flag_reason}
                for tx in db_txs
            ]
        else:
            transactions = fetch_transactions_with_retry(wallet_address)
            persist_transactions(session, transactions, wallet_address)
    except Exception as e:
        logger.error(f"FETCH_FAILED | address={wallet_address[:10]}... | error={e}")
        return None

    fetch_time = time.time() - start_time

   
    try:
        from app.models.models import PipelineMetric
        current_time = time.time()
        total_ingest_time = current_time - start_time
        metric = PipelineMetric(
            chain="ethereum",
            throughput_tps=1.0 / total_ingest_time if total_ingest_time > 0 else 0,
            ingestion_latency_ms=int(fetch_time * 1000),
            decode_latency_ms=int((total_ingest_time - fetch_time) * 1000),
        )
        session.add(metric)
        session.commit()
    except Exception as e:
        logger.warning(f"FAILED_TO_RECORD_PIPELINE_METRIC | {e}")
        session.rollback()

    try:
        ai_engine = MultiAgentDetectionEngine(database_session=session)
        risk_result = ai_engine.analyze_wallet(wallet_address, transactions)
        risk_score = risk_result["total_score"]
        risk_level = risk_result["risk_level"]
        model_used = risk_result.get("model", "unknown")

        # Persist the assessment so the wallet drill-down has a real history
        # (risk_assessments was previously never written to).
        if SCANNER_WRITE_ENABLED:
            try:
                from app.wallet_intelligence import (
                    build_details,
                    confidence_for,
                    persist_scan_result,
                )

                wallet_row = (
                    session.query(Wallet)
                    .filter(Wallet.address == wallet_address)
                    .first()
                )
                if wallet_row is not None:
                    model_health = {}
                    try:
                        model_health = ai_engine.ml_predictor.health()
                    except Exception:
                        model_health = {}
                    details = build_details(risk_result, transactions, model_health)
                    persist_scan_result(
                        session,
                        wallet_row,
                        risk_result,
                        details,
                        confidence=confidence_for(risk_result, len(transactions)),
                        feature_count=int((model_health or {}).get("n_features") or 0),
                    )
                    logger.info(
                        f"ASSESSMENT_PERSISTED | address={wallet_address[:10]}... | "
                        f"score={risk_score}%"
                    )
            except Exception as persist_error:
                logger.warning(f"ASSESSMENT_PERSIST_FAILED | {persist_error}")
                session.rollback()

        total_time = time.time() - start_time
        logger.info(
            f"SCAN_COMPLETE | address={wallet_address[:10]}... | "
            f"risk={risk_score}% | level={risk_level} | model={model_used} | time={total_time:.2f}s"
        )

        if risk_score >= ALERT_RISK_THRESHOLD:
            create_alert(session, wallet_address, risk_score, risk_level)

        return risk_result

    except Exception as e:
        logger.error(f"ANALYSIS_FAILED | address={wallet_address[:10]}... | error={e}")
        return None




def main():
    """Main scanner loop with graceful shutdown support."""
   
    signal.signal(signal.SIGINT, signal_handler)
    signal.signal(signal.SIGTERM, signal_handler)

    logger.info("=" * 60)
    logger.info("SCANNER_STARTING | Blockchain Risk Scanner v2.0")
    logger.info(f"CONFIG | interval={SCAN_INTERVAL_SECONDS}s | threshold={ALERT_RISK_THRESHOLD}%")
    logger.info("=" * 60)

    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema()
    except Exception as error:
        logger.warning(f"Database initialization skipped or failed: {error}")

   
   
   
   
   

    scan_count = 0
    error_count = 0
    alert_count = 0

    while not _shutdown_requested:
        scan_count += 1
        session = None

        try:
            session = SessionLocal()
            target_wallet = get_random_target_wallet(session)

            if not target_wallet:
                logger.debug(f"SCAN_SKIP | reason=no_wallets_available | scan={scan_count}")
            else:
                logger.info(f"SCAN_START | scan={scan_count} | target={target_wallet[:10]}...")
                result = scan_wallet(session, target_wallet)

                if result and result.get("total_score", 0) >= ALERT_RISK_THRESHOLD:
                    alert_count += 1

        except SQLAlchemyError as db_error:
            error_count += 1
            logger.error(f"DATABASE_ERROR | scan={scan_count} | error={db_error}")
            if session:
                session.rollback()

        except Exception as scan_error:
            error_count += 1
            logger.error(f"SCAN_ERROR | scan={scan_count} | error={scan_error}")

        finally:
            if session:
                session.close()

       
        if scan_count % 10 == 0:
            logger.info(
                f"STATS | scans={scan_count} | errors={error_count} | alerts={alert_count}"
            )

       
        for _ in range(SCAN_INTERVAL_SECONDS):
            if _shutdown_requested:
                break
            time.sleep(1)

   
    logger.info("=" * 60)
    logger.info(f"SCANNER_STOPPED | total_scans={scan_count} | errors={error_count} | alerts={alert_count}")
    logger.info("=" * 60)
    sys.exit(0)


if __name__ == "__main__":
    main()
