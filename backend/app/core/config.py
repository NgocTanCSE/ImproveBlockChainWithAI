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

# Blockchain RPC Configuration
BLOCKCHAIN_RPC_URL: str = os.getenv("BLOCKCHAIN_RPC_URL", "http://blockchain-node:8545")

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

# Cloudflare Workers AI (Llama 3.1 / Qwen / etc.) for Q&A/chat (replaces the old Gemini path).
# Get a token: https://dash.cloudflare.com/ -> Workers & AI -> AI -> "API Token"
# (scope: Account.AI_Tokens). Leave blank and fill in .env, then restart.
# .strip() guards against trailing \r\n / spaces injected by copy-paste from
# editors or HF Spaces Secrets UI — a common cause of HTTP 401/404 on cloud.
CLOUDFLARE_API_TOKEN: str = os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
CF_ACCOUNT_ID: str = os.getenv("CF_ACCOUNT_ID", os.getenv("CLOUDFLARE_ACCOUNT_ID", "")).strip()
CLOUDFLARE_MODEL: str = os.getenv("CLOUDFLARE_MODEL", "@cf/meta/llama-3.1-8b-instruct").strip()
CLOUDFLARE_AI_BASE_URL: str = os.getenv("CLOUDFLARE_AI_BASE_URL", "https://api.cloudflare.com/client/v4").strip()
CLOUDFLARE_REQUEST_TIMEOUT_SECONDS: int = int(os.getenv("CLOUDFLARE_REQUEST_TIMEOUT_SECONDS", "30"))

REDIS_URL: str = os.getenv("REDIS_URL", "redis://redis:6379/0" if os.getenv("SPACE_ID") else "")

# Hugging Face Inference provider (alternative LLM backend to Cloudflare).
# Set HF_TOKEN (inference/write token, also used by `hf upload` in deploy-hf.sh)
# + HF_INFERENCE_URL, e.g.
#   HF_INFERENCE_URL=https://api-inference.huggingface.co/models/<org>/<model>
HF_API_TOKEN: str = os.getenv("HF_TOKEN", "").strip()
HF_INFERENCE_URL: str = os.getenv("HF_INFERENCE_URL", "").strip()
