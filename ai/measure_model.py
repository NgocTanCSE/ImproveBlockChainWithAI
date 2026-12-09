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

"""Measure the shipped artifact and the retrain candidate, then write the reports.

The committed artifact under ``ai/v_20261009_025204`` is the thing the API actually
loads, so its numbers are measured directly from the ``.pkl`` files. A fresh retrain
is written only when ``--write-candidate`` is passed, to a separate directory, so a
verification run can never silently replace the model it is verifying.

Usage:
    backend/.venv_verify/bin/python ai/measure_model.py
    backend/.venv_verify/bin/python ai/measure_model.py --write-candidate
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(_HERE)
sys.path.insert(0, os.path.join(_ROOT, "backend"))
sys.path.insert(0, _ROOT)

from ai.train_model import (  # noqa: E402
    LEAKAGE_COLUMNS,
    MODEL_PARAMS,
    binary_metrics,
    build_classifier,
    load_dataset,
    preprocess_features,
    render_model_card,
    split_and_scale,
    validation_report,
    _bootstrap_auc_ci,
    _permutation_auc,
    _fit_subset,
)

ARTIFACT_DIR = os.path.join(_HERE, "v_20261009_025204")
CANDIDATE_DIR = os.path.join(_HERE, "v_candidate")


def _git_commit() -> str | None:
    try:
        return subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=_ROOT,
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        ).stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


def measure_artifact(frame: pd.DataFrame, labels: np.ndarray) -> Dict[str, Any]:
    """Measure the committed .pkl on a test split it did not train on.

    The artifact was trained on 87.5% of the rows, so a 12.5% split drawn with
    the same seed is a genuine holdout for it. The split is made before scaling;
    the shipped scaler is applied afterwards.
    """
    features = list(joblib.load(os.path.join(ARTIFACT_DIR, "model_features.pkl")))
    model = joblib.load(os.path.join(ARTIFACT_DIR, "risk_model.pkl"))
    scaler = joblib.load(os.path.join(ARTIFACT_DIR, "scaler.pkl"))
    threshold = float(joblib.load(os.path.join(ARTIFACT_DIR, "decision_threshold.pkl")))

    matrix = frame[features].fillna(0)
    _, x_test, _, y_test = train_test_split(
        matrix, labels, test_size=0.125, random_state=42, stratify=labels
    )
    probabilities = model.predict_proba(scaler.transform(x_test))[:, 1]
    metrics = binary_metrics(y_test, probabilities, threshold)
    metrics.update(
        {
            "auc_all": round(float(roc_auc_score(y_test, probabilities)), 6),
            "threshold": threshold,
            "decision_threshold": threshold,
            "threshold_source": "artifact",
            "n_features": len(features),
            "n_train": int(len(labels) - len(y_test)),
            "n_test": int(len(y_test)),
            "test_split_ratio": 0.125,
            "random_state": 42,
            "n_rows": int(len(labels)),
            "n_pos": int(labels.sum()),
            "prevalence": round(float(labels.mean()), 6),
            "model_params": {
                "n_estimators": int(model.n_estimators),
                "max_depth": int(model.max_depth),
                "min_samples_split": int(model.min_samples_split),
                "min_samples_leaf": int(model.min_samples_leaf),
                "max_features": model.max_features,
                "class_weight": model.class_weight,
            },
            "sklearn_version": sklearn.__version__,
            "numpy_version": np.__version__,
            "pandas_version": pd.__version__,
        }
    )
    return metrics


def add_diagnostics(
    metrics: Dict[str, Any],
    frame: pd.DataFrame,
    labels: np.ndarray,
    seed: int = 42,
    test_size: float = 0.125,
) -> Dict[str, Any]:
    """Add leak/rest AUCs, bootstrap CI, permutation baseline and validation."""
    features, target = preprocess_features(frame)
    x_train, x_test, y_train, y_test, _ = split_and_scale(
        features, target, test_size, seed
    )
    leak_auc, _ = _fit_subset(x_train, x_test, y_train, y_test, seed, LEAKAGE_COLUMNS)
    rest_columns = [c for c in features.columns if c not in LEAKAGE_COLUMNS]
    rest_auc, rest_probabilities = _fit_subset(
        x_train, x_test, y_train, y_test, seed, rest_columns
    )

    metrics["auc_leak13"] = leak_auc
    metrics["auc_rest30"] = rest_auc
    metrics["n_leak_features"] = len(LEAKAGE_COLUMNS)
    metrics["n_rest_features"] = len(rest_columns)
    metrics["permutation_auc"] = _permutation_auc(features, labels, test_size, seed)
    metrics["validation"] = validation_report(
        rest_auc, _bootstrap_auc_ci(y_test, rest_probabilities, seed)
    )
    metrics["generated_by"] = "ai/measure_model.py"
    metrics["generated_at"] = datetime.now(timezone.utc).isoformat()
    metrics["artifact_dir"] = os.path.relpath(ARTIFACT_DIR, _ROOT)
    return metrics


def write_reports(metrics: Dict[str, Any], base_dir: str) -> None:
    """Write the top-level metrics, the versioned metrics, the model card and baseline."""
    with open(os.path.join(base_dir, "model_metrics.json"), "w", encoding="utf-8") as handle:
        json.dump(metrics, handle, indent=2)
        handle.write("\n")

    artifact_metrics = os.path.join(base_dir, "v_20261009_025204", "model_metrics.json")
    with open(artifact_metrics, "w", encoding="utf-8") as handle:
        json.dump(metrics, handle, indent=2)
        handle.write("\n")

    with open(os.path.join(base_dir, "model_card.md"), "w", encoding="utf-8") as handle:
        handle.write(render_model_card(metrics))

    reports_dir = os.path.join(base_dir, "reports")
    os.makedirs(reports_dir, exist_ok=True)
    baseline = {
        "measured_at": metrics["generated_at"],
        "git_commit": _git_commit(),
        "artifact_dir": metrics["artifact_dir"],
        "dataset": "ai/transaction_dataset.csv",
        "dataset_provenance": "ai/DATASET_PROVENANCE.json",
        "n_rows": metrics["n_rows"],
        "n_pos": metrics["n_pos"],
        "prevalence": metrics["prevalence"],
        "test_split_ratio": metrics["test_split_ratio"],
        "n_train": metrics["n_train"],
        "n_test": metrics["n_test"],
        "threshold": metrics["threshold"],
        "auc_all": metrics["auc_all"],
        "auc_leak13": metrics["auc_leak13"],
        "auc_rest30": metrics["auc_rest30"],
        "confusion_matrix": metrics["confusion_matrix"],
        "accuracy": metrics["accuracy"],
        "precision": metrics["precision"],
        "recall": metrics["recall"],
        "f1_score": metrics["f1_score"],
        "model_params": metrics["model_params"],
        "sklearn_version": metrics["sklearn_version"],
        "numpy_version": metrics["numpy_version"],
        "reproduce": "backend/.venv_verify/bin/python scripts/verify_model.py",
        "note": metrics["validation"]["reason"],
    }
    with open(os.path.join(reports_dir, "baseline.json"), "w", encoding="utf-8") as handle:
        json.dump(baseline, handle, indent=2)
        handle.write("\n")


def write_candidate(frame: pd.DataFrame, labels: np.ndarray, seed: int = 42, test_size: float = 0.2) -> Dict[str, Any]:
    """Train a fresh candidate and write it outside the served artifact directory."""
    features, target = preprocess_features(frame)
    x_train, x_test, y_train, y_test, scaler = split_and_scale(
        features, target, test_size, seed
    )
    model = build_classifier(seed)
    model.fit(scaler.transform(x_train), y_train)

    os.makedirs(CANDIDATE_DIR, exist_ok=True)
    joblib.dump(model, os.path.join(CANDIDATE_DIR, "risk_model.pkl"))
    joblib.dump(scaler, os.path.join(CANDIDATE_DIR, "scaler.pkl"))
    joblib.dump(list(features.columns), os.path.join(CANDIDATE_DIR, "model_features.pkl"))
    threshold = 0.5
    joblib.dump(threshold, os.path.join(CANDIDATE_DIR, "decision_threshold.pkl"))
    return {
        "candidate_dir": os.path.relpath(CANDIDATE_DIR, _ROOT),
        "threshold": threshold,
        "model_params": dict(MODEL_PARAMS),
        "n_train": int(len(y_train)),
        "n_test": int(len(y_test)),
        "note": "candidate only; the served artifact remains v_20261009_025204 until validated",
    }


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-candidate", action="store_true")
    parser.add_argument("--test-size", type=float, default=0.125)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args(argv)

    frame = load_dataset(os.path.join(_HERE, "transaction_dataset.csv"))
    labels = frame["FLAG"].astype(int).to_numpy()

    metrics = measure_artifact(frame, labels)
    metrics = add_diagnostics(metrics, frame, labels, seed=args.seed, test_size=args.test_size)
    write_reports(metrics, _HERE)

    print(json.dumps({
        "auc_all": metrics["auc_all"],
        "auc_leak13": metrics["auc_leak13"],
        "auc_rest30": metrics["auc_rest30"],
        "confusion_matrix": metrics["confusion_matrix"],
        "threshold": metrics["threshold"],
        "validation": metrics["validation"],
    }, indent=2))

    if args.write_candidate:
        candidate = write_candidate(frame, labels, seed=args.seed)
        print(json.dumps({"candidate": candidate}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
