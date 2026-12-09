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

"""SQLAlchemy ORM models for blockchain risk assessment database."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, String, Float, DateTime, ForeignKey, BigInteger, DECIMAL, Text, func, SmallInteger, Boolean, Integer, UUID as SA_UUID, JSON, Index, CheckConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB as PG_JSONB, INET as PG_INET
from sqlalchemy.orm import relationship

from app.core.database import Base


def UUID(*args, **kwargs):
    """Portable UUID type with native Postgres variant."""
    as_uuid = kwargs.get("as_uuid", False)
    return SA_UUID(as_uuid=as_uuid).with_variant(PG_UUID(as_uuid=as_uuid), "postgresql")


JSONB = JSON().with_variant(PG_JSONB(), "postgresql")
INET = String(45).with_variant(PG_INET(), "postgresql")


class Organization(Base):
    """Multi-tenant organization (bank, exchange, etc.)."""

    __tablename__ = "organizations"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False, unique=True)
    slug = Column(String(100), nullable=False, unique=True, index=True)
    contact_email = Column(String(255), nullable=True)
    api_key = Column(String(255), unique=True, nullable=True)
    is_active = Column(Boolean, default=True)
   
    category = Column(String(100), nullable=True)                                  
    tier = Column(String(100), nullable=True)                                     
    status = Column(String(50), nullable=True, default="ACTIVE")                   
    sla = Column(String(30), nullable=True)                                        
    chains = Column(JSONB, nullable=True)                                           
    api_calls = Column(Integer, default=0)                                          
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    users = relationship("User", back_populates="organization")
    wallets = relationship("Wallet", back_populates="organization")

    def __repr__(self) -> str:
        return f"<Organization(name={self.name}, slug={self.slug})>"


class User(Base):
    """System user with multi-tenant organization access."""

    __tablename__ = "users"

    __table_args__ = (
        CheckConstraint("role IN ('admin', 'analyst', 'user', 'system_admin', 'security_analyst', 'compliance_risk_manager', 'ai_data_engineer', 'operator', 'api_client')", name="ck_user_role"),
    )

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    username = Column(String(100), unique=True, index=True, nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default='user') 
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    wallet_address = Column(String(255), unique=True, nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    warning_count = Column(Integer, default=0)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    organization = relationship("Organization", back_populates="users")
    warnings = relationship("UserWarning", back_populates="user", cascade="all, delete-orphan")
    profile = relationship("UserProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")

    def __repr__(self) -> str:
        return f"<User(username={self.username}, role={self.role}, org={self.organization_id})>"


class TokenTransfer(Base):
    """ERC20/ERC721 token transfer record."""

    __tablename__ = "token_transfers"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transaction_hash = Column(String(66), nullable=False, index=True)
    block_number = Column(BigInteger, nullable=False)
    log_index = Column(BigInteger, nullable=False)
    token_address = Column(String(255), nullable=False, index=True)
    token_symbol = Column(String(20), nullable=True)
    token_name = Column(String(100), nullable=True)
    token_decimals = Column(BigInteger, default=18)
    from_address = Column(String(255), nullable=False, index=True)
    to_address = Column(String(255), nullable=False, index=True)
    value = Column(DECIMAL(78, 0), nullable=False)
    value_decimal = Column(DECIMAL(38, 18), nullable=True)
    transfer_type = Column(String(20), default='ERC20')
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    timestamp = Column(DateTime(timezone=True), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    def __repr__(self) -> str:
        return f"<TokenTransfer(token={self.token_symbol}, from={self.from_address[:10]}, value={self.value_decimal})>"


class Wallet(Base):
    """Ethereum wallet address with risk assessment metadata.

    Security note: this table stores the wallet ADDRESS and risk metadata
    only. Private keys are NEVER persisted in the application database
    (secure-by-default; see `.gitignore`, which excludes `private_keys/`).
    For the local Anvil universe (10,000 funded genesis accounts created with
    `--accounts 10000`), the account keys are generated and held internally
    by the Anvil node (default mnemonic) and are consumed only via
    `eth_sendTransaction`; the application reads addresses through `eth_accounts`
    and never holds the keys themselves.
    """

    __tablename__ = "wallets"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    address = Column(String(255), unique=True, index=True, nullable=False)
    label = Column(String(255), nullable=True)
    entity_type = Column(String(50), default='Unknown')
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    account_status = Column(String(20), default='active') 
    risk_score = Column(Float, default=0.0)
    # Durable external intelligence (sanctions list, scenario seed, explicit
    # analyst override). Scans never write here, so re-scanning a known mixer
    # during a quiet window cannot erase its standing verdict.
    intel_risk_score = Column(Float, nullable=True)
    risk_category = Column(String(50), nullable=True) 
    total_transactions = Column(BigInteger, default=0)
    total_value_sent = Column(DECIMAL(78, 0), default=0)
    total_value_received = Column(DECIMAL(78, 0), default=0)
    first_seen_at = Column(DateTime(timezone=True), nullable=True)
    last_activity_at = Column(DateTime(timezone=True), nullable=True)
    flagged_at = Column(DateTime(timezone=True), nullable=True)
    flagged_by = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    chain_id = Column(String(50), default='ethereum', index=True)
    scenario_id = Column(String(120), nullable=True, index=True)
    is_blacklisted = Column(Boolean, default=False)
    last_scanned_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("ix_wallet_risk_status", "risk_score", "account_status"),
        CheckConstraint("account_status IN ('active', 'suspended', 'frozen', 'under_review')", name="ck_wallet_account_status"),
    )

    risk_assessments = relationship("RiskAssessment", back_populates="wallet", cascade="all, delete-orphan")
    organization = relationship("Organization", back_populates="wallets")

    def __repr__(self) -> str:
        return f"<Wallet(address={self.address}, status={self.account_status}, risk_score={self.risk_score})>"


class Transaction(Base):
    """Blockchain transaction record."""

    __tablename__ = "transactions"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tx_hash = Column(String(66), unique=True, index=True, nullable=False)
    from_address = Column(String(255), index=True, nullable=False)
    to_address = Column(String(255), index=True, nullable=True)
    value = Column(DECIMAL(78, 0), nullable=True)
    block_number = Column(BigInteger, nullable=True)
    timestamp = Column(DateTime(timezone=True), index=True, nullable=True)
    gas_price = Column(DECIMAL(78, 0), nullable=True)
    gas_used = Column(BigInteger, nullable=True)
    input_data = Column(Text, nullable=True)
    status = Column(SmallInteger, default=1) 
    normalized_risk_score = Column(DECIMAL(3, 2), nullable=True) 
    case_status = Column(String(20), nullable=False, default='PENDING', index=True)
    assigned_to = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    decided_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    is_flagged = Column(Boolean, default=False)
    flag_reason = Column(String(100), nullable=True)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    chain_id = Column(String(50), default='ethereum', index=True)
    scenario_id = Column(String(120), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        Index("ix_tx_from_time", "from_address", "timestamp"),
        Index("ix_tx_to_time", "to_address", "timestamp"),
        Index("ix_tx_chain_time", "chain_id", "timestamp"),
        CheckConstraint("case_status IN ('PENDING', 'VERIFIED', 'FRAUD', 'IGNORED')", name="ck_tx_case_status"),
    )

    def __repr__(self) -> str:
        return f"<Transaction(hash={self.tx_hash[:10]}..., value={self.value})>"


class RiskAssessment(Base):
    """Historical risk assessment record for a wallet."""

    __tablename__ = "risk_assessments"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    wallet_id = Column(SA_UUID(as_uuid=True), ForeignKey("wallets.id", ondelete="CASCADE"), nullable=False, index=True)
    score = Column(Float, nullable=False)
    risk_level = Column(String(20), nullable=False)
    details = Column(JSONB, nullable=True)
    model_version = Column(String(50), nullable=True)
    feature_count = Column(Integer, nullable=True)
    confidence_score = Column(Float, nullable=True)
    assessed_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    wallet = relationship("Wallet", back_populates="risk_assessments")

    def __repr__(self) -> str:
        return f"<RiskAssessment(wallet_id={self.wallet_id}, level={self.risk_level}, score={self.score})>"


class Blacklist(Base):
    """Known malicious or sanctioned wallet addresses."""

    __tablename__ = "blacklist"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    address = Column(String(255), unique=True, index=True, nullable=False)
    category = Column(String(100), nullable=True)
    source = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    severity = Column(String(20), default='HIGH')
    is_active = Column(Boolean, default=True)
    reported_at = Column(DateTime(timezone=True), server_default=func.now())
    verified_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:
        return f"<Blacklist(address={self.address}, category={self.category})>"


class Alert(Base):
    """Real-time security alerts generated by scanner service."""

    __tablename__ = "alerts"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    wallet_address = Column(String(255), index=True, nullable=False)
    alert_type = Column(String(100), nullable=False)
    severity = Column(String(20), nullable=False)
    message = Column(Text, nullable=False)
    risk_score = Column(Float, nullable=True)
    alert_metadata = Column("metadata", JSONB, nullable=True)
    chain_id = Column(String(50), default='ethereum', index=True)
    detected_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    acknowledged = Column(Boolean, default=False)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    acknowledged_by = Column(String(255), nullable=True)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)

    __table_args__ = (
        Index("ix_alert_wallet_severity", "wallet_address", "severity", "detected_at"),
        Index("ix_alert_chain_detected", "chain_id", "detected_at"),
        CheckConstraint("severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')", name="ck_alert_severity"),
    )

    def __repr__(self) -> str:
        return f"<Alert(wallet={self.wallet_address[:10]}, severity={self.severity}, score={self.risk_score})>"


class BlockedTransfer(Base):
    """Records all blocked transaction attempts for audit."""

    __tablename__ = "blocked_transfers"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sender_address = Column(String(255), nullable=False, index=True)
    receiver_address = Column(String(255), nullable=False, index=True)
    amount = Column(DECIMAL(78, 0), nullable=False)
    amount_eth = Column(DECIMAL(12, 6), nullable=True)
    risk_score = Column(Float, nullable=True)
    block_reason = Column(String(100), nullable=False)
    chain_id = Column(String(50), default='ethereum', index=True)
    user_warning_count = Column(Integer, default=0)
    sender_user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    blocked_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    __table_args__ = (
        Index("ix_blocked_chain_time", "chain_id", "blocked_at"),
    )

    def __repr__(self) -> str:
        return f"<BlockedTransfer(from={self.sender_address[:10]}, to={self.receiver_address[:10]}, reason={self.block_reason})>"


class UserWarning(Base):
    """Tracks user warnings for ignoring risk alerts (3 strikes = suspension)."""

    __tablename__ = "user_warnings"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    wallet_address = Column(String(255), nullable=False, index=True)
    target_address = Column(String(255), nullable=False)
    warning_type = Column(String(50), nullable=False)
    risk_score = Column(Float, nullable=True)
    user_action = Column(String(20), nullable=True) 
    warning_number = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    user = relationship("User", back_populates="warnings")

    def __repr__(self) -> str:
        return f"<UserWarning(wallet={self.wallet_address[:10]}, warning_num={self.warning_number})>"


class AuditLog(Base):
    """System-wide audit trail for compliance and forensics.

    Rows are hash-chained: ``hash = sha256(prev_hash | seq | canonical_payload)``.
    The database trigger installed by :func:`app.core.database.ensure_schema`
    rejects UPDATE and DELETE so the trail is append-only. Write entries through
    :func:`app.audit.append_audit` rather than constructing rows directly.
    """

    __tablename__ = "audit_logs"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    action_type = Column(String(50), nullable=False, index=True)
    entity_type = Column(String(50), nullable=False)
    entity_id = Column(SA_UUID(as_uuid=True), nullable=True)
    user_identifier = Column(String(255), nullable=True)
    ip_address = Column(INET, nullable=True)
    details = Column(JSONB, nullable=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    seq = Column(BigInteger, nullable=True)
    prev_hash = Column(String(64), nullable=True)
    hash = Column(String(64), nullable=True)
    actor_id = Column(SA_UUID(as_uuid=True), nullable=True)
    actor_role = Column(String(64), nullable=True)
    signature = Column(String(256), nullable=True)

    __table_args__ = (
        Index("ix_audit_logs_seq", "seq", unique=True),
    )

    def __repr__(self) -> str:
        return f"<AuditLog(action={self.action_type}, entity={self.entity_type}, seq={self.seq})>"


class FeedbackLabel(Base):
    """
    Admin feedback on AI predictions for model retraining.

    Stores corrections when admin confirms or rejects AI verdicts,
    enabling supervised learning feedback loop.
    """

    __tablename__ = "feedback_labels"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    wallet_address = Column(String(255), nullable=False, index=True)

   
    ai_score = Column(Float, nullable=False)
    ai_risk_level = Column(String(20), nullable=False)
    ai_model_version = Column(String(50), nullable=True)

   
    admin_label = Column(String(20), nullable=False) 
    admin_category = Column(String(50), nullable=True) 
    admin_notes = Column(Text, nullable=True)
    admin_username = Column(String(100), nullable=False, index=True)

   
    used_for_training = Column(Boolean, default=False, index=True)
    training_batch_id = Column(String(50), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    def __repr__(self) -> str:
        return f"<FeedbackLabel(wallet={self.wallet_address[:10]}, label={self.admin_label}, by={self.admin_username})>"


class TransactionCase(Base):
    """Case-management audit trail for analyst actions on a transaction."""

    __tablename__ = "transaction_cases"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
   
    tx_hash = Column(String(66), nullable=False, index=True)
    analyst_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    action = Column(String(20), nullable=False) 
    state = Column(String(20), nullable=False, default='PENDING') 
    note = Column(Text, nullable=True)
    requested_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    decided_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    __table_args__ = (
        CheckConstraint("action IN ('ASSIGN', 'CONFIRM_FRAUD', 'DISMISS', 'ESCALATE')", name="ck_case_action"),
        CheckConstraint("state IN ('PENDING', 'VERIFIED', 'FRAUD', 'IGNORED')", name="ck_case_state"),
    )

    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def __repr__(self) -> str:
        return f"<TransactionCase(tx_hash={self.tx_hash[:10]}..., action={self.action}, state={self.state})>"


class CaseDecision(Base):
    """Four-eyes approval request for a high-impact case action (CONFIRM_FRAUD).

    A requester creates a REQUESTED row; a different admin must approve it before
    the underlying transaction changes state. The unique partial index allows at
    most one open REQUESTED row per (tx_hash, action) so a duplicate request is
    rejected by the database rather than by a check-then-act race.
    """

    __tablename__ = "case_decisions"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tx_hash = Column(String(66), nullable=False, index=True)
    action = Column(String(20), nullable=False, default="CONFIRM_FRAUD")
    analyst_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    requested_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    approved_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    status = Column(String(20), nullable=False, default="REQUESTED", index=True)
    note = Column(Text, nullable=True)
    decision_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("action IN ('CONFIRM_FRAUD', 'DISMISS', 'ESCALATE')", name="ck_case_decision_action"),
        CheckConstraint("status IN ('REQUESTED', 'APPROVED', 'REJECTED')", name="ck_case_decision_status"),
        Index(
            "ux_case_decisions_open",
            "tx_hash",
            "action",
            unique=True,
            postgresql_where=text("status = 'REQUESTED'"),
        ),
    )

    def __repr__(self) -> str:
        return f"<CaseDecision(tx_hash={self.tx_hash[:10]}..., action={self.action}, status={self.status})>"


class NodeEndpoint(Base):
    """Configurable blockchain node endpoints for failover and health monitoring."""

    __tablename__ = "node_endpoints"

    __table_args__ = (
        CheckConstraint("protocol IN ('http', 'https', 'ws', 'wss')", name="ck_node_protocol"),
        CheckConstraint("health_status IN ('unknown', 'healthy', 'degraded', 'down')", name="ck_node_health"),
    )

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    provider_name = Column(String(100), nullable=False, index=True)
    chain = Column(String(50), nullable=False, index=True)
    endpoint_url = Column(String(1024), nullable=False)
    protocol = Column(String(20), nullable=False, default='http') 
    priority = Column(Integer, nullable=False, default=100)
    is_active = Column(Boolean, default=True, index=True)
    health_status = Column(String(20), nullable=False, default='unknown') 
    last_error = Column(Text, nullable=True)
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def __repr__(self) -> str:
        return f"<NodeEndpoint(provider={self.provider_name}, chain={self.chain}, status={self.health_status})>"


class PipelineMetric(Base):
    """Operational metrics for ingestion and decode pipeline performance."""

    __tablename__ = "pipeline_metrics"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    chain = Column(String(50), nullable=False, index=True)
    block_number = Column(BigInteger, nullable=True, index=True)
    throughput_tps = Column(DECIMAL(10, 2), nullable=True)
    ingestion_latency_ms = Column(Integer, nullable=True)
    decode_latency_ms = Column(Integer, nullable=True)
    inserted_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    def __repr__(self) -> str:
        return f"<PipelineMetric(chain={self.chain}, tps={self.throughput_tps}, ingest_ms={self.ingestion_latency_ms})>"


class FeatureStoreConfig(Base):
    """Feature definitions and toggle states used by inference pipelines."""

    __tablename__ = "feature_store_configs"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    feature_key = Column(String(100), nullable=False, unique=True, index=True)
    enabled = Column(Boolean, default=True, index=True)
    expression = Column(Text, nullable=True)
    owner_user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def __repr__(self) -> str:
        return f"<FeatureStoreConfig(key={self.feature_key}, enabled={self.enabled})>"


class ModelRegistry(Base):
    """Model artifacts, versions, and active deployment status."""

    __tablename__ = "model_registry"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    model_name = Column(String(100), nullable=False, index=True)
    version = Column(String(50), nullable=False, index=True)
    artifact_uri = Column(String(1024), nullable=False)
    framework = Column(String(20), nullable=False, default='pkl') 
    is_active = Column(Boolean, default=False, index=True)
    promoted_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    promoted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    def __repr__(self) -> str:
        return f"<ModelRegistry(name={self.model_name}, version={self.version}, active={self.is_active})>"


class PolicyRule(Base):
    """Compliance policy rule definitions for transfer governance decisions."""

    __tablename__ = "policy_rules"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    rule_name = Column(String(120), nullable=False, unique=True, index=True)
    description = Column(Text, nullable=True)
    min_risk_score = Column(Float, nullable=False, default=80.0)
    block_blacklisted = Column(Boolean, default=True)
    block_suspended = Column(Boolean, default=True)
    notify_on_block = Column(Boolean, default=True)
    priority = Column(Integer, nullable=False, default=100)
    is_active = Column(Boolean, default=True, index=True)
    created_by = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def __repr__(self) -> str:
        return f"<PolicyRule(name={self.rule_name}, risk={self.min_risk_score}, active={self.is_active})>"


class NotificationEvent(Base):
    """Notification event log for alert/escalation channels."""

    __tablename__ = "notification_events"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    channel = Column(String(30), nullable=False, index=True) 
    recipient = Column(String(255), nullable=False)
    severity = Column(String(20), nullable=False, default="MEDIUM", index=True)
    message = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="queued", index=True) 

    __table_args__ = (
        CheckConstraint("severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')", name="ck_notif_severity"),
        CheckConstraint("status IN ('queued', 'sent', 'failed')", name="ck_notif_status"),
        CheckConstraint("channel IN ('slack', 'telegram', 'email', 'webhook', 'in_app')", name="ck_notif_channel"),
    )
    notification_metadata = Column("meta", JSONB, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:
        return f"<NotificationEvent(channel={self.channel}, severity={self.severity}, status={self.status})>"


class DiagnosticEvent(Base):
    """Persistent diagnostics event stream for system observability."""

    __tablename__ = "diagnostic_events"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    log_type = Column(String(30), nullable=False, index=True)
    message = Column(Text, nullable=False)
    details = Column(JSONB, nullable=True)
    status_code = Column(Integer, nullable=True, index=True)
    endpoint = Column(String(255), nullable=True, index=True)
    source = Column(String(50), nullable=False, default="backend")
    is_archived = Column(Boolean, nullable=False, default=False, index=True)
    archived_at = Column(DateTime(timezone=True), nullable=True, index=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    __table_args__ = (
        Index("ix_diag_type_time", "log_type", "timestamp"),
    )

    def __repr__(self) -> str:
        return f"<DiagnosticEvent(type={self.log_type}, endpoint={self.endpoint}, status={self.status_code})>"


class MoneyFlowSnapshot(Base):
    """Daily aggregated inflow/outflow for the whole network or specific wallets."""

    __tablename__ = "money_flow_snapshots"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    inflow_eth = Column(Float, default=0.0)
    outflow_eth = Column(Float, default=0.0)
    chain_id = Column(String(50), default='ethereum', index=True)
    wallet_address = Column(String(255), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    def __repr__(self) -> str:
        return f"<MoneyFlowSnapshot(chain={self.chain_id}, inflow={self.inflow_eth}, outflow={self.outflow_eth})>"


class ExchangeRate(Base):
    """Exchange rates for currency conversion, stored in DB instead of hardcoded."""

    __tablename__ = "exchange_rates"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    chain = Column(String(50), nullable=False, index=True)
    from_currency = Column(String(10), nullable=False, default='ETH')
    to_currency = Column(String(10), nullable=False, default='USD')
    rate = Column(DECIMAL(18, 8), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def __repr__(self) -> str:
        return f"<ExchangeRate(chain={self.chain}, {self.from_currency}/{self.to_currency}={self.rate})>"


class ComplianceKPI(Base):
    """Historical snapshots of compliance metrics for reporting."""

    __tablename__ = "compliance_kpis"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    metric_key = Column(String(100), nullable=False, index=True)
    metric_value = Column(Float, nullable=False)
    category = Column(String(50), nullable=True, index=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    def __repr__(self) -> str:
        return f"<ComplianceKPI(key={self.metric_key}, value={self.metric_value})>"


class SystemHealthSnapshot(Base):
    """Aggregated SLO/health data for system administration."""

    __tablename__ = "system_health_snapshots"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    availability_pct = Column(Float, default=100.0)
    latency_p95_ms = Column(Float, default=0.0)
    error_budget_burn = Column(Float, default=0.0)
    sample_points = Column(Integer, default=0)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    def __repr__(self) -> str:
        return f"<SystemHealthSnapshot(availability={self.availability_pct}, p95={self.latency_p95_ms})>"


class AIThreatLog(Base):
    """Persistent history of threats detected by the AI deep scan engine."""

    __tablename__ = "ai_threat_logs"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    wallet_address = Column(String(255), nullable=False, index=True)
    threat_type = Column(String(50), nullable=False, index=True)
    risk_score = Column(Float, nullable=False)
    details = Column(JSONB, nullable=True)
    detected_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    def __repr__(self) -> str:
        return f"<AIThreatLog(wallet={self.wallet_address[:10]}, type={self.threat_type}, score={self.risk_score})>"


class UsageLog(Base):
    """Tracking API calls and system usage for billing and auditing."""

    __tablename__ = "usage_logs"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(SA_UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=True, index=True)
    user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    endpoint = Column(String(255), nullable=False)
    method = Column(String(10), nullable=False)
    status_code = Column(Integer)
    response_time_ms = Column(Integer)
    ip_address = Column(String(45))
    user_agent = Column(Text)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    __table_args__ = (
        Index("ix_usage_org_time", "organization_id", "timestamp"),
    )

    def __repr__(self) -> str:
        return f"<UsageLog(org={self.organization_id}, endpoint={self.endpoint}, status={self.status_code})>"


class AuthSession(Base):
    """User authentication sessions and tokens."""

    __tablename__ = "auth_sessions"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    token_hash = Column(String(255), nullable=False, unique=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:
        return f"<AuthSession(user_id={self.user_id}, expires_at={self.expires_at})>"


class UserProfile(Base):
    """User profile details and preferences."""

    __tablename__ = "user_profiles"

    id = Column(SA_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(SA_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, unique=True, index=True)
    full_name = Column(String(255), nullable=True)
    phone = Column(String(50), nullable=True)
    address = Column(String(500), nullable=True)
    preferences = Column(JSON, nullable=True, default=lambda: {"email": True, "push": False, "sms": False})
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user = relationship("User", back_populates="profile")

    def __repr__(self) -> str:
        return f"<UserProfile(user_id={self.user_id}, full_name={self.full_name})>"



class Feedback(Base):
    """End-user feedback message (bug report / suggestion / general)."""

    __tablename__ = "feedback"

    id = Column(String(36), primary_key=True)
    category = Column(String(50), nullable=False, default="general")
    message = Column(Text, nullable=False)
    wallet_address = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    def __repr__(self) -> str:
        return f"<Feedback(category={self.category}, created_at={self.created_at})>"
