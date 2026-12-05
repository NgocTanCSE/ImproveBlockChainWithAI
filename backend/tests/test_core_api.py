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
