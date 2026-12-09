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

"""Feature vectors are deterministic and match the model's expected schema."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from ai.feature_extractor import extract_transaction_features


def _tx(from_address: str, to_address: str, value: int, hours_ago: float):
    return {
        "from_address": from_address,
        "to_address": to_address,
        "value": value,
        "timestamp": datetime.now(timezone.utc) - timedelta(hours=hours_ago),
    }


def test_feature_vector_is_stable_and_complete():
    wallet = "0x" + "a" * 40
    other = "0x" + "b" * 40
    transactions = [
        _tx(other, wallet, 2 * 10**18, 5),
        _tx(wallet, other, 1 * 10**18, 4),
        _tx(other, wallet, 3 * 10**18, 2),
    ]

    first = extract_transaction_features(wallet, transactions)
    second = extract_transaction_features(wallet, transactions)

    # The extractor owns 39 behavioural features; the committed RandomForest
    # expects 43 and `_align_features` zero-fills the four synthetic dataset
    # columns that have no live equivalent. The model is shadow-only.
    assert len(first.columns) == 39
    assert first.equals(second)
    assert float(first.iloc[0]["Sent tnx"]) == 1.0
    assert float(first.iloc[0]["Received Tnx"]) == 2.0
    assert float(first.iloc[0]["total ether received"]) == 5.0
    assert float(first.iloc[0]["total Ether sent"]) == 1.0
    assert float(first.iloc[0]["total ether balance"]) == 4.0
