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

"""Core engine API: scan alias, batch scan, and graph-first clusters."""

from __future__ import annotations

from decimal import Decimal

from .conftest import auth_headers, make_user


def test_clusters_and_scan_alias(client, db, cleanup):
    from app.models.models import Transaction, Wallet

    root = "0x" + "e" * 40
    peer = "0x" + "f" * 40
    db.add_all(
        [
            Wallet(address=root, account_status="active", risk_score=55.0),
            Wallet(address=peer, account_status="active", risk_score=10.0),
            Transaction(
                tx_hash="0x" + "e" * 64,
                from_address=root,
                to_address=peer,
                value=Decimal(2 * 10**18),
                status=1,
            ),
        ]
    )
    db.commit()
    admin = make_user(db, "admin")

    stats = client.get(
        "/statistics/dashboard?chain=ethereum", headers=auth_headers(admin)
    )
    assert stats.status_code == 200, stats.text
    overview = stats.json()["overview"]
    for key in (
        "total_wallets",
        "total_transactions",
        "total_clusters",
        "scan_latency_p95_ms",
        "risk_critical",
        "risk_high",
        "risk_medium",
        "risk_low",
    ):
        assert key in overview

    evidence = client.get("/evidence?limit=5", headers=auth_headers(admin))
    assert evidence.status_code == 200, evidence.text
    assert "items" in evidence.json()["data"]

    clusters = client.get("/clusters?limit=10", headers=auth_headers(admin))
    assert clusters.status_code == 200, clusters.text
    payload = clusters.json()["data"]
    assert payload["count"] >= 1
    assert any(
        root in cluster["members"] and peer in cluster["members"]
        for cluster in payload["clusters"]
    )

    scan = client.post(
        f"/scan/{root}",
        json={"force": True, "tx_limit": 20, "window_days": 30, "chain": "ethereum"},
        headers=auth_headers(admin),
    )
    assert scan.status_code == 200, scan.text
    assert scan.json()["data"]["schema_version"] == "risk-result/v1"
    assert scan.json()["data"]["evidence_id"]

    network = client.get(
        f"/wallets/{root}/network?depth=1", headers=auth_headers(admin)
    )
    assert network.status_code == 200, network.text
    assert network.json()["data"]["root"] == root

    batch = client.post(
        "/scan/batch",
        json={"wallets": ["not-an-address"], "force": True},
        headers=auth_headers(admin),
    )
    assert batch.status_code == 200, batch.text
    assert batch.json()["data"]["count"] == 0
    assert len(batch.json()["data"]["errors"]) == 1


def test_scan_fails_closed_when_model_is_unavailable(client, db, cleanup, monkeypatch):
    from ai.ai_engine import MLRiskPredictor
    from app.models.models import Wallet

    address = "0x" + "d" * 40
    db.add(Wallet(address=address, account_status="active", risk_score=0.0))
    db.commit()
    admin = make_user(db, "admin")

    monkeypatch.setattr(MLRiskPredictor, "health", lambda self: {"available": False})

    response = client.post(
        f"/scan/{address}",
        json={"force": True, "tx_limit": 20, "window_days": 30, "chain": "ethereum"},
        headers=auth_headers(admin),
    )

    assert response.status_code == 503, response.text
    assert "model unavailable" in response.text.lower()
