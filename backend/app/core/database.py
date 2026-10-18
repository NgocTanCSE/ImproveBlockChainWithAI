"""Database connection and session management."""

import logging
import os
import shutil
import threading
import time
from pathlib import Path
from typing import Generator, Optional

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine.url import make_url
from sqlalchemy.orm import sessionmaker, declarative_base, Session

from app.core.config import DATABASE_URL

logger = logging.getLogger(__name__)

_DATABASE_BACKEND = make_url(DATABASE_URL).get_backend_name()
_IS_SQLITE = _DATABASE_BACKEND == "sqlite"

if _IS_SQLITE and DATABASE_URL.startswith("sqlite:////"):
    sqlite_file = DATABASE_URL.replace("sqlite:////", "/", 1)
    Path(sqlite_file).parent.mkdir(parents=True, exist_ok=True)

_engine_kwargs = {"pool_pre_ping": True}
if _IS_SQLITE:
    _engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
else:
    _engine_kwargs["pool_size"] = 10
    _engine_kwargs["max_overflow"] = 20
    _engine_kwargs["pool_recycle"] = 3600

engine = create_engine(
    DATABASE_URL,
    **_engine_kwargs,
)


# On HF Spaces (overlay FS), the entrypoint forces SQLite journal_mode=DELETE
# because WAL sidecar files (-wal/-shm) are unreliable on overlay FS.
# We still set busy_timeout so concurrent writers don't get Immediate-Error
# but instead retry until the lock is released.  The timeout is 30 seconds
# (matching the connect_args["timeout"] above).
if _IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        try:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA busy_timeout = 30000")
            cursor.execute("PRAGMA journal_mode = DELETE")
            cursor.close()
        except Exception:
            pass  # pragma: no cover — best-effort pragma tuning

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()

# Serializes SQLite recovery so concurrent workers don't race on file deletion.
_sqlite_recovery_lock = threading.Lock()


def _get_sqlite_db_path() -> Optional[str]:
    """Extract the on-disk SQLite database file path from DATABASE_URL.

    Returns None for non-SQLite backends, in-memory databases, or unparseable URLs.
    """
    if not _IS_SQLITE:
        return None
    try:
        db_url = make_url(DATABASE_URL)
        db_path = db_url.database
        if db_path and db_path != ":memory:" and not db_path.startswith("file:"):
            return db_path
    except Exception:
        pass
    return None


def _is_sqlite_db_corrupt() -> bool:
    """Return True if the SQLite database file exists and fails PRAGMA integrity_check."""
    db_path = _get_sqlite_db_path()
    if not db_path or not Path(db_path).exists():
        return False
    try:
        import sqlite3
        conn = sqlite3.connect(db_path, timeout=30)
        try:
            # First line: "file is not a database" can happen if the overlay
            # FS wrote garbage or a stale WAL header. We need to also catch
            # this case, not just integrity_check != "ok".
            try:
                result = conn.execute("PRAGMA integrity_check").fetchone()
                if result is None or str(result[0]).lower() != "ok":
                    return True
            except sqlite3.DatabaseError as db_err:
                # "file is not a database", "database disk image is malformed", etc.
                err_str = str(db_err).lower()
                if "not a database" in err_str or "malformed" in err_str:
                    return True
                # Other DatabaseError — treat as corrupt to be safe
                return True
            return False
        finally:
            conn.close()
    except Exception:
        # If we cannot even open the file, treat it as corrupt.
        return True


def _recover_sqlite_db() -> bool:
    """Detect and recover from a corrupt SQLite database (HF Spaces overlay FS).

    HF Spaces persists SQLite at /data/blockchain_local.db and runs multiple
    writers (uvicorn + scanner + auto-assign + feedback-retrain). When the
    container is killed mid-write (scale-to-zero, OOM kill), the database can
    be left as "database disk image is malformed".

    This function:
      1. Checks PRAGMA integrity_check on the existing file.
      2. If corrupt, disposes all engine connections, backs up the corrupt
         file, removes stale sidecar files (-wal/-shm/-journal), and deletes
         the corrupt database.
      3. Recreates the schema via Base.metadata.create_all so the next session
         finds all tables.

    Returns True when recovery was performed.
    """
    if not _IS_SQLITE:
        return False

    db_path = _get_sqlite_db_path()
    if not db_path:
        return False

    with _sqlite_recovery_lock:
        # Re-check inside the lock to avoid racing with a concurrent recovery.
        if not Path(db_path).exists() or not _is_sqlite_db_corrupt():
            return False

        # Close every pooled connection before touching the file.
        try:
            engine.dispose()
        except Exception:
            pass

        # Remove SQLite sidecar files that a prior broken WAL-mode run may have
        # left behind on the overlay FS.
        for suffix in ("-wal", "-shm", "-journal", "-sync", "-ckpt"):
            sidecar = db_path + suffix
            try:
                Path(sidecar).unlink(missing_ok=True)
            except Exception:
                pass

        # Back up the corrupt file for forensic analysis, then truncate it IN-PLACE.
        # CRITICAL: We truncate (os.truncate to 0) instead of delete+recreate so
        # the overlay FS keeps the SAME inode. Deleting the file on overlay FS
        # causes "disk I/O error" for ~20-30 seconds while the kernel reconciles
        # the stale inode — that wipes out the re-seed. Truncation preserves the
        # inode and avoids the settling delay entirely.
        backup_path = f"{db_path}.corrupt.{int(time.time())}"
        try:
            shutil.copy2(db_path, backup_path)
            logger.warning(
                "SQLite database was corrupt; backed up to %s — file truncated "
                "in-place and schema will be recreated from the ORM models.",
                backup_path,
            )
        except Exception as copy_error:
            logger.error(
                "Could not back up corrupt SQLite DB (%s); truncating in-place only.",
                copy_error,
            )
        try:
            # Truncate to 0 bytes — this preserves the inode so the overlay FS
            # doesn't need to settle, and SQLite will treat the file as a fresh
            # empty database on the next connect.
            fd = os.open(db_path, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644)
            os.close(fd)
        except Exception as trunc_error:
            logger.error("Could not truncate corrupt SQLite DB file: %s", trunc_error)
            try:
                Path(db_path).unlink(missing_ok=True)
            except Exception as rm_error:
                logger.error("Could not remove corrupt SQLite DB file: %s", rm_error)
                return False

        # On HF Spaces overlay FS, removing a file leaves a stale inode that
        # causes "disk I/O error" for ~5-10 seconds. Sleep so the kernel/fs
        # settles before create_all / re-seed try to create a new file.
        for _wait in range(5):
            time.sleep(1)
            if Path(db_path).exists():
                continue  # File should NOT exist yet — keep waiting
            # Quick test: try creating then removing a temp file in the same dir
            try:
                test_path = db_path + ".fs_ready_test"
                with open(test_path, "w") as f:
                    f.write("ok")
                Path(test_path).unlink(missing_ok=True)
                break
            except Exception:
                continue

        # Recreate tables so subsequent sessions find a valid schema.
        from app.models import models  # noqa: F401
        try:
            Base.metadata.create_all(bind=engine)
            logger.info("SQLite schema recreated after corruption recovery.")
        except Exception as create_error:
            logger.error("Could not recreate SQLite schema after recovery: %s", create_error)

        return True


def _reseed_after_recovery() -> None:
    """Re-populate the wallet universe after a destructive SQLite recovery.

    Called from ``get_db()`` and ``stress_service.get_accounts`` when corruption
    is detected at runtime on HF Spaces.  ``_recover_sqlite_db()`` deletes the
    corrupt file and recreates the schema; this function then re-runs the
    10K wallet seed + policy rules so that subsequent requests (including any
    frontend retry) find data instead of empty tables.

    The seed is idempotent (checks row counts before inserting), so calling
    it when the DB already has data is a no-op.
    """
    try:
        from seed_10k_universe import seed_universe, seed_policy_rules, seed_investigation_cases
        # Re-create schema one more time (idempotent) — recovery may have
        # failed on a prior create_all; create_all is a no-op for existing tables.
        Base.metadata.create_all(bind=engine)
        from app.models import models  # noqa: F401

        session = SessionLocal()
        try:
            seed_policy_rules(session)
            seed_investigation_cases(session)
            seed_universe()
            logger.info("Database re-seeded after recovery (%d wallets).",
                        session.query(models.Wallet).count())
        finally:
            session.close()
    except Exception as seed_error:
        logger.error(f"Post-recovery re-seed failed: {seed_error}")


def ensure_schema() -> None:
    """Best-effort schema migrations for dev environments.

    This project does not currently use Alembic migrations. The Postgres volume may
    persist across runs, so columns added in ORM models might be missing in the DB.

    Currently ensures:
    - `transactions.status` exists (SMALLINT, default 1)
    - `transactions.normalized_risk_score` exists (NUMERIC(3,2), 0.00-1.00)
    - `transactions.case_status` exists (PENDING/VERIFIED/FRAUD/IGNORED)
    - `transactions.assigned_to` exists (UUID)
    - `transactions.updated_at` exists (TIMESTAMPTZ)
    - `alerts.metadata` exists (JSONB)
    - `alerts.acknowledged` is BOOLEAN (casts from 'true'/'false' strings if needed)
    - `alerts.acknowledged_at` exists (TIMESTAMPTZ)
    - `alerts.acknowledged_by` exists (VARCHAR)
    - `blacklist.severity` exists
    - `blacklist.is_active` exists
    - `blacklist.verified_at` exists (TIMESTAMPTZ)
    - `blacklist.expires_at` exists (TIMESTAMPTZ)
    """
    # Import models locally to ensure they are registered with Base before create_all
    from app.models import models # noqa: F401

    # ── SQLite corruption recovery (HF Spaces overlay FS) ──────────────
    # HF Spaces persists SQLite at /data/blockchain_local.db and runs multiple
    # writers (uvicorn + scanner + auto-assign + feedback-retrain). When the
    # container is killed mid-write (scale-to-zero, OOM), the database can be
    # left as "database disk image is malformed". Recover BEFORE create_all so
    # the app always starts from a clean schema instead of 500-ing on every
    # query against a corrupt file.
    if _IS_SQLITE:
        if _recover_sqlite_db():
            logger.info("SQLite database recovered; schema recreated from scratch.")
        else:
            # Even when not corrupt, clear stale WAL/SHM sidecars that a prior
            # broken WAL-mode run may have left behind on the overlay FS.
            _db_path = _get_sqlite_db_path()
            if _db_path:
                for suffix in ("-wal", "-shm", "-journal"):
                    try:
                        Path(_db_path + suffix).unlink(missing_ok=True)
                    except Exception:
                        pass

    # Create tables if they don't exist (works for both SQLite and Postgres)
    try:
        Base.metadata.create_all(bind=engine)
    except Exception as error:
        logger.warning("Database metadata create_all skipped or failed: %s", error)

    if _IS_SQLITE:
        logger.info("SQLite backend detected; skipping Postgres-specific ALTER TABLE migrations")
        return

    try:
        with engine.begin() as connection:
            # Ensure core table exists in long-lived dev volumes where create_all may have been skipped.
            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS alerts (
                        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                        wallet_address VARCHAR(255) NOT NULL,
                        alert_type VARCHAR(100) NOT NULL,
                        severity VARCHAR(20) NOT NULL,
                        message TEXT NOT NULL,
                        risk_score DOUBLE PRECISION,
                        metadata JSONB,
                        detected_at TIMESTAMPTZ DEFAULT NOW(),
                        acknowledged BOOLEAN DEFAULT false,
                        acknowledged_at TIMESTAMPTZ,
                        acknowledged_by VARCHAR(255)
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_alerts_wallet ON alerts (wallet_address)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_alerts_detected ON alerts (detected_at DESC)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS blacklist (
                        id UUID PRIMARY KEY,
                        address VARCHAR(255) NOT NULL UNIQUE,
                        category VARCHAR(100),
                        source VARCHAR(255),
                        description TEXT,
                        severity VARCHAR(20) DEFAULT 'HIGH',
                        is_active BOOLEAN DEFAULT true,
                        reported_at TIMESTAMPTZ DEFAULT NOW(),
                        verified_at TIMESTAMPTZ,
                        expires_at TIMESTAMPTZ
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_blacklist_address ON blacklist (address)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS blocked_transfers (
                        id UUID PRIMARY KEY,
                        sender_address VARCHAR(255) NOT NULL,
                        receiver_address VARCHAR(255) NOT NULL,
                        amount NUMERIC(78,0) NOT NULL,
                        risk_score DOUBLE PRECISION,
                        block_reason VARCHAR(100) NOT NULL,
                        user_warning_count INTEGER DEFAULT 0,
                        sender_user_id UUID,
                        blocked_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_blocked_transfers_blocked_at ON blocked_transfers (blocked_at DESC)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS audit_logs (
                        id UUID PRIMARY KEY,
                        action_type VARCHAR(50) NOT NULL,
                        entity_type VARCHAR(50) NOT NULL,
                        entity_id UUID,
                        user_identifier VARCHAR(255),
                        ip_address INET,
                        details JSONB,
                        timestamp TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs (timestamp DESC)"))

            # Multi-tenant tables
            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS organizations (
                        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                        name VARCHAR(255) NOT NULL,
                        slug VARCHAR(100) NOT NULL UNIQUE,
                        api_key VARCHAR(255) UNIQUE,
                        is_active BOOLEAN DEFAULT true,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        updated_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS usage_logs (
                        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                        organization_id UUID REFERENCES organizations(id),
                        user_id UUID,
                        endpoint VARCHAR(255),
                        method VARCHAR(10),
                        status_code INTEGER,
                        response_time_ms INTEGER,
                        ip_address VARCHAR(45),
                        user_agent TEXT,
                        timestamp TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_usage_logs_org ON usage_logs (organization_id)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_usage_logs_time ON usage_logs (timestamp DESC)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS node_endpoints (
                        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                        provider_name VARCHAR(100) NOT NULL,
                        chain VARCHAR(50) NOT NULL,
                        endpoint_url VARCHAR(1024) NOT NULL,
                        protocol VARCHAR(20) NOT NULL DEFAULT 'http',
                        priority INTEGER NOT NULL DEFAULT 100,
                        is_active BOOLEAN DEFAULT true,
                        health_status VARCHAR(20) NOT NULL DEFAULT 'unknown',
                        last_error TEXT,
                        last_checked_at TIMESTAMPTZ,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        updated_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_node_endpoints_chain ON node_endpoints (chain)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_node_endpoints_active ON node_endpoints (is_active)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS pipeline_metrics (
                        id BIGSERIAL PRIMARY KEY,
                        chain VARCHAR(50) NOT NULL,
                        block_number BIGINT,
                        throughput_tps NUMERIC(10,2),
                        ingestion_latency_ms INTEGER,
                        decode_latency_ms INTEGER,
                        inserted_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_pipeline_metrics_inserted_at ON pipeline_metrics (inserted_at DESC)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS feature_store_configs (
                        id UUID PRIMARY KEY,
                        feature_key VARCHAR(100) NOT NULL UNIQUE,
                        enabled BOOLEAN DEFAULT true,
                        expression TEXT,
                        organization_id UUID REFERENCES organizations(id),
                        owner_user_id UUID,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        updated_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS model_registry (
                        id UUID PRIMARY KEY,
                        model_name VARCHAR(100) NOT NULL,
                        version VARCHAR(50) NOT NULL,
                        artifact_uri VARCHAR(1024) NOT NULL,
                        framework VARCHAR(20) NOT NULL DEFAULT 'pkl',
                        is_active BOOLEAN DEFAULT false,
                        promoted_by UUID,
                        promoted_at TIMESTAMPTZ,
                        created_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS diagnostic_events (
                        id UUID PRIMARY KEY,
                        log_type VARCHAR(30) NOT NULL,
                        message TEXT NOT NULL,
                        details JSONB,
                        status_code INTEGER,
                        endpoint VARCHAR(255),
                        source VARCHAR(50) NOT NULL DEFAULT 'backend',
                        is_archived BOOLEAN NOT NULL DEFAULT false,
                        archived_at TIMESTAMPTZ,
                        timestamp TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_diagnostic_events_timestamp ON diagnostic_events (timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_diagnostic_events_type ON diagnostic_events (log_type)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_diagnostic_events_archived ON diagnostic_events (is_archived)"))

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS policy_rules (
                        id UUID PRIMARY KEY,
                        rule_name VARCHAR(120) NOT NULL UNIQUE,
                        organization_id UUID REFERENCES organizations(id),
                        description TEXT,
                        min_risk_score DOUBLE PRECISION NOT NULL DEFAULT 80.0,
                        block_blacklisted BOOLEAN DEFAULT true,
                        block_suspended BOOLEAN DEFAULT true,
                        notify_on_block BOOLEAN DEFAULT true,
                        priority INTEGER NOT NULL DEFAULT 100,
                        is_active BOOLEAN DEFAULT true,
                        created_by UUID,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        updated_at TIMESTAMPTZ DEFAULT NOW()
                    )
                    """
                )
            )

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS notification_events (
                        id UUID PRIMARY KEY,
                        channel VARCHAR(30) NOT NULL,
                        recipient VARCHAR(255) NOT NULL,
                        severity VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
                        message TEXT NOT NULL,
                        status VARCHAR(20) NOT NULL DEFAULT 'queued',
                        meta JSONB,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        sent_at TIMESTAMPTZ
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_notification_events_channel ON notification_events (channel)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_notification_events_status ON notification_events (status)"))

            transactions_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.tables
                    WHERE table_name = 'transactions'
                    LIMIT 1
                    """
                )
            ).scalar()
            if transactions_exists:
                tx_hash_unique_index_exists = connection.execute(
                    text(
                        """
                        SELECT 1
                        FROM pg_indexes
                        WHERE schemaname = 'public'
                          AND tablename = 'transactions'
                          AND indexdef ILIKE 'CREATE UNIQUE INDEX% (tx_hash%'
                        LIMIT 1
                        """
                    )
                ).scalar()

                if not tx_hash_unique_index_exists:
                    duplicate_tx_hash = connection.execute(
                        text(
                            """
                            SELECT tx_hash
                            FROM transactions
                            WHERE tx_hash IS NOT NULL
                            GROUP BY tx_hash
                            HAVING COUNT(*) > 1
                            LIMIT 1
                            """
                        )
                    ).scalar()

                    if duplicate_tx_hash:
                        logger.warning(
                            "Schema precondition skipped: duplicate transactions.tx_hash found; "
                            "cannot create unique index required for FK tables"
                        )
                    else:
                        logger.warning(
                            "Skipping transactions.tx_hash unique index migration on legacy/partitioned schema"
                        )

            status_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'status'
                    LIMIT 1
                    """
                )
            ).scalar()

            if not status_exists:
                logger.warning("Applying schema fix: adding transactions.status")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN status SMALLINT DEFAULT 1"))

            tx_risk_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'normalized_risk_score'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_risk_exists:
                logger.warning("Applying schema fix: adding transactions.normalized_risk_score")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN normalized_risk_score NUMERIC(3,2)"))

            tx_case_status_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'case_status'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_case_status_exists:
                logger.warning("Applying schema fix: adding transactions.case_status")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN case_status VARCHAR(20) DEFAULT 'PENDING'"))

            tx_assigned_to_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'assigned_to'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_assigned_to_exists:
                logger.warning("Applying schema fix: adding transactions.assigned_to")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN assigned_to UUID"))

            tx_updated_at_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'updated_at'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_updated_at_exists:
                logger.warning("Applying schema fix: adding transactions.updated_at")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN updated_at TIMESTAMPTZ DEFAULT NOW()"))

            # Multi-chain compatibility columns
            wallets_chain_id_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'wallets'
                      AND column_name = 'chain_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not wallets_chain_id_exists:
                logger.warning("Applying schema fix: adding wallets.chain_id")
                connection.execute(text("ALTER TABLE wallets ADD COLUMN chain_id VARCHAR(50) DEFAULT 'ethereum'"))
            connection.execute(text("UPDATE wallets SET chain_id = 'ethereum' WHERE chain_id IS NULL"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_wallets_chain_id ON wallets (chain_id)"))

            tx_chain_id_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'chain_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_chain_id_exists:
                logger.warning("Applying schema fix: adding transactions.chain_id")
                connection.execute(text("ALTER TABLE transactions ADD COLUMN chain_id VARCHAR(50) DEFAULT 'ethereum'"))
            connection.execute(text("UPDATE transactions SET chain_id = 'ethereum' WHERE chain_id IS NULL"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_transactions_chain_id ON transactions (chain_id)"))

            # Alerts chain_id column
            alerts_chain_id_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'alerts'
                      AND column_name = 'chain_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not alerts_chain_id_exists:
                logger.warning("Applying schema fix: adding alerts.chain_id")
                connection.execute(text("ALTER TABLE alerts ADD COLUMN chain_id VARCHAR(50) DEFAULT 'ethereum'"))
            connection.execute(text("UPDATE alerts SET chain_id = 'ethereum' WHERE chain_id IS NULL"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_alerts_chain_id ON alerts (chain_id)"))

            # BlockedTransfers chain_id column
            blocked_chain_id_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'blocked_transfers'
                      AND column_name = 'chain_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not blocked_chain_id_exists:
                logger.warning("Applying schema fix: adding blocked_transfers.chain_id")
                connection.execute(text("ALTER TABLE blocked_transfers ADD COLUMN chain_id VARCHAR(50) DEFAULT 'ethereum'"))
            connection.execute(text("UPDATE blocked_transfers SET chain_id = 'ethereum' WHERE chain_id IS NULL"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_blocked_transfers_chain_id ON blocked_transfers (chain_id)"))

            # Multi-tenant organization_id columns
            for table in ['users', 'wallets', 'transactions', 'alerts', 'blocked_transfers', 'diagnostic_events']:
                org_col_exists = connection.execute(
                    text(
                        f"SELECT 1 FROM information_schema.columns WHERE table_name = '{table}' AND column_name = 'organization_id' LIMIT 1"
                    )
                ).scalar()
                if not org_col_exists:
                    logger.warning(f"Applying schema fix: adding {table}.organization_id")
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN organization_id UUID REFERENCES organizations(id)"))
                    connection.execute(text(f"CREATE INDEX IF NOT EXISTS idx_{table}_org_id ON {table} (organization_id)"))

            connection.execute(
                text(
                    """
                    DO $$
                    BEGIN
                        IF NOT EXISTS (
                            SELECT 1 FROM pg_constraint
                            WHERE conname = 'ck_transactions_normalized_risk_score'
                        ) THEN
                            ALTER TABLE transactions
                            ADD CONSTRAINT ck_transactions_normalized_risk_score
                            CHECK (
                                normalized_risk_score IS NULL
                                OR (normalized_risk_score >= 0 AND normalized_risk_score <= 1)
                            );
                        END IF;
                    END $$;
                    """
                )
            )
            connection.execute(
                text(
                    """
                    DO $$
                    BEGIN
                        IF NOT EXISTS (
                            SELECT 1 FROM pg_constraint
                            WHERE conname = 'ck_transactions_case_status'
                        ) THEN
                            ALTER TABLE transactions
                            ADD CONSTRAINT ck_transactions_case_status
                            CHECK (case_status IN ('PENDING', 'VERIFIED', 'FRAUD', 'IGNORED'));
                        END IF;
                    END $$;
                    """
                )
            )

            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_transactions_case_status ON transactions (case_status)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_transactions_assigned_to ON transactions (assigned_to)"))

            # alerts.metadata
            alerts_metadata_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'alerts'
                      AND column_name = 'metadata'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not alerts_metadata_exists:
                logger.warning("Applying schema fix: adding alerts.metadata")
                connection.execute(text("ALTER TABLE alerts ADD COLUMN metadata JSONB"))

            # alerts.acknowledged type
            ack_type = connection.execute(
                text(
                    """
                    SELECT data_type
                    FROM information_schema.columns
                    WHERE table_name = 'alerts'
                      AND column_name = 'acknowledged'
                    LIMIT 1
                    """
                )
            ).scalar()
            if ack_type and str(ack_type).lower() != 'boolean':
                logger.warning("Applying schema fix: converting alerts.acknowledged to BOOLEAN")
                connection.execute(
                    text(
                        """
                        ALTER TABLE alerts
                        ALTER COLUMN acknowledged TYPE BOOLEAN
                        USING (acknowledged::boolean)
                        """
                    )
                )

            # alerts.acknowledged_at + alerts.acknowledged_by
            ack_at_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'alerts'
                      AND column_name = 'acknowledged_at'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not ack_at_exists:
                logger.warning("Applying schema fix: adding alerts.acknowledged_at")
                connection.execute(text("ALTER TABLE alerts ADD COLUMN acknowledged_at TIMESTAMPTZ"))

            ack_by_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'alerts'
                      AND column_name = 'acknowledged_by'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not ack_by_exists:
                logger.warning("Applying schema fix: adding alerts.acknowledged_by")
                connection.execute(text("ALTER TABLE alerts ADD COLUMN acknowledged_by VARCHAR(255)"))

            # blacklist.severity + blacklist.is_active
            blacklist_severity_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'blacklist'
                      AND column_name = 'severity'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not blacklist_severity_exists:
                logger.warning("Applying schema fix: adding blacklist.severity")
                connection.execute(text("ALTER TABLE blacklist ADD COLUMN severity VARCHAR(20) DEFAULT 'HIGH'"))

            blacklist_active_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'blacklist'
                      AND column_name = 'is_active'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not blacklist_active_exists:
                logger.warning("Applying schema fix: adding blacklist.is_active")
                connection.execute(text("ALTER TABLE blacklist ADD COLUMN is_active BOOLEAN DEFAULT true"))

            blacklist_verified_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'blacklist'
                      AND column_name = 'verified_at'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not blacklist_verified_exists:
                logger.warning("Applying schema fix: adding blacklist.verified_at")
                connection.execute(text("ALTER TABLE blacklist ADD COLUMN verified_at TIMESTAMPTZ"))

            blacklist_expires_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'blacklist'
                      AND column_name = 'expires_at'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not blacklist_expires_exists:
                logger.warning("Applying schema fix: adding blacklist.expires_at")
                connection.execute(text("ALTER TABLE blacklist ADD COLUMN expires_at TIMESTAMPTZ"))

            # notification_events: keep backward compatibility with old schema variants
            notification_severity_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'notification_events'
                      AND column_name = 'severity'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not notification_severity_exists:
                logger.warning("Applying schema fix: adding notification_events.severity")
                connection.execute(
                    text("ALTER TABLE notification_events ADD COLUMN severity VARCHAR(20) DEFAULT 'MEDIUM'")
                )
            connection.execute(text("CREATE INDEX IF NOT EXISTS idx_notification_events_severity ON notification_events (severity)"))

            # Old deployments may have event_type NOT NULL, while ORM does not provide it.
            notification_event_type_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'notification_events'
                      AND column_name = 'event_type'
                    LIMIT 1
                    """
                )
            ).scalar()
            if notification_event_type_exists:
                logger.warning("Applying schema fix: relaxing notification_events.event_type")
                connection.execute(
                    text(
                        """
                        ALTER TABLE notification_events
                        ALTER COLUMN event_type DROP NOT NULL,
                        ALTER COLUMN event_type SET DEFAULT 'GENERIC'
                        """
                    )
                )

            notification_message_nullable = connection.execute(
                text(
                    """
                    SELECT is_nullable
                    FROM information_schema.columns
                    WHERE table_name = 'notification_events'
                      AND column_name = 'message'
                    LIMIT 1
                    """
                )
            ).scalar()
            if notification_message_nullable == 'YES':
                connection.execute(text("UPDATE notification_events SET message = '' WHERE message IS NULL"))
                connection.execute(
                    text("ALTER TABLE notification_events ALTER COLUMN message SET NOT NULL")
                )

            notification_recipient_nullable = connection.execute(
                text(
                    """
                    SELECT is_nullable
                    FROM information_schema.columns
                    WHERE table_name = 'notification_events'
                      AND column_name = 'recipient'
                    LIMIT 1
                    """
                )
            ).scalar()
            if notification_recipient_nullable == 'YES':
                connection.execute(text("UPDATE notification_events SET recipient = 'system' WHERE recipient IS NULL"))
                connection.execute(
                    text("ALTER TABLE notification_events ALTER COLUMN recipient SET NOT NULL")
                )
            # Composite indexes from ORM __table_args__
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_chain_time ON transactions (chain_id, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_from_time ON transactions (from_address, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_to_time ON transactions (to_address, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_wallet_risk_status ON wallets (risk_score, account_status)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_alert_wallet_severity ON alerts (wallet_address, severity)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_blocked_chain_time ON blocked_transfers (chain_id, blocked_at DESC)"))

            # risk_assessments.feature_count
            ra_fc_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'risk_assessments' AND column_name = 'feature_count' LIMIT 1")
            ).scalar()
            if not ra_fc_exists:
                logger.warning("Applying schema fix: adding risk_assessments.feature_count")
                connection.execute(text("ALTER TABLE risk_assessments ADD COLUMN feature_count INTEGER"))

            # risk_assessments.confidence_score
            ra_cs_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'risk_assessments' AND column_name = 'confidence_score' LIMIT 1")
            ).scalar()
            if not ra_cs_exists:
                logger.warning("Applying schema fix: adding risk_assessments.confidence_score")
                connection.execute(text("ALTER TABLE risk_assessments ADD COLUMN confidence_score NUMERIC(5,2)"))

            # wallets.is_blacklisted (for auth-service compatibility)
            w_bl_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'wallets' AND column_name = 'is_blacklisted' LIMIT 1")
            ).scalar()
            if not w_bl_exists:
                logger.warning("Applying schema fix: adding wallets.is_blacklisted")
                connection.execute(text("ALTER TABLE wallets ADD COLUMN is_blacklisted BOOLEAN DEFAULT false"))

            # wallets.last_scanned_at (for auth-service compatibility)
            w_ls_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'wallets' AND column_name = 'last_scanned_at' LIMIT 1")
            ).scalar()
            if not w_ls_exists:
                logger.warning("Applying schema fix: adding wallets.last_scanned_at")
                connection.execute(text("ALTER TABLE wallets ADD COLUMN last_scanned_at TIMESTAMPTZ"))

            # notification_events: ensure 'meta' column exists (ORM maps to this)
            notif_meta_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'notification_events' AND column_name = 'meta' LIMIT 1")
            ).scalar()
            if not notif_meta_exists:
                notif_metadata_exists = connection.execute(
                    text("SELECT 1 FROM information_schema.columns WHERE table_name = 'notification_events' AND column_name = 'metadata' LIMIT 1")
                ).scalar()
                if notif_metadata_exists:
                    logger.warning("Applying schema fix: renaming notification_events.metadata -> meta")
                    connection.execute(text("ALTER TABLE notification_events RENAME COLUMN metadata TO meta"))
                else:
                    logger.warning("Applying schema fix: adding notification_events.meta")
                    connection.execute(text("ALTER TABLE notification_events ADD COLUMN meta JSONB"))

            # blocked_transfers.amount_eth
            bt_eth_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'blocked_transfers' AND column_name = 'amount_eth' LIMIT 1")
            ).scalar()
            if not bt_eth_exists:
                logger.warning("Applying schema fix: adding blocked_transfers.amount_eth")
                connection.execute(text("ALTER TABLE blocked_transfers ADD COLUMN amount_eth NUMERIC(12,6)"))

            try:
                connection.execute(text("SELECT ensure_future_partitions(6)"))
                logger.info("Ensured future transaction partitions exist")
            except Exception as partition_err:
                logger.warning(f"Could not ensure future partitions: {partition_err}")

            try:
                pm_exists = connection.execute(
                    text("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pipeline_metrics'")
                ).scalar()
                if not pm_exists:
                    connection.execute(text("""
                        CREATE TABLE pipeline_metrics (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            chain VARCHAR(50) NOT NULL,
                            block_number BIGINT,
                            throughput_tps REAL,
                            ingestion_latency_ms INTEGER,
                            decode_latency_ms INTEGER,
                            inserted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                        )
                    """))
                    logger.info("Created pipeline_metrics table")
            except Exception as pm_err:
                logger.warning(f"Could not check/create pipeline_metrics: {pm_err}")

    except Exception as schema_error:
        # Don't hard-fail startup on best-effort migration.
        logger.error(f"Schema ensure failed: {schema_error}")


def get_db() -> Generator[Session, None, None]:
    """
    Dependency that provides database session to route handlers.

    Yields:
        SQLAlchemy database session that auto-closes after use
    """
    database_session = SessionLocal()
    try:
        yield database_session
    except Exception as db_error:
        logger.error(f"Database session error: {db_error}")
        # Rollback may itself fail on a corrupt DB — guard it.
        try:
            database_session.rollback()
        except Exception:
            pass
        # If the SQLite DB became corrupt mid-request (HF Spaces overlay FS can
        # corrupt the persisted /data volume on unclean shutdown), recover it so
        # the NEXT request succeeds instead of 500-ing forever.
        if _IS_SQLITE and ("malformed" in str(db_error).lower() or "file is not a database" in str(db_error).lower()):
            logger.warning("SQLite corruption detected during request; recovering for subsequent requests.")
            try:
                _recover_sqlite_db()
                # Re-seed the wallet universe so the DB isn't empty after a
                # destructive recovery. HF Spaces scale-to-zero / OOM can corrupt
                # the /data volume; the recovery deletes the DB and recreates
                # the schema, wiping the 10K wallet universe. Without re-seed,
                # every subsequent /assistant/chat or /accounts call returns
                # empty results — which the frontend interprets as a connection
                # failure ("Không thể kết nối với trợ lý").
                _reseed_after_recovery()
            except Exception as recovery_error:
                logger.error(f"SQLite recovery failed: {recovery_error}")
        raise
    finally:
        database_session.close()


# SQLite pragmas applied on every new DBAPI connection checkout.
# HuggingFace Spaces runs on an overlay FS that cannot create the -wal/-shm
# sidecar files WAL mode relies on, so `PRAGMA journal_mode=WAL` raises
# "unable to open database file" on every checkout, 500s every request, and
# stalls HF startup (STEP 5 never passes). journal_mode=WAL is also PERSISTENT
# in the DB header, so catching the pragma still leaves the DB stuck in WAL
# mode (with a stale -wal the next process can't open). We therefore NEVER use
# WAL: the rollback (DELETE) journal is supported on every filesystem, and
# busy_timeout + synchronous=NORMAL serialize the single-container writers
# (uvicorn + scanner + auto-assign + feedback-retrain) without the
# cross-process -wal staleness that caused the earlier "database disk image is
# malformed" crashes. Forcing DELETE also RESETS any DB a previous broken WAL
# run left in WAL mode in the persisted /data. The entrypoint clears stale
# -wal/-shm sidecars too.
if _IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_conn, connection_record):
        cur = dbapi_conn.cursor()
        try:
            # NEVER WAL on HF: the overlay FS cannot create -wal/-shm sidecars.
            # Force the universally-supported rollback (DELETE) journal; this also
            # RESETS a DB header left in WAL mode by a prior broken run.
            cur.execute("PRAGMA journal_mode=DELETE")
        except Exception as journal_error:
            logger.warning("Could not set SQLite journal_mode=DELETE: %s", journal_error)
        # busy_timeout + synchronous are safe in rollback-journal mode too and
        # prevent "database is locked" / reduce corruption under concurrent writers.
        try:
            cur.execute("PRAGMA busy_timeout=30000")
            cur.execute("PRAGMA synchronous=NORMAL")
        except Exception as pragma_error:
            logger.warning("Could not apply SQLite busy_timeout/synchronous: %s", pragma_error)
        cur.close()
