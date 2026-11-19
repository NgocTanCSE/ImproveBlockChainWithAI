"""Unit tests for wallet intelligence: typing, scoring helpers and graph analysis.

These tests deliberately avoid the live database: they exercise the pure
functions that the API and the UI depend on. Integration endpoints were
verified manually against the running container (see the rollout checklist).
"""

from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi import HTTPException

from ai.ai_engine import _num
from ai.feature_extractor import _normalize_value, extract_transaction_features
from app import wallet_intelligence as wi


# ---------------------------------------------------------------------------
# Typing / serialization
# ---------------------------------------------------------------------------


def test_num_coerces_decimal_and_numpy():
    assert _num(Decimal("12.5")) == 12.5
    assert _num(np.float64(82.34)) == pytest.approx(82.34)
    assert _num(None) == 0.0
    assert _num("7.25") == 7.25
    assert _num(object()) == 0.0


def test_normalize_value_handles_decimal_and_hex():
    assert _normalize_value(Decimal("9.5")) == 9.5
    assert _normalize_value(np.int64(4)) == 4.0
    assert _normalize_value("0x10") == 16.0
    assert _normalize_value("not-a-number") == 0.0


def test_feature_extractor_accepts_decimal_values():
    transactions = [
        {
            "tx_hash": f"0x{i}",
            "from_address": "0xabc",
            "to_address": "0xdef",
            "value": Decimal("9.5"),
            "timestamp": datetime(2026, 11, 18, 10 + i, tzinfo=timezone.utc),
        }
        for i in range(6)
    ]
    features = extract_transaction_features("0xabc", transactions)
    assert not features.empty
    row = features.iloc[0]
    for column in features.columns:
        assert np.isfinite(float(row[column])), column


def test_jsonable_recursively_casts_decimal_numpy_and_datetime():
    payload = {
        "decimal": Decimal("1.25"),
        "numpy": np.float64(3.5),
        "when": datetime(2026, 11, 19, 8, 0, tzinfo=timezone.utc),
        "nested": [Decimal("2.5"), {"value": np.int64(7)}],
    }
    result = wi._jsonable(payload)
    assert result["decimal"] == 1.25
    assert result["numpy"] == 3.5
    assert result["when"].startswith("2026-11-19T08:00")
    assert result["nested"][0] == 2.5
    assert result["nested"][1]["value"] == 7


def test_eth_conversion_and_address_validation():
    assert wi._eth(10**18) == 1.0
    assert wi._eth(Decimal("1500000000000000000")) == 1.5
    assert wi._validate_address("0x" + "A" * 40) == "0x" + "a" * 40
    with pytest.raises(HTTPException) as excinfo:
        wi._validate_address("0x1234")
    assert excinfo.value.status_code == 400


def test_burn_address_is_flagged_as_sink_and_excluded_from_scoring():
    burn = "0x000000000000000000000000000000000000dead"
    assert burn in wi.BURN_ADDRESSES
    node = wi._stub_node(burn, 1)
    assert node["is_sink"] is True
    assert node["invalid_address"] is False


# ---------------------------------------------------------------------------
# Scoring policy
# ---------------------------------------------------------------------------


def test_risk_bands_match_the_detection_engine():
    assert wi._risk_level(95) == "CRITICAL"
    assert wi._risk_level(90) == "CRITICAL"
    assert wi._risk_level(89.9) == "HIGH"
    assert wi._risk_level(70) == "HIGH"
    assert wi._risk_level(69.9) == "MEDIUM"
    assert wi._risk_level(50) == "MEDIUM"
    assert wi._risk_level(49.9) == "LOW"


def test_recommended_action_policy_and_blacklist_override():
    assert wi._recommended_action("LOW", False) == "MONITOR"
    assert wi._recommended_action("MEDIUM", False) == "ESCALATE"
    assert wi._recommended_action("HIGH", False) == "BLOCK_WALLET"
    assert wi._recommended_action("CRITICAL", False) == "BLOCK_WALLET"
    assert wi._recommended_action("LOW", True) == "BLOCK_WALLET"


def test_confidence_uses_ml_confidence_when_available():
    result = {
        "breakdown": {
            "ml_prediction": {"ml_available": True, "ml_confidence": 0.35},
            "money_laundering": {"detected": True},
        }
    }
    assert wi._confidence(result, 9) == 0.35


def test_confidence_falls_back_to_heuristic_and_is_bounded():
    result = {
        "breakdown": {
            "ml_prediction": {"ml_available": False},
            "money_laundering": {"detected": True},
            "scam": {"detected": True},
            "wash_trading": {"detected": True},
        }
    }
    confidence = wi._confidence(result, 500)
    assert 0.0 <= confidence <= 0.9
    assert confidence == pytest.approx(0.9)


def test_english_insight_does_not_multiply_ml_score_twice():
    breakdown = {
        "money_laundering": {
            "detected": True,
            "confidence": 0.85,
            "reasons": ["Structuring detected"],
        },
        "ml_prediction": {"ml_available": True, "ml_score": 30.69},
    }
    text = wi._english_insight(81.5, "HIGH", breakdown, None, 1)
    assert "ML fraud probability 30.7%" in text
    assert "3069" not in text
    assert "money laundering (85% confidence)" in text


def test_english_insight_is_honest_when_nothing_fires():
    text = wi._english_insight(10.0, "LOW", {}, None, 0)
    assert "No detection agent exceeded its threshold" in text


# ---------------------------------------------------------------------------
# Edge aggregation
# ---------------------------------------------------------------------------


def test_edge_accumulator_aggregates_value_count_and_timestamps():
    first = SimpleNamespace(
        value=Decimal("2.5"),
        is_flagged=True,
        timestamp=datetime(2026, 11, 18, 1, tzinfo=timezone.utc),
    )
    second = SimpleNamespace(
        value=Decimal("1.5"),
        is_flagged=False,
        timestamp=datetime(2026, 11, 19, 1, tzinfo=timezone.utc),
    )
    edge = wi._edge_accumulator("a", "b", first)
    edge = wi._edge_accumulator("a", "b", second, edge)
    assert edge["tx_count"] == 2
    assert edge["total_value_wei"] == 4.0
    assert edge["flagged_count"] == 1
    assert edge["first_seen"] == first.timestamp
    assert edge["last_seen"] == second.timestamp


# ---------------------------------------------------------------------------
# Graph analysis
# ---------------------------------------------------------------------------


def _node(risk=0.0, in_eth=0.0, out_eth=0.0, blacklisted=False):
    return {
        "risk_score": risk,
        "in_value_eth": in_eth,
        "out_value_eth": out_eth,
        "is_blacklisted": blacklisted,
    }


def _edge(source, target, value_wei=10**18):
    return {
        "source": source,
        "target": target,
        "tx_count": 1,
        "total_value_wei": value_wei,
        "flagged_count": 0,
        "first_seen": None,
        "last_seen": None,
    }


def test_clusters_use_union_find_and_sort_by_size():
    nodes = {
        "a": _node(risk=70),
        "b": _node(),
        "c": _node(blacklisted=True),
        "d": _node(),
    }
    edges = {("a", "b"): _edge("a", "b"), ("b", "c"): _edge("b", "c")}
    clusters = wi._find_clusters(nodes, edges)
    assert clusters[0]["size"] == 3
    assert clusters[0]["max_risk"] == 70
    assert clusters[0]["blacklisted_count"] == 1
    assert clusters[1]["size"] == 1


def test_cycles_detects_two_and_three_hop_loops():
    nodes = {key: _node() for key in ("a", "b", "c")}
    edges = {
        ("a", "b"): _edge("a", "b"),
        ("b", "a"): _edge("b", "a"),
        ("b", "c"): _edge("b", "c"),
        ("c", "a"): _edge("c", "a"),
    }
    cycles = wi._find_cycles(nodes, edges)
    hop_counts = {cycle["hop_count"] for cycle in cycles}
    assert 2 in hop_counts
    assert 3 in hop_counts
    for cycle in cycles:
        assert cycle["path"]
        assert cycle["total_value_eth"] >= 0


def test_hubs_require_three_distinct_neighbours():
    nodes = {"h": _node(), "a": _node(), "b": _node(), "c": _node(), "d": _node()}
    edges = {
        ("a", "h"): _edge("a", "h"),
        ("b", "h"): _edge("b", "h"),
        ("c", "h"): _edge("c", "h"),
        ("h", "d"): _edge("h", "d"),
    }
    hubs = wi._find_hubs(nodes, edges)
    assert hubs[0]["address"] == "h"
    assert hubs[0]["inbound_from"] == 3
    assert hubs[0]["outbound_to"] == 1


def test_bridges_report_how_many_nodes_are_lost():
    nodes = {key: _node() for key in ("root", "a", "b", "c", "d")}
    edges = {
        ("root", "a"): _edge("root", "a"),
        ("root", "b"): _edge("root", "b"),
        ("a", "c"): _edge("a", "c"),
        ("a", "d"): _edge("a", "d"),
    }
    bridges = wi._find_bridges(nodes, edges, "root")
    assert bridges[0]["address"] == "a"
    assert bridges[0]["disconnects"] >= 2


def test_pass_through_requires_balanced_flow_and_volume():
    nodes = {
        "p": _node(in_eth=10.0, out_eth=9.8),
        "q": _node(in_eth=10.0, out_eth=2.0),
        "r": _node(in_eth=0.4, out_eth=0.4),
    }
    rows = wi._find_pass_through(nodes)
    addresses = [row["address"] for row in rows]
    assert addresses == ["p"]
    assert rows[0]["ratio"] == pytest.approx(0.98)


def test_analyse_network_returns_all_sections():
    nodes = {"a": _node(risk=80), "b": _node(), "c": _node()}
    edges = {("a", "b"): _edge("a", "b"), ("b", "c"): _edge("b", "c")}
    analysis = wi._analyse_network(nodes, edges, "a")
    assert set(analysis) == {"clusters", "cycles", "hubs", "bridges", "pass_through"}
    assert analysis["clusters"][0]["size"] == 3