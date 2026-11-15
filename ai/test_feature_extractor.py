"""Unit tests for `ai/feature_extractor.py` (feature extraction for the risk model)."""
import os
import sys
from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from ai.feature_extractor import extract_transaction_features, _initialize_feature_dict


def _wallet():
    return "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"


def _peer():
    return "0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890"


def _other():
    return "0x1111222233334444555566667777888899990000111122223333444455556666"


def _tx(tx_hash, from_addr, to_addr, value, timestamp, category="external"):
    return {"tx_hash": f"0x{tx_hash:064x}", "from_address": from_addr, "to_address": to_addr,
            "value": value, "category": category, "timestamp": timestamp.isoformat()}


def _transactions():
    """A complete history: 20 external sent + 20 external received + 5 ERC20."""
    base = datetime(2025, 1, 1, tzinfo=timezone.utc)
    txn, peer = _wallet(), _peer()
    txs = []
    for i in range(20):
        txs.append(_tx(i, txn, peer, 1.5, base + timedelta(hours=i)))
    for i in range(20):
        txs.append(_tx(20 + i, peer, txn, 2.0, base + timedelta(hours=i + 1)))
    for i in range(5):
        txs.append(_tx(40 + i, txn, peer, 10.0, base + timedelta(hours=i), "erc20"))
    return txs


class TestFeatureDict:

    def test_initialize_feature_dict_zeroed(self):
        features = _initialize_feature_dict()
        assert isinstance(features, dict)
        assert len(features) == 39
        for key, value in features.items():
            assert isinstance(value, (int, float)), key

    def test_deep_copies_the_default_dict(self):
        first = _initialize_feature_dict()
        first["Sent tnx"] = 999
        second = _initialize_feature_dict()
        assert second["Sent tnx"] == 0

    def test_column_names_keep_trailing_spaces(self):
        features = _initialize_feature_dict()
        assert "max value received " in features
        assert " Total ERC20 tnxs" in features
        assert " ERC20 avg time between contract tnx" in features

    def test_keys_are_unique_and_numeric(self):
        features = _initialize_feature_dict()
        assert len(set(features)) == len(features)
        assert all(isinstance(v, (int, float)) for v in features.values())

    def test_reproducible_across_calls(self):
        first = _initialize_feature_dict()
        second = _initialize_feature_dict()
        assert first == second


class TestExtractTransactionFeatures:

    def test_empty_transactions_returns_single_row_of_zeros(self):
        result = extract_transaction_features(_wallet(), [])
        assert isinstance(result, pd.DataFrame)
        assert result.shape == (1, 39)
        assert not result.isna().any().any()
        expected = _initialize_feature_dict()
        for key, zero in expected.items():
            assert result.iloc[0][key] == zero

    def test_extract_thirty_nine_columns_only(self):
        result = extract_transaction_features(_wallet(), _transactions())
        assert result.shape == (1, 39)
        assert set(result.columns) == set(_initialize_feature_dict())

    def test_extract_count_features(self):
        result = extract_transaction_features(_wallet(), _transactions())
        row = result.iloc[0]
        assert row["Sent tnx"] == 20
        assert row["Received Tnx"] == 20
        assert row["total transactions (including tnx to create contract"] == 40
        assert row["Number of Created Contracts"] == 0
        assert row["Unique Sent To Addresses"] == 1
        assert row["Unique Received From Addresses"] == 1

    def test_extract_time_features(self):
        result = extract_transaction_features(_wallet(), _transactions())
        row = result.iloc[0]
        assert row["Time Diff between first and last (Mins)"] > 0
        assert row["Avg min between sent tnx"] > 0
        assert row["Avg min between received tnx"] > 0

    def test_extract_value_features(self):
        result = extract_transaction_features(_wallet(), _transactions())
        row = result.iloc[0]
        assert row["avg val sent"] == pytest.approx(1.5)
        assert row["min val sent"] == pytest.approx(1.5)
        assert row["max val sent"] == pytest.approx(1.5)
        assert row["total Ether sent"] == pytest.approx(30.0)
        assert row["avg val received"] == pytest.approx(2.0)
        assert row["total ether received"] == pytest.approx(40.0)
        assert row["min value received"] == pytest.approx(2.0)
        assert row["max value received "] == pytest.approx(2.0)

    def test_extract_erc20_features(self):
        result = extract_transaction_features(_wallet(), _transactions())
        row = result.iloc[0]
        assert row[" Total ERC20 tnxs"] == 5.0
        assert row[" ERC20 total ether sent"] == pytest.approx(50.0)
        assert row[" ERC20 min val sent"] == pytest.approx(10.0)
        assert row[" ERC20 avg val sent"] == pytest.approx(10.0)
        assert row[" ERC20 uniq sent addr"] == pytest.approx(1.0)
        assert row[" ERC20 avg time between sent tnx"] > 0

    def test_no_categories_mixed(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [
            _tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1)),
            _tx(2, _peer(), _wallet(), 1.0, base + timedelta(hours=2), None),
        ]
        result = extract_transaction_features(_wallet(), txs)
        assert result.shape == (1, 39)
        assert result["Sent tnx"].iloc[0] + result["Received Tnx"].iloc[0] == 2

    def test_balance_is_received_minus_sent(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [
            _tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1)),
            _tx(2, _peer(), _wallet(), 1.0, base + timedelta(hours=2)),
        ]
        result = extract_transaction_features(_wallet(), txs)
        assert result["total ether balance"].iloc[0] == pytest.approx(0.0)

    def test_missing_columns_filled_with_zero(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [_tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1))]
        result = extract_transaction_features(_wallet(), txs)
        assert result.shape == (1, 39)
        assert (result.iloc[0] == 0).sum() >= 20

    def test_all_numeric_and_no_nans(self):
        result = extract_transaction_features(_wallet(), _transactions())
        assert not result.isna().any().any()
        for column in result.columns:
            assert pd.api.types.is_numeric_dtype(result[column]), column

    def test_multiple_senders_and_receivers(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        txs = [
            _tx(1, txn, _peer(), 1.0, base),
            _tx(2, txn, _other(), 2.0, base + timedelta(hours=1)),
            _tx(3, _peer(), txn, 1.0, base + timedelta(hours=2)),
            _tx(4, _other(), txn, 2.0, base + timedelta(hours=3)),
        ]
        result = extract_transaction_features(txn, txs)
        assert result["Unique Sent To Addresses"].iloc[0] == 2
        assert result["Unique Received From Addresses"].iloc[0] == 2
        assert result["total Ether sent"].iloc[0] == pytest.approx(3.0)
        assert result["total ether received"].iloc[0] == pytest.approx(3.0)

    def test_value_converts_from_wei(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        txs = [_tx(1, txn, _peer(), 2 * 10 ** 18, base + timedelta(hours=1))]
        result = extract_transaction_features(txn, txs)
        assert result["total Ether sent"].iloc[0] == pytest.approx(2.0)

    def test_max_value_received(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txn = _wallet()
        txs = [
            _tx(1, _peer(), txn, 5.0, base + timedelta(hours=1)),
            _tx(2, _peer(), txn, 7.0, base + timedelta(hours=2)),
            _tx(3, _peer(), txn, 3.0, base + timedelta(hours=3)),
        ]
        result = extract_transaction_features(txn, txs)
        row = result.iloc[0]
        assert row["max value received "] == pytest.approx(7.0)
        assert row["min value received"] == pytest.approx(3.0)
        assert row["avg val received"] == pytest.approx(5.0)

    def test_reproducible_across_calls(self):
        txs = _transactions()
        first = extract_transaction_features(_wallet(), txs)
        second = extract_transaction_features(_wallet(), txs)
        assert first.equals(second)


class TestFeatureAlignment:

    def test_align_features_missing_columns(self):
        base = datetime(2025, 1, 1, tzinfo=timezone.utc)
        txs = [_tx(1, _wallet(), _peer(), 1.0, base + timedelta(hours=1))]
        result = extract_transaction_features(_wallet(), txs)
        assert result.shape == (1, 39)
        assert not result.isna().any().any()
