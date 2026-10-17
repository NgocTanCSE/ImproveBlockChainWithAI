"""
Admin Diagnostics Module
Provides logging, audit trails, and system health checks for admin dashboard.
"""

import logging
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Any, Optional
from enum import Enum
from sqlalchemy import text

from app.core.database import SessionLocal
from app.models.models import DiagnosticEvent

logger = logging.getLogger(__name__)

class DiagnosticLogType(str, Enum):
    """Types of diagnostic events."""
    INFO = "info"
    WARNING = "warning"
    ERROR = "error"
    API_CALL = "api_call"
    API_ERROR = "api_error"
    SEED_DATA = "seed_data"
    DATABASE = "database"
    AI_SERVICE = "ai_service"


class DiagnosticLog:
    """In-memory diagnostic log storage (ring buffer)."""

    MAX_LOGS = 1000  # Keep last 1000 entries

    def __init__(self):
        self.logs: List[Dict[str, Any]] = []
        self.endpoint_stats: Dict[str, Dict[str, Any]] = {}

    def add_log(
        self,
        log_type: DiagnosticLogType,
        message: str,
        details: Optional[Dict[str, Any]] = None,
        status_code: Optional[int] = None,
        endpoint: Optional[str] = None,
    ):
        """Add a diagnostic log entry."""
        entry = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "log_type": log_type.value,
            "type": log_type.value,
            "message": message,
            "details": details or {},
            "status_code": status_code,
            "endpoint": endpoint,
        }

        self.logs.append(entry)
        if len(self.logs) > self.MAX_LOGS:
            self.logs = self.logs[-self.MAX_LOGS:]

        # Track endpoint statistics
        if endpoint:
            if endpoint not in self.endpoint_stats:
                self.endpoint_stats[endpoint] = {
                    "total_calls": 0,
                    "success_count": 0,
                    "error_count": 0,
                    "last_status_code": None,
                    "last_error": None,
                    "last_called": None,
                }

            stats = self.endpoint_stats[endpoint]
            stats["total_calls"] += 1
            stats["last_called"] = entry["timestamp"]
            stats["last_status_code"] = status_code

            if log_type == DiagnosticLogType.API_ERROR or (status_code and status_code >= 400):
                stats["error_count"] += 1
                stats["last_error"] = message
            else:
                stats["success_count"] += 1

    def get_recent_logs(self, limit: int = 50, log_type: Optional[str] = None) -> List[Dict[str, Any]]:
        """Get recent logs, optionally filtered by type."""
        filtered = self.logs
        if log_type:
            filtered = [log for log in filtered if log["type"] == log_type]
        return filtered[-limit:]

    def get_endpoint_stats(self) -> Dict[str, Dict[str, Any]]:
        """Get statistics for all endpoints."""
        return self.endpoint_stats

    def clear(self):
        """Clear all logs."""
        self.logs.clear()
        self.endpoint_stats.clear()


# Global diagnostic logger instance
diagnostic_logger = DiagnosticLog()


def log_diagnostic(
    log_type: DiagnosticLogType,
    message: str,
    details: Optional[Dict[str, Any]] = None,
    status_code: Optional[int] = None,
    endpoint: Optional[str] = None,
):
    """Log a diagnostic event."""
    diagnostic_logger.add_log(log_type, message, details, status_code, endpoint)

    # Also log to Python logger
    log_level = {
        DiagnosticLogType.ERROR: logging.ERROR,
        DiagnosticLogType.WARNING: logging.WARNING,
        DiagnosticLogType.API_ERROR: logging.ERROR,
    }.get(log_type, logging.INFO)

    logger.log(log_level, f"[{log_type.value.upper()}] {message}")

    # Persist to DB so diagnostics survive process restarts and can be queried globally.
    db = None
    try:
        db = SessionLocal()
        db.add(
            DiagnosticEvent(
                log_type=log_type.value,
                message=message,
                details=details or {},
                status_code=status_code,
                endpoint=endpoint,
                source="backend",
            )
        )
        db.commit()
    except Exception as exc:
        logger.warning(f"Failed to persist diagnostic log event: {exc}")
        if db is not None:
            db.rollback()
    finally:
        if db is not None:
            db.close()


def get_seed_data_counts(database_session) -> Dict[str, int]:
    """Get counts of all seeded data types.

    Wraps each query so a transient SQLite corruption during a /accounts-style
    unclean shutdown doesn't crash the admin diagnostics endpoint.
    """
    from app.models.models import (
        User, Wallet, Transaction, Alert, BlockedTransfer, TransactionCase,
        PolicyRule, NotificationEvent, FeatureStoreConfig, ModelRegistry,
        NodeEndpoint, PipelineMetric, AuditLog
    )

    models_to_count = [
        ("users", User),
        ("wallets", Wallet),
        ("transactions", Transaction),
        ("alerts", Alert),
        ("blocked_transfers", BlockedTransfer),
        ("transaction_cases", TransactionCase),
        ("policy_rules", PolicyRule),
        ("notification_events", NotificationEvent),
        ("feature_store_configs", FeatureStoreConfig),
        ("model_registry", ModelRegistry),
        ("node_endpoints", NodeEndpoint),
        ("pipeline_metrics", PipelineMetric),
        ("audit_logs", AuditLog),
        ("diagnostic_events", DiagnosticEvent),
    ]

    counts: Dict[str, int] = {}
    for label, model in models_to_count:
        try:
            counts[label] = database_session.query(model).count()
        except Exception:
            counts[label] = 0
    return counts


def get_database_health(database_session) -> Dict[str, Any]:
    """Check database health and schema."""
    try:
        result = database_session.execute(text("SELECT 1"))
        return {
            "status": "connected",
            "error": None,
        }
    except Exception as e:
        return {
            "status": "error",
            "error": str(e),
        }


def get_system_status(database_session) -> Dict[str, Any]:
    """Get overall system status for admin diagnostics."""
    from app.core.config import (
        CLOUDFLARE_API_TOKEN,
        CF_ACCOUNT_ID,
        CLOUDFLARE_MODEL,
        DATABASE_URL,
    )

    seed_counts = get_seed_data_counts(database_session)
    db_health = get_database_health(database_session)

    cf_configured = bool(CLOUDFLARE_API_TOKEN) and bool(CF_ACCOUNT_ID)

    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database": {
            "url": DATABASE_URL.split("@")[0] if "@" in DATABASE_URL else DATABASE_URL[:50],  # Hide credentials
            "health": db_health,
        },
        "ai_service": {
            "provider": "cloudflare_workers_ai",
            "cloudflare_model": CLOUDFLARE_MODEL,
            "cloudflare_api_token_configured": cf_configured,
            "cloudflare_token_configured": cf_configured,
            # Legacy key names kept so cached/frontend code keeps reading the same shape
            # (backed by Cloudflare config — no Gemini involved anywhere).
            "gemini_api_key_configured": cf_configured,
            "gemini_model": CLOUDFLARE_MODEL,
            "hf_token_configured": cf_configured,
        },
        "seed_data": seed_counts,
        "endpoints": diagnostic_logger.get_endpoint_stats(),
        "recent_errors": [
            log for log in diagnostic_logger.get_recent_logs(limit=20)
            if log["type"] in ["error", "api_error"]
        ],
    }
