"""Project-level test environment.

Importing ``app.audit`` (or any ``app.*`` module) reads ``DATABASE_URL`` at import
time, and pytest imports test modules before any fixture runs. Without this file a
combined run such as ``pytest backend/tests tests ai/tests`` connects to the
default host ``db`` and every test errors while running the same suites
individually passes.
"""

from __future__ import annotations

import os

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://blockchain:blockchain_main@127.0.0.1:55434/blockchain_main",
)

os.environ.setdefault("DATABASE_URL", TEST_DATABASE_URL)
os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("AUTH_DISABLED", "false")
os.environ.setdefault("JWT_SECRET_KEY", "test-only-secret-not-for-production")
os.environ.setdefault("ML_SCORING_MODE", "shadow")
