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

"""Feedback-label extraction and consumption invariants for the retrain loop."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ai import retrain_from_feedback as retrain_mod
from ai.feature_extractor import extract_transaction_features


def _tx(from_address: str, to_address: str, amount_eth: float, hours_ago: int = 1):
    return {
        "from_address": from_address,
        "to_address": to_address,
        "value_wei": int(round(amount_eth * 10**18)),
        "timestamp": f"2026-12-01T0{hours_ago}:00:00+00:00",
    }


def test_feedback_rows_match_the_extractor_schema():
    wallet = "0x" + "a" * 40
    peer = "0x" + "b" * 40
    transactions = [_tx(peer, wallet, 2.0), _tx(wallet, peer, 1.0, 2)]

    frame = retrain_mod.feedback_frame(
        [(wallet, "fraud", transactions), (wallet, "safe", transactions)]
    )

    expected = list(extract_transaction_features(wallet, []).columns)
    assert len(expected) == 39
    assert list(frame.columns) == expected + ["flag"]
    assert frame["flag"].tolist() == [1, 0]
    # value_wei is honoured explicitly: 2 ETH received, not 2e18 ETH.
    assert frame.iloc[0]["total ether received"] == pytest.approx(2.0)
    assert frame.iloc[0]["total Ether sent"] == pytest.approx(1.0)


def test_feedback_frame_without_samples_is_empty_but_typed():
    frame = retrain_mod.feedback_frame([])
    assert frame.empty
    assert list(frame.columns) == retrain_mod.FEATURE_COLUMNS + ["flag"]


class _Label:
    """Minimal FeedbackLabel stand-in for the pure marking helper."""

    def __init__(self) -> None:
        self.used_for_training = False
        self.training_batch_id = None


def test_labels_are_not_marked_used_when_promotion_fails():
    labels = [_Label(), _Label()]

    marked = retrain_mod.apply_training_marks(
        None, labels, batch_id="v_feedback_x", promoted=False
    )

    assert marked == 0
    assert all(item.used_for_training is False for item in labels)
    assert all(item.training_batch_id is None for item in labels)


def test_labels_are_marked_used_only_after_a_promote():
    labels = [_Label(), _Label()]

    marked = retrain_mod.apply_training_marks(
        None, labels, batch_id="v_feedback_ok", promoted=True
    )

    assert marked == 2
    assert all(item.used_for_training is True for item in labels)
    assert all(item.training_batch_id == "v_feedback_ok" for item in labels)


def test_worker_skips_below_the_minimum_label_count(monkeypatch):
    from ai import feedback_retrain_worker as worker

    monkeypatch.setenv("RETRAIN_MIN_LABELS", "5")
    monkeypatch.setattr(worker, "_fresh_label_count", lambda db: 2)

    def _must_not_retrain(*args, **kwargs):  # pragma: no cover - guard
        raise AssertionError("retrain ran below RETRAIN_MIN_LABELS")

    monkeypatch.setattr(retrain_mod, "retrain", _must_not_retrain)
    worker._tick(db=object())  # must return without importing/retraining


def test_worker_default_minimum_is_five(monkeypatch):
    from ai import feedback_retrain_worker as worker

    monkeypatch.delenv("RETRAIN_MIN_LABELS", raising=False)
    assert worker.min_labels() == 5
