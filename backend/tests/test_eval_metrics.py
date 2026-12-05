"""Pure evaluation metrics: perfect predictions must be perfect, empty sets handled."""

from __future__ import annotations


def test_wallet_and_cluster_metrics(app_module):
    from scripts.eval_engine import (
        adjusted_rand_index,
        binary_metrics,
        pairwise_metrics,
        roc_auc,
        set_metrics,
    )

    wallet = binary_metrics([1, 1, 0, 0], [1, 1, 0, 0])
    assert wallet["f1"] == 1.0
    assert roc_auc([1, 1, 0, 0], [90.0, 80.0, 20.0, 10.0]) == 1.0
    assert roc_auc([1, 1], [90.0, 80.0]) is None

    no_positive = binary_metrics([0, 0], [0, 0])
    assert no_positive["f1"] == 1.0

    groups = [["a", "b"], ["c", "d"]]
    cluster = pairwise_metrics(groups, groups)
    assert cluster["f1"] == 1.0
    assert adjusted_rand_index(groups, groups) == 1.0

    empty = set_metrics(set(), set())
    assert empty["f1"] == 1.0
    assert set_metrics({"a"}, set())["f1"] == 0.0
