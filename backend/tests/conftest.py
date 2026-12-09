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

"""Backend tests against a disposable PostgreSQL instance.

Every test imports ``app.main`` only after ``DATABASE_URL`` points at the test
database, because the app runs ``_initialize_database()`` at import time. The
schema is dropped and recreated per session so each run starts from a known
state.
"""
from __future__ import annotations

import os
import uuid

import pytest

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://blockchain:blockchain_main@127.0.0.1:55434/blockchain_main",
)


def _database_available() -> bool:
    try:
        import psycopg2

        connection = psycopg2.connect(TEST_DATABASE_URL, connect_timeout=3)
        connection.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(
    not _database_available(),
    reason=(
        "requires PostgreSQL; start one with: docker run -d --name sentinel-test-pg "
        "-e POSTGRES_USER=blockchain -e POSTGRES_PASSWORD=blockchain_main "
        "-e POSTGRES_DB=blockchain_main -p 55434:5432 postgres:16-alpine"
    ),
)


@pytest.fixture(scope="session")
def app_module():
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL
    os.environ["ENVIRONMENT"] = "test"
    os.environ["AUTH_DISABLED"] = "false"
    os.environ["JWT_SECRET_KEY"] = "test-only-secret-not-for-production"
    os.environ["ENABLE_BOOTSTRAP_ADMIN"] = "1"
    os.environ["ML_SCORING_MODE"] = "shadow"
    os.environ["SKIP_SEEDING"] = "1"

    from sqlalchemy import text

    from app.core.database import Base, engine

    # Importing app.main runs its startup seeding against the test database. The
    # schema is dropped and recreated afterwards so tests start from an empty,
    # known state instead of the 10k demo universe.
    import app.main as main

    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    with engine.begin() as connection:
        connection.execute(text('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"'))

    main.ensure_schema()
    yield main


@pytest.fixture()
def client(app_module):
    from fastapi.testclient import TestClient

    with TestClient(app_module.app) as test_client:
        yield test_client


@pytest.fixture()
def db(app_module):
    from app.core.database import SessionLocal

    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def cleanup(app_module):
    """Delete rows created by a test so tests stay independent.

    Each table gets its own transaction: a blocked DELETE (the audit trigger) or a
    missing table must not abort the clean-up of the remaining tables.
    """
    from sqlalchemy import text

    from app.core.database import engine

    yield
    for table in (
        "case_decisions",
        "transaction_cases",
        "risk_assessments",
        "user_warnings",
        "blocked_transfers",
        "alerts",
        "transactions",
        "wallets",
        "blacklist",
        "users",
        "audit_logs",
    ):
        try:
            with engine.begin() as connection:
                connection.execute(text(f"DELETE FROM {table}"))
        except Exception:
            continue


def make_user(db, role: str = "admin") -> "User":
    from app.auth import get_password_hash
    from app.models.models import User

    suffix = uuid.uuid4().hex[:8]
    user = User(
        username=f"{role}_{suffix}",
        email=f"{role}_{suffix}@example.com",
        password_hash=get_password_hash("StrongPass@123"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def auth_headers(user) -> dict[str, str]:
    from app.auth import create_access_token

    token = create_access_token({"sub": str(user.id), "username": user.username, "role": user.role})
    return {"Authorization": f"Bearer {token}"}
