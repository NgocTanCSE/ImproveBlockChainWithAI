import os
import pytest
from fastapi.testclient import TestClient






os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://blockchain:blockchain_main@localhost:5432/blockchain_main",
)
os.environ["AUTH_DISABLED"] = "false"
os.environ["JWT_SECRET_KEY"] = "test-secret-key-for-pytest-only-32chars+"


from app.main import app

@pytest.fixture(scope="session")
def client() -> TestClient:
    """TestClient fixture for the whole test session."""
    return TestClient(app)
