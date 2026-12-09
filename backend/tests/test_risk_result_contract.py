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

"""The scan and risk endpoints must expose the same canonical RiskResult keys."""

from __future__ import annotations

from .conftest import auth_headers, make_user

CANONICAL_KEYS = {
    "schema_version",
    "wallet",
    "risk_score",
    "model_score",
    "risk_level",
    "confidence",
    "signals",
    "cluster_id",
    "network_findings",
    "model_version",
    "feature_version",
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
    assert scan_data["evidence_id"], "scan must produce a decision event"
    model_health = scan_data.get("model_health") or {}
    assert scan_data["model_version"] != "unknown"
    assert scan_data["model_version"] == model_health.get("model_version")
    assert scan_data["model_version"] in str(model_health.get("model_dir", ""))
    assert scan_data["feature_version"] == model_health.get("feature_version")
    assert scan_data["feature_version"]

    risk = client.get(f"/wallets/{address}/risk", headers=auth_headers(admin))
    assert risk.status_code == 200, risk.text
    risk_data = risk.json()["data"]
    assert CANONICAL_KEYS <= set(risk_data)
    assert risk_data["schema_version"] == scan_data["schema_version"]
    assert risk_data["wallet"] == scan_data["wallet"]
    assert risk_data["risk_level"] == scan_data["risk_level"]
    assert risk_data["evidence_id"] == scan_data["evidence_id"]
