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

"""Dataset provenance, leakage contract and model reproducibility tests."""
import json
import os
import subprocess
import sys

import numpy as np
import pandas as pd
import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AI_DIR = os.path.join(PROJECT_ROOT, "ai")
DATASET_PATH = os.path.join(AI_DIR, "transaction_dataset.csv")
PROVENANCE_PATH = os.path.join(AI_DIR, "DATASET_PROVENANCE.json")
BASELINE_PATH = os.path.join(AI_DIR, "reports", "baseline.json")

LEAK_COLUMNS = [
    "Sent tnx",
    "Received Tnx",
    "Number of Created Contracts",
    "Unique Received From Addresses",
    "total Ether sent",
    "total ether received",
    "total ether balance",
    " Total ERC20 tnxs",
    " ERC20 total ether sent",
    "avg token balance",
    "total Ether contract",
    "total transactions (including tnx to create contract",
    "total transfer count",
]

# Column -> generating expression documented in make_dataset.py; any column that
# is a direct function of FLAG (not derived from another feature) belongs here.
SIGNAL_DERIVED_COLUMNS = {
    "Sent tnx",
    "Received Tnx",
    "Number of Created Contracts",
    "Unique Received From Addresses",
    "total Ether sent",
    "total ether received",
    "total ether balance",
    " Total ERC20 tnxs",
    " ERC20 total ether sent",
    "avg token balance",
    "total Ether contract",
}


def test_provenance_declares_synthetic_data():
    with open(PROVENANCE_PATH, encoding="utf-8") as handle:
        provenance = json.load(handle)
    assert provenance["synthetic"] is True
    assert provenance["mainnet"] is False
    assert provenance["generator"] == "synthetic_logistic_v2"
    assert provenance["seed"] == 42
    assert provenance["n_rows"] == 16042
    assert provenance["n_pos"] == 1678
    assert provenance["prevalence"] == pytest.approx(1678 / 16042, abs=1e-5)
    assert len(provenance["generator_sha256"]) == 64
    assert provenance["created_at"].endswith("+00:00")


def test_provenance_lists_exactly_the_13_leak_columns():
    with open(PROVENANCE_PATH, encoding="utf-8") as handle:
        provenance = json.load(handle)
    assert provenance["leakage_columns"] == LEAK_COLUMNS
    assert len(provenance["leakage_columns"]) == 13


def test_dataset_is_sequentially_addressed_and_matched_by_provenance():
    frame = pd.read_csv(DATASET_PATH)
    with open(PROVENANCE_PATH, encoding="utf-8") as handle:
        provenance = json.load(handle)

    is_sequential = frame["Address"].iloc[0] == "0x" + "0" * 40
    if is_sequential:
        assert provenance["synthetic"] is True
        assert provenance["mainnet"] is False
    assert len(frame) == provenance["n_rows"]
    assert int(frame["FLAG"].sum()) == provenance["n_pos"]


def test_dataset_columns_have_no_unlisted_role_or_label_leaks():
    frame = pd.read_csv(DATASET_PATH)
    forbidden = {"role", "label", "target", "is_fraud", "class"}
    present = {column.lower() for column in frame.columns}
    assert not (forbidden & present)

    numeric_columns = [c for c in frame.columns if c not in ("Address", "FLAG")]
    correlated_leaks = []
    labels = frame["FLAG"].to_numpy()
    for column in numeric_columns:
        values = pd.to_numeric(frame[column], errors="coerce").fillna(0.0).to_numpy()
        if np.std(values) == 0:
            continue
        correlation = abs(float(np.corrcoef(values, labels)[0, 1]))
        if correlation > 0.5:
            correlated_leaks.append(column)

    assert set(correlated_leaks) <= set(LEAK_COLUMNS)
    assert set(SIGNAL_DERIVED_COLUMNS) <= set(LEAK_COLUMNS)


def test_baseline_report_matches_the_legacy_artifact():
    """`baseline.json` documents the leaky synthetic artifact, not the served one.

    It stays as the honest record of the dataset that could not be gated. The
    served behaviour model has its own metrics file.
    """
    with open(BASELINE_PATH, encoding="utf-8") as handle:
        baseline = json.load(handle)
    with open(
        os.path.join(AI_DIR, "v_20261009_025204", "model_metrics.json"),
        encoding="utf-8",
    ) as handle:
        legacy = json.load(handle)

    for key in ("auc_all", "auc_leak13", "auc_rest30", "threshold",
                "n_train", "n_test", "confusion_matrix"):
        assert baseline[key] == legacy[key]
    assert baseline["auc_rest30"] < 0.55
    assert baseline["auc_leak13"] > 0.8
    assert "verify_model.py" in baseline["reproduce"]


def test_served_metrics_have_an_operating_point():
    with open(os.path.join(AI_DIR, "model_metrics.json"), encoding="utf-8") as handle:
        metrics = json.load(handle)
    assert metrics["intended_use"].startswith("synthetic behaviour")
    assert metrics["operating_point"]["budget_met"] is True
    assert metrics["benchmark_validation"]["auc_wallet"] >= 0.85


def test_make_dataset_requires_opt_in(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "ALLOW_SYNTHETIC_DATASET"}
    result = subprocess.run(
        [sys.executable, os.path.join(AI_DIR, "make_dataset.py"),
         "--output", str(tmp_path / "out.csv"),
         "--provenance", str(tmp_path / "prov.json")],
        capture_output=True, text=True, env=env, timeout=120,
    )
    assert result.returncode == 2
    assert "SYNTHETIC" in result.stderr
    assert not (tmp_path / "out.csv").exists()


def test_make_dataset_is_reproducible(monkeypatch, tmp_path):
    from ai import make_dataset

    output = tmp_path / "regen.csv"
    provenance = tmp_path / "prov.json"
    monkeypatch.setenv("ALLOW_SYNTHETIC_DATASET", "1")
    make_dataset.generate_dataset(str(output), str(provenance))

    assert output.read_bytes() == open(DATASET_PATH, "rb").read()
    manifest = json.loads(provenance.read_text())
    assert manifest["synthetic"] is True
    assert manifest["n_rows"] == 16042


def test_train_model_reproduces_leaky_reference():
    from ai import train_model

    dataset = train_model.load_dataset(DATASET_PATH)
    features, labels = train_model.preprocess_features(dataset)
    _, _, metrics = train_model.train_model(
        features, labels, test_size=0.125, random_state=42, include_diagnostics=False,
        decision_threshold=0.44,
    )

    matrix = metrics["confusion_matrix"]
    expected = {"tp": 100, "fp": 68, "fn": 110, "tn": 1728}
    for key, value in expected.items():
        assert abs(matrix[key] - value) <= 2, (key, matrix[key], value)
    assert metrics["auc_all"] == pytest.approx(0.8742, abs=0.01)
    assert metrics["n_train"] == 14036
    assert metrics["n_test"] == 2006
