"""Unit tests for `ai/deep_scan_service.py` (DeepScanService)."""
import os
import sys
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from ai.deep_scan_service import DeepScanService


def _wallet():
    return "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"


def _peer():
    return "0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890"


def _other():
    return "0x1111222233334444555566667777888899990000111122223333444455556666"


def _tx(tx_hash, from_addr, to_addr, value, timestamp, category="external"):
    return {"tx_hash": f"0x{tx_hash:064x}", "from_address": from_addr, "to_address": to_addr,
            "value": value, "category": category, "timestamp": timestamp.isoformat()}


scanner = DeepScanService()


class TestDetectCycles:

    def test_cycle_detected_simple(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn, peer = _wallet(), _peer()
        txs = [
            _tx(1, txn, peer, 1.0, base + timedelta(hours=1)),
            _tx(2, peer, txn, 1.0, base + timedelta(hours=1, minutes=30)),
        ]
        cycles = scanner.detect_cycles(txs, txn)
        assert len(cycles) == 1
        assert cycles[0]["type"] == "CYCLE"
        assert cycles[0]["counterparty"] == peer
        assert cycles[0]["time_diff_seconds"] == 1800.0

    def test_no_cycles_when_unidir(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [
            _tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1)),
            _tx(2, _wallet(), _peer(), 2.0, base + timedelta(hours=2)),
        ]
        assert scanner.detect_cycles(txs, _wallet()) == []

    def test_cycle_outside_time_window_ignored(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [
            _tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1)),
            _tx(2, _peer(), _wallet(), 1.0, base + timedelta(hours=200)),
        ]
        assert scanner.detect_cycles(txs, _wallet()) == []

    def test_self_transfer_is_cycle(self):
        txn = _wallet()
        txs = [_tx(1, txn, txn, 1.0, datetime(2025, 1, 1, tzinfo=timezone.utc))]
        cycles = scanner.detect_cycles(txs, txn)
        assert len(cycles) == 1
        assert cycles[0]["type"] == "CYCLE"

    def test_no_cycle_neighbor_chain(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [
            _tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1)),
            _tx(2, _peer(), _other(), 2.0, base + timedelta(hours=2)),
        ]
        assert scanner.detect_cycles(txs, _wallet()) == []

    def test_multiple_cycles_found(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        a, b = _peer(), "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef01"
        txs = [
            _tx(1, txn, a, 1.0, base + timedelta(hours=1)),
            _tx(2, a, txn, 1.0, base + timedelta(hours=1, minutes=30)),
            _tx(3, txn, b, 2.0, base + timedelta(hours=3)),
            _tx(4, b, txn, 2.0, base + timedelta(hours=3, minutes=30)),
        ]
        cycles = scanner.detect_cycles(txs, txn)
        assert len(cycles) == 2
        for cycle in cycles:
            assert "tx_hash" in cycle


class TestTraceBackFunds:

    def test_traces_fund_sources(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        a, b = _peer(), "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef01"
        txs = [
            _tx(1, a, txn, 5.0, base + timedelta(hours=1)),
            _tx(2, b, txn, 15.0, base + timedelta(hours=2)),
            _tx(3, a, txn, 10.0, base + timedelta(hours=3)),
        ]
        result = scanner.trace_back_funds(txs, txn)
        assert result["address"] == txn
        assert result["total_traced_value"] == 30.0
        assert len(result["primary_sources"]) == 2
        assert result["primary_sources"][0][1] == 15.0
        assert result["primary_sources"][0][0] == a

    def test_empty_transactions_yields_empty(self):
        txn = _wallet()
        result = scanner.trace_back_funds([], txn)
        assert result["total_traced_value"] == 0.0
        assert result["primary_sources"] == []

    def test_skip_unknown_value_types(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        txs = [_tx(1, _peer(), txn, None, base + timedelta(hours=1))]
        result = scanner.trace_back_funds(txs, txn)
        assert result["total_traced_value"] == 0.0


class TestPerformDeepScan:

    def test_returns_aggregated_result(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn, peer = _wallet(), _peer()
        txs = [
            _tx(1, txn, peer, 1.0, base + timedelta(hours=1)),
            _tx(2, peer, txn, 1.0, base + timedelta(hours=1, minutes=30)),
        ]
        result = scanner.perform_deep_scan(txs, txn)
        assert result["wallet"] == txn
        assert isinstance(result["scan_timestamp"], str)
        assert result["cycle_detected"] is True
        assert len(result["cycles"]) == 1
        assert isinstance(result["trace_back"], dict)
        assert result["risk_indicators"]["high_frequency_cycles"] is False

    def test_empty_transactions_returns_safe_result(self):
        txn = _wallet()
        result = scanner.perform_deep_scan([], txn)
        assert result["wallet"] == txn
        assert result["cycle_detected"] is False
        assert result["cycles"] == []
        assert result["trace_back"]["total_traced_value"] == 0.0

    def test_deep_scan_triggers_risk_when_cycles(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        a, b = _peer(), "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef01"
        txs = [_tx(1, a, txn, 1.0, base + timedelta(hours=i)) for i in range(8)]
        txs += [_tx(2, txn, a, 1.0, base + timedelta(hours=i) + timedelta(minutes=30)) for i in range(8)]
        result = scanner.perform_deep_scan(txs, txn)
        assert result["cycle_detected"] is True
        assert result["risk_indicators"]["high_frequency_cycles"] is True
