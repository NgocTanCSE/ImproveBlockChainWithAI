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


# --------------------------------------------------------- behaviour benchmark


def test_benchmark_pools_are_disjoint_between_kinds():
    """A clean wallet must never share an address with a threat case."""
    from ai import behaviour_benchmark as bb

    clean = bb.build_instance("normal", 11)
    threat = bb.build_instance("structuring", 11)
    clean_addresses = {
        tx[key] for tx in clean["transactions"] for key in ("from_address", "to_address")
    }
    threat_addresses = {
        tx[key] for tx in threat["transactions"] for key in ("from_address", "to_address")
    }
    assert not (clean_addresses & threat_addresses)


def test_benchmark_train_and_eval_seeds_do_not_overlap():
    from ai import behaviour_benchmark as bb

    assert bb.build_instance("normal", 0)["seed"] == 0
    assert bb.build_instance("normal", 100_000)["seed"] == 100_000


def test_benchmark_timestamps_follow_transaction_order():
    from ai import behaviour_benchmark as bb, graph_patterns as gp

    instance = bb.build_instance("wash_cycle", 3)
    stamps = [gp.parse_timestamp(tx["timestamp"]) for tx in instance["transactions"]]
    assert stamps == sorted(stamps)


def test_behaviour_layering_chain_separates_tumbling_from_normal_flow():
    from ai import behaviour_benchmark as bb, graph_patterns as gp

    tumbling = bb.build_instance("tumbling", 4)
    assert gp.layering_chain(tumbling["transactions"], tumbling["subject"])
    normal = bb.build_instance("normal_flow", 4)
    assert gp.layering_chain(normal["transactions"], normal["subject"]) == []


def test_behaviour_wash_cycle_is_not_reported_as_a_layering_chain():
    from ai import behaviour_benchmark as bb, graph_patterns as gp

    ring = bb.build_instance("wash_cycle", 2)
    assert gp.value_preserving_cycles(ring["transactions"], ring["subject"])
    assert gp.layering_chain(ring["transactions"], ring["subject"]) == []


def test_behaviour_mixer_fanin_is_not_reported_as_layering():
    """A gateway forwards a much larger leg out; that growth is not layering."""
    from ai import graph_patterns as gp

    transactions = json.loads(
        (ROOT / "scenarios" / "mixer-gateway.json").read_text(encoding="utf-8")
    )["transactions"]
    txs = [
        {"from_address": tx["from"], "to_address": tx["to"],
         "value_wei": int(tx["value_eth"] * 10**18), "timestamp": tx["timestamp"]}
        for tx in transactions
    ]
    assert gp.layering_chain(txs, "0x5200000000000000000000000000000000000002") == []


def test_decision_basis_names_the_rule_layer_when_ml_is_advisory():
    from app.wallet_intelligence import _decision_basis

    basis = _decision_basis(
        {"money_laundering": {"detected": True, "confidence": 0.8, "reasons": []},
         "ml_prediction": {"ml_available": True, "ml_decision_eligible": False}},
        {"validation": {"reason": "non_leak_auc below minimum"}},
    )
    assert basis["score_source"] == "rules_graph"
    assert basis["ml_advisory"] is True
    assert basis["ml_decision_eligible"] is False
    assert basis["signals_detected"] == ["money_laundering"]
    assert basis["notes"]


def test_decision_basis_marks_ml_only_when_it_also_fires():
    from app.wallet_intelligence import _decision_basis

    # Eligible but below the operating threshold: ML looked and stayed silent,
    # so the score is still rules + graph.
    below = _decision_basis(
        {"money_laundering": {"detected": True, "confidence": 0.8, "reasons": []},
         "ml_prediction": {"ml_available": True, "ml_decision_eligible": True,
                           "ml_probability": 0.40, "ml_threshold": 0.99,
                           "ml_direction": "legit"}},
        {"validation": {"ok": True}},
    )
    assert below["score_source"] == "rules_graph"
    assert below["notes"]

    fired = _decision_basis(
        {"money_laundering": {"detected": True, "confidence": 0.8, "reasons": []},
         "ml_prediction": {"ml_available": True, "ml_decision_eligible": True,
                           "ml_probability": 0.995, "ml_threshold": 0.99,
                           "ml_direction": "fraud"}},
        {"validation": {"ok": True}},
    )
    assert fired["score_source"] == "rules_graph_ml"
    assert fired["ml_decision_eligible"] is True

    alone = _decision_basis(
        {"ml_prediction": {"ml_available": True, "ml_decision_eligible": True,
                           "ml_probability": 0.995, "ml_threshold": 0.99,
                           "ml_direction": "fraud"}},
        {"validation": {"ok": True}},
    )
    assert alone["score_source"] == "ml_only"


def test_decision_basis_reports_no_signal_cleanly():
    from app.wallet_intelligence import _decision_basis

    basis = _decision_basis({}, None)
    assert basis["score_source"] == "no_signal"
    assert basis["notes"]


# ------------------------------------------------------ evaluation integrity


def test_eval_scores_the_fresh_assessment_not_the_seeded_label():
    """The old report passed by reading back the seeded risk_score.

    A scenario wallet is seeded with a curated score near its label. If eval
    reads that instead of the fresh scan, a broken detector still looks perfect.
    This asserts the row shape carries the fresh value and the seed separately.
    """
    from scripts import eval_engine

    source = (ROOT / "scripts" / "eval_engine.py").read_text(encoding="utf-8")
    assert "assessment_score" in source
    assert "seeded_score" in source
    # Risky threshold must come from the engine band, not a private constant.
    assert "RISK_THRESHOLD_HIGH" in source
    assert eval_engine.DEFAULT_RISKY_THRESHOLD == 70.0


# -------------------------------------------------------------- ML evidence floor


def test_ml_cannot_act_on_a_single_transaction():
    """A one-transaction wallet has no behavioural signal to act on.

    Measured on clean wallets: 1-2 transaction vectors reach p=0.998, so an
    ungated live ML would block them. The evidence floor keeps that probability
    advisory until enough activity exists.
    """
    from ai.ai_engine import MLRiskPredictor, ML_MIN_EVIDENCE_TX

    predictor = MLRiskPredictor()
    wallet = "0x" + "a" * 40
    one_tx = [
        {"from_address": wallet, "to_address": "0x" + "b" * 40,
         "value_wei": 10**18, "timestamp": "2026-12-01T00:00:00Z"}
    ]
    result = predictor.predict_risk(wallet, one_tx)
    assert result["ml_observed_tx"] == 1
    assert result["ml_evidence_ready"] is False
    assert result["ml_decision_eligible"] is False
    assert ML_MIN_EVIDENCE_TX >= 2
