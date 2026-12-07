"""Scan-logic regressions in the AI layer.

These lock in bugs that made the engine look fine on fixtures while returning
0 for every real laundering typology:

* scanning one wallet only loaded that wallet's rows, so fan-in structuring,
  pass-through gateways and value-preserving wash cycles were invisible;
* a 4-hop 10-ETH ring and a mixer gateway both scored 0;
* the deep scan only ran for wallets that already scored >= 40, so the wallet
  that needed the scan never got it;
* ``trace_back`` summed raw wei and labelled the total ETH;
* a bare ``value`` above 1000 wei was re-interpreted as ETH;
* an unix-int timestamp mixed with an ISO string crashed ``sorted()``.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from ai import graph_patterns as graph
from ai.ai_engine import MultiAgentDetectionEngine

ROOT = Path(__file__).resolve().parents[2]


def _scenario(name: str) -> dict:
    return json.loads((ROOT / "scenarios" / f"{name}.json").read_text(encoding="utf-8"))


def _pipeline_txs(name: str) -> list[dict]:
    """Transactions as the scan pipeline hands them to the engine (wei, ISO)."""
    data = _scenario(name)
    return [
        {
            "from_address": tx["from"],
            "to_address": tx["to"],
            "value_wei": int(tx["value_eth"] * 10**18),
            "timestamp": tx["timestamp"],
        }
        for tx in data["transactions"]
    ]


@pytest.fixture
def engine():
    return MultiAgentDetectionEngine(database_session=None)


# ----------------------------------------------------- relational detectors


def test_fan_in_structuring_finds_the_collector_hub():
    hits = graph.fan_in_structuring(_pipeline_txs("structuring-ring"))
    hub = "0x5100000000000000000000000000000000000005"
    assert hub in hits
    assert hits[hub]["sender_count"] == 4
    assert hits[hub]["cv"] < 0.15


def test_fan_in_ignores_a_payroll_fan_out():
    # One payer paying many employees is the opposite shape: distinct senders
    # into the same wallet is required.
    assert graph.fan_in_structuring(_pipeline_txs("normal-payroll")) == {}


def test_pass_through_detects_the_mixer_gateway():
    hits = graph.pass_through(_pipeline_txs("mixer-gateway"))
    gateway = "0x5200000000000000000000000000000000000001"
    assert gateway in hits
    assert hits[gateway]["forward_ratio"] > 0.7


def test_pass_through_ignores_payroll():
    assert graph.pass_through(_pipeline_txs("normal-payroll")) == {}


def test_value_preserving_cycles_only_flags_the_wash_ring():
    ring = "0x5300000000000000000000000000000000000001"
    cycles = graph.value_preserving_cycles(_pipeline_txs("wash-trading-ring"), ring)
    assert cycles and all(cycle["hop_count"] >= 2 for cycle in cycles)

    # The mixer has a 1.2 -> 0.25 -> 7.8 return hop; values do not match, so it
    # must not be reported as a wash cycle.
    gateway = "0x5200000000000000000000000000000000000001"
    assert graph.value_preserving_cycles(_pipeline_txs("mixer-gateway"), gateway) == []


def test_smurf_participants_lists_the_funding_wallets():
    participants = graph.smurf_participants(_pipeline_txs("structuring-ring"))
    assert {
        "0x5100000000000000000000000000000000000001",
        "0x5100000000000000000000000000000000000002",
        "0x5100000000000000000000000000000000000003",
        "0x5100000000000000000000000000000000000004",
    } == set(participants)


def test_smurf_participants_excludes_ordinary_mixer_users():
    # The four traders fund a mixer gateway, but the gateway is not a
    # near-equal fan-in affair, so they must not be branded smurfs.
    assert graph.smurf_participants(_pipeline_txs("mixer-gateway")) == {}


# ------------------------------------------------------------ engine verdicts


@pytest.mark.parametrize(
    "name,expected",
    [
        ("structuring-ring", set(_scenario("structuring-ring")["expected"]["risky_wallets"])),
        ("wash-trading-ring", set(_scenario("wash-trading-ring")["expected"]["risky_wallets"])),
        ("mixer-gateway", set(_scenario("mixer-gateway")["expected"]["risky_wallets"])),
    ],
)
def test_engine_flags_every_expected_risky_wallet(engine, name, expected):
    transactions = _pipeline_txs(name)
    data = _scenario(name)
    for wallet in data["wallets"]:
        result = engine.analyze_wallet(
            wallet_address=wallet["address"], transactions=transactions
        )
        if wallet["address"] in expected:
            assert result["total_score"] >= 70, (
                f"{name}: {wallet['address']} expected risky, got "
                f"{result['total_score']} {result['risk_level']}"
            )
        else:
            assert result["total_score"] == 0, (
                f"{name}: {wallet['address']} is legitimate, got "
                f"{result['total_score']} ({result['breakdown']})"
            )


def test_normal_payroll_stays_low(engine):
    transactions = _pipeline_txs("normal-payroll")
    for wallet in _scenario("normal-payroll")["wallets"]:
        result = engine.analyze_wallet(
            wallet_address=wallet["address"], transactions=transactions
        )
        assert result["risk_level"] == "LOW"
        assert result["total_score"] == 0


def test_deep_scan_runs_even_when_the_wallet_scores_zero(engine):
    transactions = _pipeline_txs("normal-payroll")
    result = engine.analyze_wallet(
        wallet_address="0x5400000000000000000000000000000000000002",
        transactions=transactions,
    )
    # Previous code only ran the deep scan at score >= 40, so a zero score never
    # produced the scan that might have explained it.
    assert "deep_scan" in result
    assert result["deep_scan"] is not None


def test_insight_is_english_regardless_of_score(engine):
    low = engine.analyze_wallet(
        wallet_address="0x5400000000000000000000000000000000000002",
        transactions=_pipeline_txs("normal-payroll"),
    )
    high = engine.analyze_wallet(
        wallet_address="0x5300000000000000000000000000000000000001",
        transactions=_pipeline_txs("wash-trading-ring"),
    )
    for result in (low, high):
        insight = result["ai_insight"]
        assert insight.startswith(("Risk ", "No "))
        assert "Ví" not in insight and "Điểm" not in insight


def test_wallet_age_uses_own_activity_not_the_neighbourhood(engine):
    own = "0x" + "a" * 40
    neighbour = "0x" + "b" * 40
    old = datetime.now(timezone.utc) - timedelta(days=900)
    transactions = [
        {"from_address": neighbour, "to_address": "0x" + "c" * 40,
         "value_wei": 10**18, "timestamp": old},
        {"from_address": own, "to_address": neighbour,
         "value_wei": 10**18, "timestamp": datetime.now(timezone.utc)},
    ]
    result = engine.analyze_wallet(wallet_address=own, transactions=transactions)
    # A neighbour funded 900 days ago must not age this wallet.
    assert result["wallet_age_days"] <= 1


# ------------------------------------------------------------------ deep scan


def test_trace_back_reports_eth_not_raw_wei():
    from ai.deep_scan_service import DeepScanService

    target = "0x" + "a" * 40
    source = "0x" + "b" * 40
    transactions = [
        {"from_address": source, "to_address": target,
         "value_wei": int(0.25 * 10**18), "timestamp": datetime.now(timezone.utc)},
    ]
    trace = DeepScanService.trace_back_funds(transactions, target)
    assert trace["total_traced_value"] == pytest.approx(0.25)
    assert trace["primary_sources"][0][1] == pytest.approx(0.25)


def test_deep_scan_does_not_zero_fill_a_centralized_flag_without_sources():
    from ai.deep_scan_service import DeepScanService

    scan = DeepScanService().perform_deep_scan([], "0x" + "a" * 40)
    assert scan["risk_indicators"]["centralized_funding"] is False


# ------------------------------------------------------------------- units


def test_bare_value_just_above_1000_is_wei_not_eth():
    # The old extractor treated >1000 as wei and <=1000 as ETH, so this flipped
    # unit at an arbitrary boundary.
    tx = {"from_address": "0x" + "a" * 40, "to_address": "0x" + "b" * 40,
          "value": 1001, "timestamp": "2026-11-01T09:00:00Z"}
    assert graph.value_eth(tx) == pytest.approx(1001 / 10**18)
    assert graph.value_eth({**tx, "value_wei": 1001}) == pytest.approx(1001 / 10**18)
    assert graph.value_eth({**tx, "value_eth": 2.0}) == pytest.approx(2.0)


def test_feature_extractor_reads_dust_wei_as_dust():
    from ai.feature_extractor import extract_transaction_features

    wallet = "0x" + "a" * 40
    frame = extract_transaction_features(
        wallet,
        [{"from_address": wallet, "to_address": "0x" + "b" * 40,
          "value": 500, "timestamp": "2026-11-01T09:00:00Z"}],
    )
    assert float(frame.iloc[0]["total Ether sent"]) < 1e-12


def test_feature_extractor_handles_mixed_timestamp_types():
    from ai.feature_extractor import extract_transaction_features

    wallet = "0x" + "a" * 40
    other = "0x" + "b" * 40
    frame = extract_transaction_features(
        wallet,
        [
            {"from_address": wallet, "to_address": other, "value_wei": 10**18,
             "timestamp": 1700000000},
            {"from_address": other, "to_address": wallet, "value_wei": 10**18,
             "timestamp": "2026-11-01T09:00:00Z"},
        ],
    )
    assert float(frame.iloc[0]["Sent tnx"]) == 1.0
    assert float(frame.iloc[0]["Received Tnx"]) == 1.0
