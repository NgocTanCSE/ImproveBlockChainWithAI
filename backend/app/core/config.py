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

"""Configuration constants for the backend application."""

import logging
import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

logger = logging.getLogger(__name__)


def _default_database_url() -> str:
    """Return the database URL used when DATABASE_URL is not set.

    The application only supports PostgreSQL.  SQLite was removed as a backend
    (it cannot sustain concurrent writers: uvicorn + scanner + auto-assign +
    feedback-retrain) and cannot be scaled/sharded later.
    """
   
   
   
    if os.name == "nt" and not os.getenv("DATABASE_URL"):
        return "postgresql://blockchain:blockchain_main@localhost:5432/blockchain_main"

    return "postgresql://blockchain:blockchain_main@postgres:5432/blockchain_main"


def _normalize_database_url(raw_url: str) -> str:
    """Strip quotes and provider-specific query parameters that psycopg2 cannot parse."""
    if not raw_url:
        return raw_url

    cleaned_url = raw_url.strip().strip('"').strip("'")

    if cleaned_url.startswith("postgres://"):
        cleaned_url = "postgresql://" + cleaned_url[len("postgres://"):]

   
    if not cleaned_url.startswith("postgresql://"):
        logger.warning(
            f"Unsupported DATABASE_URL backend {cleaned_url!r} — SQLite is not supported "
            "by this project. Only PostgreSQL (postgresql://...) is supported."
        )
        raise ValueError(
            f"Unsupported DATABASE_URL backend: {cleaned_url}. "
            "Only PostgreSQL (postgresql://...) is supported."
        )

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




BLOCKCHAIN_RPC_URL: str = os.getenv("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545")


DATABASE_URL: str = os.getenv("DATABASE_URL", "").strip() or _default_database_url()
DATABASE_URL = _normalize_database_url(DATABASE_URL)






# Env-overridable so a validated retrain can be served without a code change.
MODEL_DIRECTORY: str = os.getenv("RISK_MODEL_DIRECTORY", "v_behaviour_20261208")
RISK_MODEL_FILENAME: str = "risk_model.pkl"
SCALER_FILENAME: str = "scaler.pkl"
FEATURES_FILENAME: str = "model_features.pkl"
DECISION_THRESHOLD_FILENAME: str = "decision_threshold.pkl"


DATASET_PATH: str = "transaction_dataset.csv"
TEST_SPLIT_RATIO: float = 0.2
RANDOM_SEED: int = 42






CLOUDFLARE_API_TOKEN: str = os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
CF_ACCOUNT_ID: str = os.getenv("CF_ACCOUNT_ID", os.getenv("CLOUDFLARE_ACCOUNT_ID", "")).strip()
CLOUDFLARE_MODEL: str = os.getenv("CLOUDFLARE_MODEL", "@cf/meta/llama-3.1-8b-instruct").strip()
CLOUDFLARE_AI_BASE_URL: str = os.getenv("CLOUDFLARE_AI_BASE_URL", "https://api.cloudflare.com/client/v4").strip()
CLOUDFLARE_REQUEST_TIMEOUT_SECONDS: int = int(os.getenv("CLOUDFLARE_REQUEST_TIMEOUT_SECONDS", "30"))

# External LLM egress is opt-in. Configuring a token is not enough: the operator
# must also set ALLOW_EXTERNAL_LLM=1, so the default deployment never sends
# wallet addresses or risk context off-host.
ALLOW_EXTERNAL_LLM: bool = (os.getenv("ALLOW_EXTERNAL_LLM", "0").strip().lower()
                            in ("1", "true", "yes", "on"))
