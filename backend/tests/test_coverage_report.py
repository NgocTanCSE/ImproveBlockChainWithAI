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

"""Capability coverage must be measured and reported as gaps, not implied.

Entity attribution and sanctions ingestion answer different questions and are
missing for different reasons, so they are separate endpoints (and separate
blocks in the load report). These tests pin that the numbers come from the
database and that a fixture blacklist is never presented as a sanctions feed.
"""

from __future__ import annotations

import uuid

from .conftest import auth_headers, make_user


def _wallet(db, *, entity_type: str | None, risk: float = 10.0):
    from app.models.models import Wallet

    wallet = Wallet(
        id=uuid.uuid4(),
        address="0x" + uuid.uuid4().hex[:40],
        entity_type=entity_type,
        account_status="active",
        risk_score=risk,
    )
    db.add(wallet)
    return wallet


def _blacklist(db, *, source: str, category: str, is_active: bool = True):
    from app.models.models import Blacklist

    row = Blacklist(
        id=uuid.uuid4(),
        address="0x" + uuid.uuid4().hex[:40],
        source=source,
        category=category,
        severity="HIGH",
        is_active=is_active,
    )
    db.add(row)
    return row


def test_entity_attribution_counts_unknown_as_unattributed(client, db, cleanup):
    admin = make_user(db, "admin")
    _wallet(db, entity_type="Retail Trader")
    _wallet(db, entity_type="Retail Trader")
    _wallet(db, entity_type="Unknown")
    _wallet(db, entity_type=None)
    _wallet(db, entity_type="  ")
    db.commit()

    response = client.get("/ops/system/coverage", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    report = response.json()["entity_attribution"]

    assert report["total_wallets"] == 5
    assert report["labeled_wallets"] == 2
    assert report["unknown_wallets"] == 3
    assert report["coverage_pct"] == 40.0
    assert report["source"]["kind"] == "fixture"
    assert report["source"]["licensed_source"] is None
    # Fixture labels are not defensible attribution.
    assert report["production_ready"] is False


def test_entity_attribution_orders_types_by_wallet_count(client, db, cleanup):
    admin = make_user(db, "admin")
    for _ in range(3):
        _wallet(db, entity_type="Smurf Mule")
    _wallet(db, entity_type="Mixer Gateway")
    db.commit()

    response = client.get("/ops/system/coverage", headers=auth_headers(admin))
    types = response.json()["entity_attribution"]["by_entity_type"]
    assert types[0] == {"entity_type": "Smurf Mule", "wallets": 3}
    assert types[1] == {"entity_type": "Mixer Gateway", "wallets": 1}


def test_sanctions_report_marks_seed_rows_as_fixture(client, db, cleanup):
    admin = make_user(db, "admin")
    _blacklist(db, source="OFAC / Chain Sentinel Intelligence", category="Tornado Cash / Mixer")
    _blacklist(db, source="Anti-Phishing Feed", category="Phishing / Scam Drainer")
    _blacklist(db, source="Vendor X", category="sanctions", is_active=False)
    db.commit()

    response = client.get("/ops/system/coverage", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    report = response.json()["sanctions_ingestion"]

    assert report["total_entries"] == 3
    assert report["active_entries"] == 2
    assert report["fixture_entries"] == 2
    assert report["feed"]["configured"] is False
    assert report["feed"]["provider"] is None
    assert report["feed"]["lists"] == []
    assert report["production_ready"] is False
    kinds = {row["source"]: row["kind"] for row in report["sources"]}
    assert kinds["OFAC / Chain Sentinel Intelligence"] == "fixture"
    assert kinds["Anti-Phishing Feed"] == "fixture"
    assert kinds["Vendor X"] == "unknown"


def test_ingestion_lag_reports_blocks_and_seconds_separately(client, db, cleanup, monkeypatch):
    from app import coverage_report
    from app.models.models import PipelineMetric, Transaction

    admin = make_user(db, "admin")
    db.add(
        Transaction(
            id=uuid.uuid4(),
            tx_hash="0x" + uuid.uuid4().hex + uuid.uuid4().hex[:2],
            from_address="0x" + "1" * 40,
            to_address="0x" + "2" * 40,
            value=0,
            block_number=100,
            timestamp=coverage_report.datetime.now(coverage_report.timezone.utc),
        )
    )
    db.add(
        PipelineMetric(
            chain="ethereum",
            block_number=100,
            throughput_tps=3,
            ingestion_latency_ms=7,
            decode_latency_ms=3,
        )
    )
    db.commit()

    monkeypatch.setattr(
        coverage_report,
        "_rpc_chain_head",
        lambda: {"reachable": True, "block": 140, "block_at": None, "error": None},
    )

    response = client.get("/ops/system/ingestion-lag", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    report = response.json()

    assert report["chain_head_block"] == 140
    assert report["indexed_head_block"] == 100
    assert report["lag_blocks"] == 40
    assert report["comparable"] is True
    assert report["verdict"] == "BEHIND"
    # Processing latency is a different measurement and stays separate.
    assert report["processing"]["samples"] == 1
    assert report["processing"]["ingest_p95_ms"] == 7.0
    assert report["processing"]["decode_p50_ms"] == 3.0


def test_ingestion_lag_is_unmeasured_when_rpc_is_down(client, db, cleanup, monkeypatch):
    from app import coverage_report

    admin = make_user(db, "admin")
    monkeypatch.setattr(
        coverage_report,
        "_rpc_chain_head",
        lambda: {"reachable": False, "block": None, "block_at": None, "error": "no reachable RPC"},
    )

    response = client.get("/ops/system/ingestion-lag", headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["chain_reachable"] is False
    assert report["lag_blocks"] is None
    assert report["verdict"] == "UNMEASURED"


def test_ingestion_lag_uses_the_ingester_checkpoint_cursor(
    client, db, cleanup, monkeypatch, tmp_path
):
    """The checkpoint is the block the worker finished; it outranks MAX(block)."""
    from app import coverage_report
    from app.models.models import Transaction

    checkpoint = tmp_path / "last_block.txt"
    checkpoint.write_text("135", encoding="utf-8")
    monkeypatch.setattr(coverage_report, "CHECKPOINT_FILE", str(checkpoint))

    admin = make_user(db, "admin")
    db.add(
        Transaction(
            id=uuid.uuid4(),
            tx_hash="0x" + uuid.uuid4().hex + uuid.uuid4().hex[:2],
            from_address="0x" + "1" * 40,
            to_address="0x" + "2" * 40,
            value=0,
            block_number=131,
            timestamp=coverage_report.datetime.now(coverage_report.timezone.utc),
        )
    )
    db.commit()

    monkeypatch.setattr(
        coverage_report,
        "_rpc_chain_head",
        lambda: {"reachable": True, "block": 140, "block_at": None, "error": None},
    )
    monkeypatch.setattr(coverage_report, "_block_timestamp", lambda block: None)

    report = client.get("/ops/system/ingestion-lag", headers=auth_headers(admin)).json()
    assert report["checkpoint_block"] == 135
    assert report["cursor_source"] == "checkpoint"
    assert report["indexed_head_block"] == 135
    assert report["lag_blocks"] == 5
    assert report["verdict"] == "BEHIND"


def test_ingestion_lag_ignores_fixture_blocks_above_the_chain_head(
    client, db, cleanup, monkeypatch
):
    """A load-test fixture seeds block 18,000,000+; that must not read as lag 0."""
    from app import coverage_report
    from app.models.models import Transaction

    admin = make_user(db, "admin")
    for block, scenario in ((100, None), (18_000_011, "load-fixture")):
        db.add(
            Transaction(
                id=uuid.uuid4(),
                tx_hash="0x" + uuid.uuid4().hex + uuid.uuid4().hex[:2],
                from_address="0x" + "1" * 40,
                to_address="0x" + "2" * 40,
                value=0,
                block_number=block,
                scenario_id=scenario,
                timestamp=coverage_report.datetime.now(coverage_report.timezone.utc),
            )
        )
    db.commit()

    monkeypatch.setattr(
        coverage_report,
        "_rpc_chain_head",
        lambda: {"reachable": True, "block": 140, "block_at": None, "error": None},
    )

    response = client.get("/ops/system/ingestion-lag", headers=auth_headers(admin))
    report = response.json()
    assert report["indexed_head_block"] == 100
    assert report["lag_blocks"] == 40
    assert report["verdict"] == "BEHIND"


def test_coverage_endpoints_require_a_reader(client, db, cleanup):
    response = client.get("/ops/system/coverage")
    assert response.status_code in (401, 403)
    response = client.get("/ops/system/ingestion-lag")
    assert response.status_code in (401, 403)
