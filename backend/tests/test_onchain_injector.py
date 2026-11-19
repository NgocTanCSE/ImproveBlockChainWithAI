"""Unit tests cho generator logic của on-chain traffic injector (không cần node)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "scripts"))

import onchain_traffic_injector as inj  # noqa: E402


def _accounts(n=12):
    return [f"0x{i:040x}" for i in range(1, n + 1)]


def test_build_plan_length():
    rng = __import__("random").Random(7)
    plan, logs = inj.build_plan(_accounts(), 100, rng, inj.DEFAULT_BLACKLIST)
    assert 1 <= len(plan) <= 100
    assert len(logs) >= 1


def test_structuring_stays_under_threshold():
    rng = __import__("random").Random(1)
    txs, log = inj.case_structuring(_accounts(), rng)
    assert log["threat"] is True
    assert log["burst"] >= 4
    for amt in log["amounts_eth"]:
        assert 0.85 <= amt < inj.REPORT_THRESHOLD_ETH


def test_tumbling_hop_count():
    rng = __import__("random").Random(2)
    txs, log = inj.case_tumbling(_accounts(), rng)
    assert 3 <= log["hops"] <= 5
    assert len(txs) == log["hops"]
    # mỗi hop tiếp nối đúng (receiver = sender tiếp theo)
    for i in range(len(txs) - 1):
        assert txs[i][1].lower() == txs[i + 1][0].lower()


def test_round_number_is_round():
    rng = __import__("random").Random(3)
    txs, log = inj.case_round_number(_accounts(), rng)
    assert log["amount_eth"] in (10.0, 25.0, 50.0, 100.0)


def test_plan_contains_threat_and_normal():
    rng = __import__("random").Random(11)
    plan, logs = inj.build_plan(_accounts(), 300, rng, inj.DEFAULT_BLACKLIST)
    assert any(l.get("threat") for l in logs)
    assert any(not l.get("threat") for l in logs)


def test_plan_is_deterministic_with_seed():
    a = inj.build_plan(_accounts(), 50, __import__("random").Random(42), inj.DEFAULT_BLACKLIST)
    b = inj.build_plan(_accounts(), 50, __import__("random").Random(42), inj.DEFAULT_BLACKLIST)
    assert a[0] == b[0] and a[1] == b[1]