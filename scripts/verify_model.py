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

"""Reproduce and verify the shipped risk-model numbers.

Exit code 0 only when the committed artifact, the committed metrics file and the
reproducible measurements all agree within tolerance. This is the command a
reviewer can run instead of trusting the README.

Usage:
    PYTHONPATH=backend:. backend/.venv_verify/bin/python scripts/verify_model.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
AI_DIR = ROOT / "ai"
MODEL_DIR = AI_DIR / "v_20261009_025204"
DATASET = AI_DIR / "transaction_dataset.csv"

# Columns whose values are generated from the label in ai/make_dataset.py.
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

TOL = 1e-3


def _fail(message: str) -> None:
    print(f"FAIL: {message}", file=sys.stderr)
    raise SystemExit(1)


def _close(left: float, right: float, label: str, tol: float = TOL) -> None:
    if abs(float(left) - float(right)) > tol:
        _fail(f"{label}: measured {left} != expected {right}")


def _auc(columns: list[str], frame: pd.DataFrame, labels: pd.Series) -> float:
    data = frame[columns].fillna(0)
    x_train, x_test, y_train, y_test = train_test_split(
        data, labels, test_size=0.125, random_state=42, stratify=labels
    )
    model = RandomForestClassifier(
        n_estimators=200,
        max_depth=15,
        min_samples_split=10,
        min_samples_leaf=4,
        max_features="sqrt",
        class_weight="balanced_subsample",
        random_state=42,
        n_jobs=-1,
    )
    model.fit(x_train, y_train)
    return float(roc_auc_score(y_test, model.predict_proba(x_test)[:, 1]))


def main() -> int:
    if not DATASET.exists() or not MODEL_DIR.exists():
        _fail("dataset or model directory missing")

    frame = pd.read_csv(DATASET)
    labels = frame["FLAG"].astype(int)
    features = list(joblib.load(MODEL_DIR / "model_features.pkl"))
    model = joblib.load(MODEL_DIR / "risk_model.pkl")
    scaler = joblib.load(MODEL_DIR / "scaler.pkl")
    threshold = float(joblib.load(MODEL_DIR / "decision_threshold.pkl"))
    metrics = json.loads((MODEL_DIR / "model_metrics.json").read_text(encoding="utf-8"))

    if len(frame) != 16042:
        _fail(f"row count changed: {len(frame)}")
    if int(labels.sum()) != 1678:
        _fail(f"positive count changed: {int(labels.sum())}")
    if len(features) != 43:
        _fail(f"feature count changed: {len(features)}")
    if getattr(model, "n_estimators", None) != 200:
        _fail(f"artifact trees changed: {getattr(model, 'n_estimators', None)}")
    if getattr(model, "max_depth", None) != 15:
        _fail(f"artifact depth changed: {getattr(model, 'max_depth', None)}")
    _close(threshold, 0.44, "decision threshold")

    scaled = scaler.transform(frame[features].fillna(0))
    x_train, x_test, y_train, y_test = train_test_split(
        scaled, labels, test_size=0.125, random_state=42, stratify=labels
    )
    probability = model.predict_proba(x_test)[:, 1]
    auc_all = float(roc_auc_score(y_test, probability))
    matrix = confusion_matrix(y_test, (probability >= threshold).astype(int)).tolist()

    leak = [column for column in LEAK_COLUMNS if column in features]
    rest = [column for column in features if column not in leak]
    auc_leak = _auc(leak, frame, labels)
    auc_rest = _auc(rest, frame, labels)

    print(f"rows={len(frame)} pos={int(labels.sum())} features={len(features)}")
    print(f"trees={model.n_estimators} depth={model.max_depth} threshold={threshold:.2f}")
    print(f"auc_all={auc_all:.4f} auc_leak{len(leak)}={auc_leak:.4f} auc_rest{len(rest)}={auc_rest:.4f}")
    print(f"confusion_matrix={matrix}")

    _close(auc_all, 0.8742, "AUC all features", tol=5e-3)
    _close(matrix[0][0], 1728, "confusion tn", tol=2)
    _close(matrix[0][1], 68, "confusion fp", tol=2)
    _close(matrix[1][0], 110, "confusion fn", tol=2)
    _close(matrix[1][1], 100, "confusion tp", tol=2)
    _close(metrics["accuracy"], 0.911266, "metrics accuracy")
    _close(metrics["precision"], 0.595238, "metrics precision")
    _close(metrics["f1_score"], 0.529101, "metrics f1")

    derived_accuracy = (
        metrics["confusion_matrix"]["tp"] + metrics["confusion_matrix"]["tn"]
    ) / (
        metrics["confusion_matrix"]["tp"]
        + metrics["confusion_matrix"]["tn"]
        + metrics["confusion_matrix"]["fp"]
        + metrics["confusion_matrix"]["fn"]
    )
    _close(metrics["accuracy"], derived_accuracy, "accuracy vs confusion matrix")

    if auc_rest >= 0.55:
        _fail(f"non-leak features must stay at coin-flip level, measured {auc_rest:.4f}")
    if auc_leak <= 0.8:
        _fail(f"leak features should carry the signal, measured {auc_leak:.4f}")

    print("VERDICT: artifact reproducible; signal lives in generator-leak columns only")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
