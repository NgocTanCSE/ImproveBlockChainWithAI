"""Tests for the ops/AI/pipeline/accounts/analyze routes added for the dashboard."""
import uuid
import pytest
from sqlalchemy import text
from app.core.database import SessionLocal


@pytest.fixture(scope="module")
def admin_token(client):
    uname = f"ops_admin_{uuid.uuid4().hex[:6]}"
    reg = client.post("/auth/_legacy_/register", json={
        "username": uname, "email": f"{uname}@test.com",
        "password": "Pass@1234", "wallet_address": None,
    })
    if reg.status_code == 429:
        pytest.skip("Rate limited")
    assert reg.status_code == 201, reg.text
    db = SessionLocal()
    try:
        db.execute(text("UPDATE users SET role='admin' WHERE username=:u"), {"u": uname})
        db.commit()
    finally:
        db.close()
    login = client.post("/auth/login", data={"username": uname, "password": "Pass@1234"})
    assert login.status_code == 200
    return login.json()["access_token"]


class TestNewOpsRoutes:
    def test_accounts_shape(self, client, admin_token):
        resp = client.get("/accounts?limit=5", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        if data:
            item = data[0]
            for key in ("address", "label", "entity_type", "account_status", "risk_score", "balance_eth", "total_transactions"):
                assert key in item, key

    def test_accounts_risky_filters(self, client, admin_token):
        resp = client.get("/accounts/risky?min_risk=80&limit=50", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        for item in resp.json():
            assert item["risk_score"] >= 80

    def test_model_registry_active_only(self, client, admin_token):
        resp = client.get("/ops/ai/model-registry/active", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        for item in resp.json()["items"]:
            assert item["is_active"] is True

    def test_pipeline_metrics_summary_shape(self, client, admin_token):
        resp = client.get("/ops/system/pipeline-metrics/summary", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        data = resp.json()
        for key in ("total_points", "avg_throughput_tps", "avg_ingestion_latency_ms", "avg_decode_latency_ms", "last_block_number"):
            assert key in data, key

    def test_node_endpoints_only_active(self, client, admin_token):
        resp = client.get("/ops/system/node-endpoints?only_active=true", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        for item in resp.json()["items"]:
            assert item["is_active"] is True

    def test_data_integrity_report_shape(self, client, admin_token):
        resp = client.get("/ops/system/data-integrity", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        data = resp.json()
        for key in ("overall_ok", "counts", "checks", "missing_controls", "role_readiness"):
            assert key in data, key
        assert isinstance(data["checks"], list)

    def test_data_integrity_export_json(self, client, admin_token):
        resp = client.get("/ops/system/data-integrity/export?format=json", headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 200
        assert "report" in resp.json()["data"]

    def test_data_integrity_export_csv(self, client, admin_token):
        resp = client.get("/ops/system/data-integrity/export?format=csv", headers={"Authorization": f"Bearer {admin_token}"})
        data = resp.json()["data"]
        assert data["filename"].endswith(".csv")
        assert "csv" in data

    def test_analyze_wallet(self, client, admin_token):
        acc = client.get("/accounts?limit=1", headers={"Authorization": f"Bearer {admin_token}"})
        if acc.status_code != 200 or not acc.json():
            pytest.skip("No wallets seeded")
        candidates = [a["address"] for a in acc.json() if len(a.get("address", "")) == 42]
        if not candidates:
            pytest.skip("No wallets with a valid 0x+40 address")
        aresp = client.get(f"/analyze/{candidates[0]}", headers={"Authorization": f"Bearer {admin_token}"})
        assert aresp.status_code == 200
        body = aresp.json()
        for key in ("address", "risk_score", "risk_level", "transaction_count"):
            assert key in body, key

    def test_analyze_not_found(self, client, admin_token):
        resp = client.get("/analyze/0x" + "0" * 40, headers={"Authorization": f"Bearer {admin_token}"})
        assert resp.status_code == 404