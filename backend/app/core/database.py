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

"""Database connection and session management.

The application only supports PostgreSQL.  SQLite has been removed as a
backend because a single file cannot sustain the concurrent writers the
stack runs (uvicorn + scanner + auto-assign worker + feedback-retrain
worker + on-chain ingester): every writer blocks on the file lock, which
produces "database is locked" / "database disk image is malformed"
failures and forces the app to spend ~1200 lines of code on SQLite
recovery logic that is no longer needed.  PostgreSQL gives the app
connection pooling, ACID transactions, partitions, and real
read/write scaling.
"""

import logging
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base, Session

from app.core.config import DATABASE_URL

logger = logging.getLogger(__name__)




engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    pool_recycle=3600,
)


SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


LEGACY_SHORT_ADDRESS_SQL = """
    length({column}) BETWEEN 3 AND 41
    AND {column} ~ '^0x[0-9a-fA-F]+$'
"""


def normalize_legacy_addresses(connection) -> int:
    """Pad legacy 0x+32-hex fixture addresses to valid 0x+40-hex values.

    An older 10k-wallet seed wrote 32 hex digits. The API validator correctly
    rejects those addresses, so every persisted reference must be migrated in
    place. Padding is deterministic, collision-checked for unique columns, and
    never creates rows.
    """
    updates = 0
    for table, columns in (
        ("wallets", ("address",)),
        ("blacklist", ("address",)),
        ("transactions", ("from_address", "to_address")),
        ("alerts", ("wallet_address",)),
        ("blocked_transfers", ("sender_address", "receiver_address")),
    ):
        for column in columns:
            where = LEGACY_SHORT_ADDRESS_SQL.format(column=column)
            if column == "address" and table in {"wallets", "blacklist"}:
                where += f"""
                    AND NOT EXISTS (
                        SELECT 1 FROM {table} other
                        WHERE lower(other.address) = lower({table}.address)
                            || repeat('0', 42 - length({table}.address))
                    )
                """
            result = connection.execute(
                text(
                    f"""
                    UPDATE {table}
                    SET {column} = lower({column}) || repeat('0', 42 - length({column}))
                    WHERE {where}
                    """
                )
            )
            updates += result.rowcount or 0
    if updates:
        logger.warning("Normalized %s legacy short wallet addresses to 40 hex", updates)
    return updates


def ensure_schema() -> None:
    """Best-effort schema migrations for dev environments.

    This project does not currently use Alembic migrations. The Postgres volume
    may persist across runs, so columns added in ORM models might be missing in
    the DB.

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
   
    from app.models import models as orm_models

    try:
        orm_models.Base.metadata.create_all(bind=engine)
    except Exception as error:
        logger.warning("Database metadata create_all skipped or failed: %s", error)

   
    try:
        with engine.begin() as connection:
            connection.execute(text('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"'))
            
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

            wallets_scenario_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'wallets'
                      AND column_name = 'scenario_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not wallets_scenario_exists:
                logger.warning("Applying schema fix: adding wallets.scenario_id")
                connection.execute(
                    text("ALTER TABLE wallets ADD COLUMN scenario_id VARCHAR(120)")
                )
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_wallets_scenario_id "
                    "ON wallets (scenario_id)"
                )
            )

            wallets_intel_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'wallets'
                      AND column_name = 'intel_risk_score'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not wallets_intel_exists:
                logger.warning("Applying schema fix: adding wallets.intel_risk_score")
                connection.execute(
                    text(
                        "ALTER TABLE wallets ADD COLUMN intel_risk_score "
                        "DOUBLE PRECISION"
                    )
                )
                # One-time backfill: every score that predates this column came
                # from a scenario seed, an import or an analyst override, never
                # from a scan. Preserve those as durable intelligence so the
                # first re-scan cannot silently erase a known-bad verdict.
                connection.execute(
                    text(
                        "UPDATE wallets SET intel_risk_score = risk_score "
                        "WHERE risk_score IS NOT NULL AND risk_score > 0"
                    )
                )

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

            tx_scenario_exists = connection.execute(
                text(
                    """
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_name = 'transactions'
                      AND column_name = 'scenario_id'
                    LIMIT 1
                    """
                )
            ).scalar()
            if not tx_scenario_exists:
                logger.warning("Applying schema fix: adding transactions.scenario_id")
                connection.execute(
                    text("ALTER TABLE transactions ADD COLUMN scenario_id VARCHAR(120)")
                )
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_transactions_scenario_id "
                    "ON transactions (scenario_id)"
                )
            )

           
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
           
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_chain_time ON transactions (chain_id, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_from_time ON transactions (from_address, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_to_time ON transactions (to_address, timestamp DESC)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_wallet_risk_status ON wallets (risk_score, account_status)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_alert_wallet_severity ON alerts (wallet_address, severity)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_blocked_chain_time ON blocked_transfers (chain_id, blocked_at DESC)"))

           
            ra_fc_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'risk_assessments' AND column_name = 'feature_count' LIMIT 1")
            ).scalar()
            if not ra_fc_exists:
                logger.warning("Applying schema fix: adding risk_assessments.feature_count")
                connection.execute(text("ALTER TABLE risk_assessments ADD COLUMN feature_count INTEGER"))

           
            ra_cs_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'risk_assessments' AND column_name = 'confidence_score' LIMIT 1")
            ).scalar()
            if not ra_cs_exists:
                logger.warning("Applying schema fix: adding risk_assessments.confidence_score")
                connection.execute(text("ALTER TABLE risk_assessments ADD COLUMN confidence_score NUMERIC(5,2)"))

           
            w_bl_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'wallets' AND column_name = 'is_blacklisted' LIMIT 1")
            ).scalar()
            if not w_bl_exists:
                logger.warning("Applying schema fix: adding wallets.is_blacklisted")
                connection.execute(text("ALTER TABLE wallets ADD COLUMN is_blacklisted BOOLEAN DEFAULT false"))

           
            w_ls_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'wallets' AND column_name = 'last_scanned_at' LIMIT 1")
            ).scalar()
            if not w_ls_exists:
                logger.warning("Applying schema fix: adding wallets.last_scanned_at")
                connection.execute(text("ALTER TABLE wallets ADD COLUMN last_scanned_at TIMESTAMPTZ"))

           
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

           
            bt_eth_exists = connection.execute(
                text("SELECT 1 FROM information_schema.columns WHERE table_name = 'blocked_transfers' AND column_name = 'amount_eth' LIMIT 1")
            ).scalar()
            if not bt_eth_exists:
                logger.warning("Applying schema fix: adding blocked_transfers.amount_eth")
                connection.execute(text("ALTER TABLE blocked_transfers ADD COLUMN amount_eth NUMERIC(12,6)"))

            # ------------------------------------------------------------------
            # Audit trail: hash chain columns, backfill, append-only trigger
            # ------------------------------------------------------------------
            audit_columns = {
                "seq": "BIGINT",
                "prev_hash": "VARCHAR(64)",
                "hash": "VARCHAR(64)",
                "actor_id": "UUID",
                "actor_role": "VARCHAR(64)",
                "signature": "VARCHAR(256)",
            }
            for column_name, column_type in audit_columns.items():
                column_exists = connection.execute(
                    text(
                        "SELECT 1 FROM information_schema.columns "
                        "WHERE table_name = 'audit_logs' AND column_name = :column_name LIMIT 1"
                    ),
                    {"column_name": column_name},
                ).scalar()
                if not column_exists:
                    logger.warning("Applying schema fix: adding audit_logs.%s", column_name)
                    connection.execute(text(f"ALTER TABLE audit_logs ADD COLUMN {column_name} {column_type}"))

            connection.execute(
                text(
                    """
                    WITH ordered AS (
                        SELECT id, ROW_NUMBER() OVER (ORDER BY timestamp ASC NULLS LAST, id ASC) AS rn
                        FROM audit_logs
                        WHERE seq IS NULL
                    )
                    UPDATE audit_logs AS target
                    SET seq = ordered.rn + COALESCE((SELECT MAX(seq) FROM audit_logs), 0)
                    FROM ordered
                    WHERE target.id = ordered.id
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS ux_audit_logs_seq ON audit_logs (seq)
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE INDEX IF NOT EXISTS ix_audit_logs_timestamp ON audit_logs (timestamp DESC)
                    """
                )
            )

            # Backfill hashes for legacy rows so the chain is verifiable from seq 1.
            # Uses the same canonical material as app.audit.build_payload.
            rows_to_hash = connection.execute(
                text(
                    """
                    SELECT id, seq, action_type, entity_type, entity_id, user_identifier,
                           actor_id, actor_role, ip_address::text AS ip_address, details
                    FROM audit_logs
                    WHERE hash IS NULL
                    ORDER BY seq ASC
                    """
                )
            ).mappings().all()
            if rows_to_hash:
                import hashlib
                import json as _json

                prev_hash = connection.execute(
                    text(
                        "SELECT hash FROM audit_logs WHERE seq < :seq ORDER BY seq DESC LIMIT 1"
                    ),
                    {"seq": rows_to_hash[0]["seq"]},
                ).scalar()
                for legacy in rows_to_hash:
                    payload = _json.dumps(
                        {
                            "action_type": legacy["action_type"],
                            "entity_type": legacy["entity_type"],
                            "entity_id": str(legacy["entity_id"]) if legacy["entity_id"] else None,
                            "user_identifier": legacy["user_identifier"],
                            "actor_id": str(legacy["actor_id"]) if legacy["actor_id"] else None,
                            "actor_role": legacy["actor_role"],
                            "ip_address": legacy["ip_address"],
                            "details": legacy["details"] or {},
                        },
                        sort_keys=True,
                        separators=(",", ":"),
                        default=str,
                    )
                    row_hash = hashlib.sha256(
                        f"{prev_hash or ''}|{legacy['seq']}|{payload}".encode("utf-8")
                    ).hexdigest()
                    connection.execute(
                        text("UPDATE audit_logs SET prev_hash = :prev_hash, hash = :hash WHERE id = :id"),
                        {"prev_hash": prev_hash, "hash": row_hash, "id": legacy["id"]},
                    )
                    prev_hash = row_hash

            # Append-only enforcement: reject UPDATE and DELETE at the database layer.
            connection.execute(
                text(
                    """
                    CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
                    BEGIN
                        RAISE EXCEPTION 'audit_logs is append-only';
                    END;
                    $$ LANGUAGE plpgsql;
                    """
                )
            )
            connection.execute(text("DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs"))
            connection.execute(
                text(
                    """
                    CREATE TRIGGER audit_logs_no_update
                    BEFORE UPDATE ON audit_logs
                    FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
                    """
                )
            )
            connection.execute(text("DROP TRIGGER IF EXISTS audit_logs_no_delete ON audit_logs"))
            connection.execute(
                text(
                    """
                    CREATE TRIGGER audit_logs_no_delete
                    BEFORE DELETE ON audit_logs
                    FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS ux_audit_logs_decision_event_id
                    ON audit_logs ((details ->> 'event_id'))
                    WHERE action_type = 'DECISION_EVENT'
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE INDEX IF NOT EXISTS ix_audit_logs_decision_wallet
                    ON audit_logs ((details ->> 'wallet'))
                    WHERE action_type = 'DECISION_EVENT'
                    """
                )
            )

            # ------------------------------------------------------------------
            # Four-eyes case decisions + decided_by columns
            # ------------------------------------------------------------------
            for table_name, columns in {
                "transaction_cases": {"requested_by": "UUID", "decided_by": "UUID"},
                "transactions": {"decided_by": "UUID"},
            }.items():
                table_exists = connection.execute(
                    text(
                        "SELECT 1 FROM information_schema.tables "
                        "WHERE table_name = :table_name LIMIT 1"
                    ),
                    {"table_name": table_name},
                ).scalar()
                if not table_exists:
                    continue
                for column_name, column_type in columns.items():
                    column_exists = connection.execute(
                        text(
                            "SELECT 1 FROM information_schema.columns "
                            "WHERE table_name = :table_name AND column_name = :column_name LIMIT 1"
                        ),
                        {"table_name": table_name, "column_name": column_name},
                    ).scalar()
                    if not column_exists:
                        logger.warning("Applying schema fix: adding %s.%s", table_name, column_name)
                        connection.execute(
                            text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_type}")
                        )

            connection.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS case_decisions (
                        id UUID PRIMARY KEY,
                        tx_hash VARCHAR(66) NOT NULL,
                        action VARCHAR(20) NOT NULL DEFAULT 'CONFIRM_FRAUD',
                        analyst_id UUID REFERENCES users(id),
                        requested_by UUID NOT NULL REFERENCES users(id),
                        approved_by UUID REFERENCES users(id),
                        status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED',
                        note TEXT,
                        decision_note TEXT,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        decided_at TIMESTAMPTZ
                    )
                    """
                )
            )
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_case_decisions_tx_hash ON case_decisions (tx_hash)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_case_decisions_status ON case_decisions (status)"))
            connection.execute(
                text(
                    """
                    DO $$
                    BEGIN
                        IF NOT EXISTS (
                            SELECT 1 FROM pg_constraint WHERE conname = 'ck_case_decision_action'
                        ) THEN
                            ALTER TABLE case_decisions ADD CONSTRAINT ck_case_decision_action
                            CHECK (action IN ('CONFIRM_FRAUD', 'DISMISS', 'ESCALATE'));
                        END IF;
                        IF NOT EXISTS (
                            SELECT 1 FROM pg_constraint WHERE conname = 'ck_case_decision_status'
                        ) THEN
                            ALTER TABLE case_decisions ADD CONSTRAINT ck_case_decision_status
                            CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED'));
                        END IF;
                    END $$;
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS ux_case_decisions_open
                    ON case_decisions (tx_hash, action)
                    WHERE status = 'REQUESTED'
                    """
                )
            )

            normalize_legacy_addresses(connection)

    except Exception as schema_error:
       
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
       
        try:
            database_session.rollback()
        except Exception:
            pass
        raise
    finally:
        database_session.close()



