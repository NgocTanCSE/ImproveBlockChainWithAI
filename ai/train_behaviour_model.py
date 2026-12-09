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

"""Train the served risk model on behaviour-labelled data.

The shipped artifact was trained on a dataset where the label and 13 feature
columns share one latent signal, so its non-leak AUC is 0.479 and it is not
allowed to drive decisions. This script trains the same featurizer on the
behaviour archetypes instead, where the label is the archetype's threat flag.

Operating point, not argmax F1
-------------------------------
A live AML gate is judged on false positives: every flagged clean wallet costs
an analyst's time and erodes trust. The threshold is selected as the *largest
recall subject to a false-positive budget*, not the F1 maximum (which for a
47%-threat benchmark sits near 0.5 and flags half of all clean wallets).

The metrics file records the operating point, the budget it was chosen under,
and the honest limitations, so the runtime gate can check them instead of
trusting a hardcoded flag.

Usage:
    backend/.venv_verify/bin/python ai/train_behaviour_model.py
    backend/.venv_verify/bin/python ai/train_behaviour_model.py --fp-budget 0.02
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
import sklearn

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "backend"))

from ai import behaviour_benchmark as benchmark  # noqa: E402
from ai.train_model import (  # noqa: E402
    N_ESTIMATORS,
    MAX_DEPTH,
    MIN_SAMPLES_SPLIT,
    MIN_SAMPLES_LEAF,
    MAX_FEATURES,
    CLASS_WEIGHT,
)

ARTIFACT_DIR = ROOT / "ai" / "v_behaviour_20261208"
DEFAULT_FP_BUDGET = 0.02


def _operating_point(
    probabilities: np.ndarray,
    labels: np.ndarray,
    fp_budget: float,
) -> Tuple[float, Dict[str, Any]]:
    """Largest-recall threshold whose false-positive rate stays within budget.

    Returns ``(threshold, metrics_at_threshold)``. If no threshold meets the
    budget (possible on tiny samples), the strictest threshold is returned and
    the metrics record that the budget was missed.
    """
    clean = labels == 0
    threat = labels == 1
    candidates: List[Tuple[float, float, float, float]] = []
    for threshold in np.arange(0.50, 0.9995, 0.0025):
        predicted = probabilities >= threshold
        fp_rate = float(predicted[clean].mean()) if clean.any() else 0.0
        recall = float(predicted[threat].mean()) if threat.any() else 0.0
        precision = (
            float(threat[predicted].mean()) if predicted.any() else 0.0
        )
        candidates.append((float(threshold), recall, fp_rate, precision))

    meeting = [item for item in candidates if item[2] <= fp_budget]
    if meeting:
        chosen = max(meeting, key=lambda item: (item[1], -item[2]))
        met = True
    else:
        chosen = min(candidates, key=lambda item: item[2])
        met = False

    threshold, recall, fp_rate, precision = chosen
    return threshold, {
        "fp_budget": fp_budget,
        "budget_met": met,
        "recall": round(recall, 4),
        "false_positive_rate": round(fp_rate, 4),
        "precision": round(precision, 4),
    }


def _auc(scores: np.ndarray, labels: np.ndarray) -> float | None:
    positive = scores[labels == 1]
    negative = scores[labels == 0]
    if len(positive) == 0 or len(negative) == 0:
        return None
    wins = 0.0
    for value in positive:
        wins += float((value > negative).sum()) + 0.5 * float((value == negative).sum())
    return round(wins / (len(positive) * len(negative)), 6)


def train(fp_budget: float, train_seeds: int, eval_seeds: int) -> Dict[str, Any]:
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.preprocessing import StandardScaler

    kinds = list(benchmark.ARCHETYPES)
    train_range = list(range(train_seeds))
    eval_range = list(range(100_000, 100_000 + eval_seeds))

    x_train, y_train, _, _ = benchmark.build_split(kinds, train_range)
    x_eval, y_eval, eval_instances, eval_index = benchmark.build_split(kinds, eval_range)

    # Fit on the DataFrame (not .to_numpy()) so the scaler records the feature
    # names; otherwise serving emits "X has feature names" warnings and a future
    # column reorder would silently scale the wrong column.
    scaler = StandardScaler()
    train_matrix = scaler.fit_transform(x_train)
    eval_matrix = scaler.transform(x_eval)

    params = {
        "n_estimators": N_ESTIMATORS,
        "max_depth": MAX_DEPTH,
        "min_samples_split": MIN_SAMPLES_SPLIT,
        "min_samples_leaf": MIN_SAMPLES_LEAF,
        "max_features": MAX_FEATURES,
        "class_weight": CLASS_WEIGHT,
        "n_jobs": -1,
        "random_state": 42,
    }
    model = RandomForestClassifier(**params)
    model.fit(train_matrix, y_train)
    probabilities = model.predict_proba(eval_matrix)[:, 1]

    threshold, operating = _operating_point(probabilities, y_eval, fp_budget)

    # Rule + graph layer on the same eval instances, for an honest comparison.
    rule_scores = [float(benchmark._case_score(instance)) for instance in eval_instances]
    rule_labels = [1 if instance["threat"] else 0 for instance in eval_instances]

    predictions = probabilities >= threshold
    per_kind: Dict[str, Dict[str, Any]] = {}
    for kind in kinds:
        mask = np.array(
            [instance["kind"] == kind for instance in eval_instances for _ in [0]]
        )
        # instance-level mask over eval rows
        rows = [index for index, owner in enumerate(eval_index.tolist())
                if eval_instances[owner]["kind"] == kind]
        if not rows:
            continue
        per_kind[kind] = {
            "threat": benchmark.ARCHETYPES[kind][0],
            "category": benchmark.ARCHETYPES[kind][1],
            "instances": len(rows),
            "ml_flag_rate": round(float(predictions[rows].mean()), 4),
            "rule_flag_rate": round(
                float(
                    np.mean([
                        rule_scores[eval_index[index]] >= 70.0 for index in rows
                    ])
                ),
                4,
            ),
        }
        del mask

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "behaviour archetypes (ai/behaviour_benchmark.py)",
        "intended_use": "synthetic behaviour benchmark; not production AML evidence",
        "artifact_dir": str(ARTIFACT_DIR.relative_to(ROOT)),
        "threshold": round(threshold, 4),
        "operating_point": operating,
        # Consumed by MLRiskPredictor.validation_status to decide the gate.
        "benchmark_validation": {
            "auc_wallet": _auc(probabilities, y_eval),
            "false_positive_rate": operating["false_positive_rate"],
            "fp_budget": fp_budget,
            "min_auc": 0.85,
        },
        "split": {
            "train_seeds": train_seeds,
            "eval_seeds": eval_seeds,
            "train_rows": int(len(y_train)),
            "eval_rows": int(len(y_eval)),
        },
        "metrics": {
            "auc_wallet": _auc(probabilities, y_eval),
            "auc_case": _auc(
                np.array([
                    max(probabilities[index] for index in rows)
                    for rows in [
                        [i for i, owner in enumerate(eval_index.tolist())
                         if owner == instance_index]
                        for instance_index in range(len(eval_instances))
                    ]
                ]),
                np.array(rule_labels),
            ),
            "rule_graph_auc_case": _auc(np.array(rule_scores), np.array(rule_labels)),
            "recall": operating["recall"],
            "false_positive_rate": operating["false_positive_rate"],
            "precision": operating["precision"],
        },
        "per_kind": per_kind,
        "parameters": params,
        "versions": {
            "sklearn": sklearn.__version__,
            "numpy": np.__version__,
            "pandas": pd.__version__,
        },
        "limitations": [
            "Trained on synthetic archetypes, not mainnet labels.",
            "Archetype shapes and the detector come from the same team; overlap "
            "inflates the score. Treat it as an upper bound.",
            "Real prevalence is much lower than the benchmark's, so live "
            "precision will be lower than measured here.",
            "Refresh with feedback_labels once real analyst labels exist.",
        ],
    }


def write_artifact(model, scaler, feature_names: List[str], metrics: Dict[str, Any]) -> None:
    directory = ARTIFACT_DIR
    directory.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, directory / "risk_model.pkl")
    joblib.dump(scaler, directory / "scaler.pkl")
    joblib.dump(feature_names, directory / "model_features.pkl")
    joblib.dump(float(metrics["threshold"]), directory / "decision_threshold.pkl")
    (directory / "model_metrics.json").write_text(
        json.dumps(metrics, indent=2) + "\n", encoding="utf-8"
    )
    (ROOT / "ai" / "model_metrics.json").write_text(
        json.dumps(metrics, indent=2) + "\n", encoding="utf-8"
    )


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fp-budget", type=float, default=DEFAULT_FP_BUDGET)
    parser.add_argument("--train-seeds", type=int, default=200)
    parser.add_argument("--eval-seeds", type=int, default=80)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    metrics = train(args.fp_budget, args.train_seeds, args.eval_seeds)

    if not args.dry_run:
        # Re-fit to persist the artifact with the recorded threshold.
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.preprocessing import StandardScaler

        kinds = list(benchmark.ARCHETYPES)
        x_train, y_train, _, _ = benchmark.build_split(
            kinds, list(range(args.train_seeds))
        )
        scaler = StandardScaler()
        matrix = scaler.fit_transform(x_train)
        model = RandomForestClassifier(**metrics["parameters"])
        model.fit(matrix, y_train)
        write_artifact(model, scaler, list(x_train.columns), metrics)

    print(json.dumps({
        "threshold": metrics["threshold"],
        "operating_point": metrics["operating_point"],
        "metrics": metrics["metrics"],
        "per_kind": metrics["per_kind"],
    }, indent=2))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
