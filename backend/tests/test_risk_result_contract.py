"""The scan and risk endpoints must expose the same canonical RiskResult keys."""

from __future__ import annotations

from .conftest import auth_headers, make_user

CANONICAL_KEYS = {
    "schema_version",
    "wallet",
    "risk_score",
    "risk_level",
    "confidence",
    "signals",
    "cluster_id",
    "network_findings",
    "model_version",
    "policy_version",
    "evidence_id",
}


def _wallet(db, address: str):
    from app.models.models import Wallet

    wallet = Wallet(address=address, account_status="active", risk_score=0.0)
    db.add(wallet)
    db.commit()
    return wallet


def test_scan_and_risk_share_canonical_result(client, db):
    address = "0x" + "c" * 40
    _wallet(db, address)
    admin = make_user(db, "admin")

    scan = client.post(
        f"/wallets/{address}/scan",
        json={"force": True, "tx_limit": 20, "window_days": 30, "chain": "ethereum"},
        headers=auth_headers(admin),
    )
    assert scan.status_code == 200, scan.text
    scan_data = scan.json()["data"]
    assert CANONICAL_KEYS <= set(scan_data)
    assert scan_data["schema_version"] == "risk-result/v1"
    assert scan_data["wallet"] == address
    assert isinstance(scan_data["signals"], list)
    assert isinstance(scan_data["network_findings"], dict)

    risk = client.get(f"/wallets/{address}/risk", headers=auth_headers(admin))
    assert risk.status_code == 200, risk.text
    risk_data = risk.json()["data"]
    assert CANONICAL_KEYS <= set(risk_data)
    assert risk_data["schema_version"] == scan_data["schema_version"]
    assert risk_data["wallet"] == scan_data["wallet"]
    assert risk_data["risk_level"] == scan_data["risk_level"]
