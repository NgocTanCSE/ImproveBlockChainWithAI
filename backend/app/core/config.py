"""Configuration constants for the backend application."""

import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


def _default_database_url() -> str:
    """Return environment-appropriate default database URL."""
    # Hugging Face Spaces exposes SPACE_ID and provides persistent storage at /data.
    if os.getenv("SPACE_ID"):
        return "sqlite:////data/blockchain_local.db"

    # On Windows local dev, default to sqlite to avoid "db" host resolution errors
    if os.name == "nt" and not os.getenv("DATABASE_URL"):
        return "sqlite:///blockchain_local.db"

    return "postgresql://user:password@db:5432/blockchain_db"


def _normalize_database_url(raw_url: str) -> str:
    """Strip quotes and provider-specific query parameters that psycopg2 cannot parse."""
    if not raw_url:
        return raw_url

    cleaned_url = raw_url.strip().strip('"').strip("'")

    if cleaned_url.startswith("postgres://"):
        cleaned_url = "postgresql://" + cleaned_url[len("postgres://"):]

    if not cleaned_url.startswith("postgresql://"):
        return cleaned_url

    parsed = urlsplit(cleaned_url)
    if not parsed.query:
        return cleaned_url

    allowed_query_keys = {"sslmode", "connect_timeout", "application_name", "target_session_attrs", "options"}
    filtered_query = [
        (key, value)
        for key, value in parse_qsl(parsed.query, keep_blank_values=True)
        if key in allowed_query_keys and value
    ]

    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(filtered_query), parsed.fragment))

# API Configuration
ETHERSCAN_API_KEY: str = os.getenv("ETHERSCAN_API_KEY", "")
ETHERSCAN_BASE_URL: str = "https://api.etherscan.io/v2/api"
ETHERSCAN_CHAIN_ID: int = 1  # Ethereum Mainnet
ETHERSCAN_REQUEST_TIMEOUT: int = 10

# --- Alchemy Configuration REMOVED (using DB-only transaction data) ---
# Alchemy API key and RPC URLs no longer used — all blockchain data
# comes from seeded DB transactions (see seed_demo_transactions.py).
# If you need real-time chain data later, re-add Alchemy client.

# Database Configuration
DATABASE_URL: str = os.getenv(
    "DATABASE_URL",
    _default_database_url()
)
DATABASE_URL = _normalize_database_url(DATABASE_URL)

# Model Paths
# AI model artifacts co-locate with the AI modules inside the top-level `ai/`
# package. ai_engine.py / train_model.py / retrain_from_feedback.py resolve
# model_dir to the module's own directory (dirname(__file__)), so this is
# intentionally empty and kept only for backward compatibility.
MODEL_DIRECTORY: str = ""
RISK_MODEL_FILENAME: str = "risk_model.pkl"
SCALER_FILENAME: str = "scaler.pkl"
FEATURES_FILENAME: str = "model_features.pkl"
DECISION_THRESHOLD_FILENAME: str = "decision_threshold.pkl"

# Dataset Configuration
DATASET_PATH: str = "transaction_dataset.csv"
TEST_SPLIT_RATIO: float = 0.2
RANDOM_SEED: int = 42

# Gemini AI Studio (Generative Language API)
# Prefer GEMINI_API_KEY for explicitness; allow GOOGLE_API_KEY as compatibility alias.
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")
# Use gemini-2.5-flash (newest, best performance)
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GEMINI_API_BASE_URL: str = os.getenv("GEMINI_API_BASE_URL", "https://generativelanguage.googleapis.com/v1")
GEMINI_REQUEST_TIMEOUT_SECONDS: int = int(os.getenv("GEMINI_REQUEST_TIMEOUT_SECONDS", "10"))

REDIS_URL: str = os.getenv("REDIS_URL", "redis://redis:6379/0" if os.getenv("SPACE_ID") else "")

# Legacy HF settings (kept for backward compatibility with older diagnostics payloads/docs).
HF_API_TOKEN: str = os.getenv("HF_TOKEN", "")
