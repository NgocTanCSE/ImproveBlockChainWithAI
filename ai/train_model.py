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

"""Train the synthetic-data Random Forest benchmark model.

The dataset is a synthetic fixture (see ``ai/DATASET_PROVENANCE.json``): its
label and 13 feature columns share one latent signal. Metrics reported here are
therefore benchmark numbers, not evidence of AML capability.

Pipeline:
1. split raw rows into train/test (stratified, fixed seed)
2. fit the scaler on train only, then transform both sides
3. cross-validate (StratifiedKFold) on train only
4. select a threshold on out-of-fold train probabilities
5. fit the final model and report metrics at that threshold
6. optionally retrain leak-only / non-leak-only models and a label-permutation
   baseline for honest leakage diagnostics

Usage:
    python ai/train_model.py
    python ai/train_model.py --test-size 0.125 --seed 42
"""
import argparse
import json
import logging
import os
import subprocess
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.preprocessing import StandardScaler

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(_HERE)
sys.path.insert(0, os.path.join(_ROOT, "backend"))
sys.path.insert(0, _ROOT)

from app.core.config import (  # noqa: E402
    DATASET_PATH,
    DECISION_THRESHOLD_FILENAME,
    FEATURES_FILENAME,
    MODEL_DIRECTORY,
    RANDOM_SEED,
    RISK_MODEL_FILENAME,
    SCALER_FILENAME,
    TEST_SPLIT_RATIO,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

N_ESTIMATORS = 200
MAX_DEPTH = 15
MIN_SAMPLES_SPLIT = 10
MIN_SAMPLES_LEAF = 4
MAX_FEATURES = "sqrt"
CLASS_WEIGHT = "balanced_subsample"

# Threshold policy: lowest out-of-fold threshold that reaches this precision.
THRESHOLD_TARGET_PRECISION = 0.60
CV_N_SPLITS = 5
PERMUTATION_RUNS = 3
ML_LIVE_MIN_NON_LEAK_AUC = 0.70

LEAKAGE_COLUMNS = [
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

EXCLUDED_FEATURES = [
    "Unnamed: 0",
    "Index",
    "Address",
    "FLAG",
    "min value sent to contract",
    "max val sent to contract",
    "avg value sent to contract",
    "total ether sent contracts",
    " ERC20 most sent token type",
    "ERC20_most_rec_token_type",
    " ERC20 uniq sent token name",
    " ERC20 uniq rec token name",
]

MODEL_PARAMS: Dict[str, Any] = {
    "n_estimators": N_ESTIMATORS,
    "max_depth": MAX_DEPTH,
    "min_samples_split": MIN_SAMPLES_SPLIT,
    "min_samples_leaf": MIN_SAMPLES_LEAF,
    "max_features": MAX_FEATURES,
    "class_weight": CLASS_WEIGHT,
    "n_jobs": -1,
}


def load_dataset(dataset_path: str) -> pd.DataFrame:
    """Load the dataset CSV."""
    if not os.path.exists(dataset_path):
        raise FileNotFoundError(f"Dataset not found at {dataset_path}")
    logger.info("Loading dataset from %s", dataset_path)
    return pd.read_csv(dataset_path)


def preprocess_features(dataframe: pd.DataFrame) -> Tuple[pd.DataFrame, np.ndarray]:
    """Return the numeric feature matrix and the FLAG target array."""
    if "FLAG" not in dataframe.columns:
        raise ValueError("Dataset missing required 'FLAG' target column")

    target = dataframe["FLAG"].astype(int).to_numpy()
    columns_to_drop = [col for col in EXCLUDED_FEATURES if col in dataframe.columns]
    features = dataframe.drop(columns=columns_to_drop)
    features = features.apply(pd.to_numeric, errors="coerce").fillna(0.0)
    logger.info("Preprocessed %d features from dataset", features.shape[1])
    return features, target


def build_classifier(seed: int) -> RandomForestClassifier:
    """Create the benchmark Random Forest with the pinned artifact parameters."""
    return RandomForestClassifier(random_state=seed, **MODEL_PARAMS)


def split_and_scale(
    features: pd.DataFrame,
    labels: np.ndarray,
    test_size: float,
    seed: int,
) -> Tuple[pd.DataFrame, pd.DataFrame, np.ndarray, np.ndarray, StandardScaler]:
    """Split raw features first, then fit the scaler on train only."""
    x_train, x_test, y_train, y_test = train_test_split(
        features,
        labels,
        test_size=test_size,
        random_state=seed,
        stratify=labels,
    )
    scaler = StandardScaler().fit(x_train)
    return (
        pd.DataFrame(x_train, columns=features.columns),
        pd.DataFrame(x_test, columns=features.columns),
        y_train,
        y_test,
        scaler,
    )


def select_threshold(
    y_true: np.ndarray,
    probabilities: np.ndarray,
    target_precision: float = THRESHOLD_TARGET_PRECISION,
) -> float:
    """Lowest threshold reaching target precision, tie-broken by best F1."""
    best_threshold = 0.5
    best_f1 = -1.0
    for threshold in np.arange(0.10, 0.95, 0.01):
        predictions = (probabilities >= threshold).astype(int)
        precision = precision_score(y_true, predictions, zero_division=0)
        f1 = f1_score(y_true, predictions, zero_division=0)
        if precision >= target_precision and f1 > best_f1:
            best_f1 = f1
            best_threshold = float(threshold)
    return round(best_threshold, 2)


def binary_metrics(
    y_true: np.ndarray,
    probabilities: np.ndarray,
    threshold: float,
) -> Dict[str, Any]:
    """Compute accuracy/precision/recall/F1 and the TP/FP/FN/TN matrix."""
    predictions = (probabilities >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, predictions, labels=[0, 1]).ravel()
    total = int(tn + fp + fn + tp)
    accuracy = float((tp + tn) / total) if total else 0.0
    return {
        "accuracy": round(accuracy, 6),
        "precision": round(float(precision_score(y_true, predictions, zero_division=0)), 6),
        "recall": round(float(recall_score(y_true, predictions, zero_division=0)), 6),
        "f1_score": round(float(f1_score(y_true, predictions, zero_division=0)), 6),
        "confusion_matrix": {
            "tp": int(tp),
            "fp": int(fp),
            "fn": int(fn),
            "tn": int(tn),
        },
    }


def cross_validate(
    x_train_scaled: np.ndarray,
    y_train: np.ndarray,
    seed: int,
) -> Tuple[np.ndarray, Dict[str, Any]]:
    """Run StratifiedKFold on train only and return out-of-fold probabilities."""
    folds = StratifiedKFold(n_splits=CV_N_SPLITS, shuffle=True, random_state=seed)
    out_of_fold = np.zeros(len(y_train), dtype=float)
    for train_idx, valid_idx in folds.split(x_train_scaled, y_train):
        fold_model = build_classifier(seed)
        fold_model.fit(x_train_scaled[train_idx], y_train[train_idx])
        out_of_fold[valid_idx] = fold_model.predict_proba(x_train_scaled[valid_idx])[:, 1]

    threshold = select_threshold(y_train, out_of_fold)
    fold_metrics = binary_metrics(y_train, out_of_fold, threshold)
    cv_report = {
        "n_splits": CV_N_SPLITS,
        "strategy": "StratifiedKFold(shuffle=True)",
        "auc": round(float(roc_auc_score(y_train, out_of_fold)), 6),
        "f1": fold_metrics["f1_score"],
        "threshold": threshold,
    }
    return out_of_fold, cv_report


def _fit_subset(
    x_train: pd.DataFrame,
    x_test: pd.DataFrame,
    y_train: np.ndarray,
    y_test: np.ndarray,
    seed: int,
    columns: List[str],
) -> Tuple[float, np.ndarray]:
    """Train a diagnostic model on selected columns and return AUC and scores."""
    scaler = StandardScaler().fit(x_train[columns])
    model = build_classifier(seed)
    model.fit(scaler.transform(x_train[columns]), y_train)
    probabilities = model.predict_proba(scaler.transform(x_test[columns]))[:, 1]
    return round(float(roc_auc_score(y_test, probabilities)), 6), probabilities


def _bootstrap_auc_ci(
    y_true: np.ndarray,
    probabilities: np.ndarray,
    seed: int,
    samples: int = 200,
) -> List[float]:
    """Percentile bootstrap confidence interval for AUC."""
    rng = np.random.default_rng(seed)
    values = []
    for _ in range(samples):
        indices = rng.integers(0, len(y_true), len(y_true))
        if len(np.unique(y_true[indices])) < 2:
            continue
        values.append(roc_auc_score(y_true[indices], probabilities[indices]))
    return [round(float(np.percentile(values, 2.5)), 6), round(float(np.percentile(values, 97.5)), 6)]


def _permutation_auc(
    features: pd.DataFrame,
    labels: np.ndarray,
    test_size: float,
    seed: int,
) -> Dict[str, Any]:
    """Retrain with shuffled labels (before split) to expose chance-level AUC."""
    rng = np.random.default_rng(seed)
    values = []
    for _ in range(PERMUTATION_RUNS):
        shuffled = labels[rng.permutation(len(labels))]
        x_train, x_test, y_train, y_test, scaler = split_and_scale(
            features, shuffled, test_size, seed
        )
        model = build_classifier(seed)
        model.fit(scaler.transform(x_train), y_train)
        probabilities = model.predict_proba(scaler.transform(x_test))[:, 1]
        values.append(round(float(roc_auc_score(y_test, probabilities)), 6))
    return {
        "n": PERMUTATION_RUNS,
        "mean": round(float(np.mean(values)), 6),
        "values": values,
        "note": "labels shuffled before split; expected near 0.5",
    }


def validation_report(
    auc_rest30: float,
    non_leak_auc_ci: List[float],
) -> Dict[str, Any]:
    """Describe the leakage status and whether the model is production-ready."""
    return {
        "is_leakage_free": False,
        "leak_columns": list(LEAKAGE_COLUMNS),
        "non_leak_auc": auc_rest30,
        "non_leak_auc_ci": non_leak_auc_ci,
        "live_min_non_leak_auc": ML_LIVE_MIN_NON_LEAK_AUC,
        "live_eligible": bool(auc_rest30 >= ML_LIVE_MIN_NON_LEAK_AUC),
        "intended_use": "synthetic benchmark / PoC only",
        "production_ready": False,
        "reason": (
            "Label and 13 feature columns are generated from the same latent "
            "signal; non-leak features are at chance level."
        ),
    }


def train_model(
    features: pd.DataFrame,
    labels: np.ndarray,
    test_size: Optional[float] = None,
    random_state: Optional[int] = None,
    include_diagnostics: bool = False,
    decision_threshold: Optional[float] = None,
) -> Tuple[RandomForestClassifier, StandardScaler, Dict[str, Any]]:
    """Train the model and return it with its scaler and metrics.

    Args:
        features: Raw numeric feature matrix.
        labels: Binary target labels.
        test_size: Test fraction (defaults to config ``TEST_SPLIT_RATIO``).
        random_state: Split/model seed (defaults to config ``RANDOM_SEED``).
        include_diagnostics: Also compute leak/rest AUCs, permutation AUC and
            bootstrap CI. Expensive; intended for artifact generation only.
        decision_threshold: Pin the operating threshold instead of selecting it
            on out-of-fold train probabilities. Used to verify a shipped
            artifact without retuning its threshold.
    """
    test_size = float(TEST_SPLIT_RATIO if test_size is None else test_size)
    seed = int(RANDOM_SEED if random_state is None else random_state)

    x_train, x_test, y_train, y_test, scaler = split_and_scale(
        features, labels, test_size, seed
    )
    x_train_scaled = scaler.transform(x_train)
    x_test_scaled = scaler.transform(x_test)

    _, cv_report = cross_validate(x_train_scaled, y_train, seed)
    threshold = (
        float(decision_threshold)
        if decision_threshold is not None
        else cv_report["threshold"]
    )
    threshold_source = "pinned" if decision_threshold is not None else "cv_out_of_fold"

    model = build_classifier(seed)
    model.fit(x_train_scaled, y_train)
    probabilities = model.predict_proba(x_test_scaled)[:, 1]

    metrics: Dict[str, Any] = {
        "accuracy": 0.0,
        "precision": 0.0,
        "recall": 0.0,
        "f1_score": 0.0,
        "threshold": threshold,
        "decision_threshold": threshold,
        "threshold_source": threshold_source,
        "n_features": int(features.shape[1]),
        "n_train": int(len(y_train)),
        "n_test": int(len(y_test)),
        "test_split_ratio": test_size,
        "random_state": seed,
        "n_rows": int(len(labels)),
        "n_pos": int(labels.sum()),
        "prevalence": round(float(labels.mean()), 6),
        "auc_all": round(float(roc_auc_score(y_test, probabilities)), 6),
        "sklearn_version": sklearn.__version__,
        "numpy_version": np.__version__,
        "pandas_version": pd.__version__,
        "model_params": dict(MODEL_PARAMS),
        "cv": cv_report,
    }
    metrics.update(binary_metrics(y_test, probabilities, threshold))

    if include_diagnostics:
        leak_auc, _ = _fit_subset(
            x_train, x_test, y_train, y_test, seed, LEAKAGE_COLUMNS
        )
        rest_columns = [c for c in features.columns if c not in LEAKAGE_COLUMNS]
        rest_auc, rest_prob = _fit_subset(
            x_train, x_test, y_train, y_test, seed, rest_columns
        )

        metrics["auc_leak13"] = leak_auc
        metrics["auc_rest30"] = rest_auc
        metrics["n_leak_features"] = len(LEAKAGE_COLUMNS)
        metrics["n_rest_features"] = len(rest_columns)
        metrics["permutation_auc"] = _permutation_auc(features, labels, test_size, seed)
        metrics["validation"] = validation_report(
            rest_auc, _bootstrap_auc_ci(y_test, rest_prob, seed)
        )
        metrics["leaky_reference"] = _leaky_reference(features, labels, seed)
        metrics["top_features"] = {
            name: float(value)
            for name, value in sorted(
                zip(features.columns, model.feature_importances_),
                key=lambda item: item[1],
                reverse=True,
            )[:10]
        }

    return model, scaler, metrics


def _leaky_reference(features: pd.DataFrame, labels: np.ndarray, seed: int) -> Dict[str, Any]:
    """Reproduce the historical 12.5% test result for comparison.

    The 12.5% test indices are a subset of the 20% test indices because both
    splits use ``random_state=42``; this block is a reference, not a clean holdout.
    """
    x_train, x_test, y_train, y_test, scaler = split_and_scale(
        features, labels, 0.125, seed
    )
    model = build_classifier(seed)
    model.fit(scaler.transform(x_train), y_train)
    probabilities = model.predict_proba(scaler.transform(x_test))[:, 1]
    reference = binary_metrics(y_test, probabilities, 0.44)
    reference.update(
        {
            "test_split_ratio": 0.125,
            "random_state": seed,
            "threshold": 0.44,
            "auc": round(float(roc_auc_score(y_test, probabilities)), 6),
            "n_train": int(len(y_train)),
            "n_test": int(len(y_test)),
            "note": (
                "leaky_reference: 12.5% test is a subset of the 20% test with the "
                "same random_state; do not use as an independent estimate."
            ),
        }
    )
    return reference


def _git_commit() -> Optional[str]:
    """Return the current git commit, or None when git is unavailable."""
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


def render_model_card(metrics: Dict[str, Any]) -> str:
    """Render the model card markdown from measured metrics."""
    cm = metrics.get("confusion_matrix", {})
    validation = metrics.get("validation", {})
    reference = metrics.get("leaky_reference") or {}
    params = metrics.get("model_params", {})
    threshold_source = metrics.get("threshold_source", "cv_out_of_fold")
    if threshold_source == "artifact":
        threshold_note = "the value shipped in `decision_threshold.pkl`, measured as-is"
    elif threshold_source == "pinned":
        threshold_note = "pinned for verification, not retuned"
    else:
        threshold_note = (
            "selected on out-of-fold train probabilities, "
            f"precision floor {THRESHOLD_TARGET_PRECISION}"
        )
    lines = [
        "# Model card — synthetic AML benchmark",
        "",
        "## Purpose",
        "Random Forest benchmark for a wallet risk-scoring demo. It is not an AML",
        "product and its output must not block transfers or support legal decisions.",
        "",
        "## Data",
        "- Source: synthetic generator `synthetic_logistic_v2` (see `ai/DATASET_PROVENANCE.json`).",
        "- No mainnet transactions; labels and 13 feature columns share one latent signal.",
        f"- Rows: {metrics.get('n_rows')} ({metrics.get('n_pos')} positive, "
        f"{100 * float(metrics.get('prevalence', 0)):.2f}%).",
        f"- Leakage columns ({len(validation.get('leak_columns', []))}): "
        + ", ".join(f"`{name}`" for name in validation.get("leak_columns", [])),
        "",
        "## Measured metrics",
        f"- Split: test {metrics.get('test_split_ratio')} ({metrics.get('n_test')} rows), "
        f"random_state={metrics.get('random_state')}, stratified; the artifact scaler is applied after the split.",
        f"- Threshold: {round(float(metrics.get('threshold') or 0.0), 2)} ({threshold_note}).",
        f"- Accuracy {metrics.get('accuracy')}, precision {metrics.get('precision')}, "
        f"recall {metrics.get('recall')}, F1 {metrics.get('f1_score')}.",
        f"- Confusion matrix: TP {cm.get('tp')}, FP {cm.get('fp')}, "
        f"FN {cm.get('fn')}, TN {cm.get('tn')}.",
        f"- AUC all 43 features: {metrics.get('auc_all')}.",
        f"- AUC 13 leakage features: {metrics.get('auc_leak13')}.",
        f"- AUC 30 non-leak features: {metrics.get('auc_rest30')} "
        f"(95% CI {validation.get('non_leak_auc_ci')}).",
        f"- Permutation AUC ({metrics.get('permutation_auc', {}).get('n')} shuffles): "
        f"{metrics.get('permutation_auc', {}).get('mean')}.",
    ]
    if reference:
        lines.append(
            f"- Historical 12.5% reference: AUC {reference.get('auc')}, "
            f"CM {reference.get('confusion_matrix')} (leaky_reference, not independent)."
        )
    lines.extend([
        "",
        "## Intended use and limits",
        f"- Intended use: {validation.get('intended_use')}.",
        "- Production ready: no.",
        "- The non-leak AUC is near chance, so real-world discriminative power is unproven.",
        "- The label is a generator function, not observed fraud.",
        "",
        "## Reproduction",
        "```bash",
        "cd /home/ngoctan/Downloads/blockchain-ai-project",
        "backend/.venv_verify/bin/python scripts/verify_model.py",
        "```",
        "A retrain candidate is produced separately and never replaces the served artifact",
        "automatically:",
        "```bash",
        "backend/.venv_verify/bin/python ai/measure_model.py --write-candidate",
        "```",
        f"- sklearn {metrics.get('sklearn_version')}, numpy {metrics.get('numpy_version')}, "
        f"pandas {metrics.get('pandas_version')}.",
        f"- Parameters: {json.dumps(params, sort_keys=True)}.",
        "",
    ])
    return "\n".join(lines)


def save_model_artifacts(
    model: RandomForestClassifier,
    scaler: StandardScaler,
    feature_names: List[str],
    metrics: Dict[str, Any],
    base_dir: str,
    decision_threshold: float = 0.5,
) -> None:
    """Persist model artifacts and the versioned metrics file."""
    model_dir = os.path.join(base_dir, MODEL_DIRECTORY)
    os.makedirs(model_dir, exist_ok=True)

    joblib.dump(model, os.path.join(model_dir, RISK_MODEL_FILENAME))
    joblib.dump(scaler, os.path.join(model_dir, SCALER_FILENAME))
    joblib.dump(feature_names, os.path.join(model_dir, FEATURES_FILENAME))
    joblib.dump(decision_threshold, os.path.join(model_dir, DECISION_THRESHOLD_FILENAME))

    with open(os.path.join(model_dir, "model_metrics.json"), "w", encoding="utf-8") as handle:
        json.dump(metrics, handle, indent=2)
        handle.write("\n")
    logger.info("Model artifacts saved to %s", model_dir)


def write_reports(metrics: Dict[str, Any], base_dir: str) -> None:
    """Write top-level metrics, model card and baseline report."""
    with open(os.path.join(base_dir, "model_metrics.json"), "w", encoding="utf-8") as handle:
        json.dump(metrics, handle, indent=2)
        handle.write("\n")

    with open(os.path.join(base_dir, "model_card.md"), "w", encoding="utf-8") as handle:
        handle.write(render_model_card(metrics))

    reports_dir = os.path.join(base_dir, "reports")
    os.makedirs(reports_dir, exist_ok=True)
    baseline = {
        "measured_at": metrics.get("generated_at"),
        "git_commit": _git_commit(),
        "dataset": "ai/transaction_dataset.csv",
        "dataset_provenance": "ai/DATASET_PROVENANCE.json",
        "n_rows": metrics.get("n_rows"),
        "n_pos": metrics.get("n_pos"),
        "prevalence": metrics.get("prevalence"),
        "test_split_ratio": metrics.get("test_split_ratio"),
        "n_train": metrics.get("n_train"),
        "n_test": metrics.get("n_test"),
        "threshold": metrics.get("threshold"),
        "auc_all": metrics.get("auc_all"),
        "auc_leak13": metrics.get("auc_leak13"),
        "auc_rest30": metrics.get("auc_rest30"),
        "confusion_matrix": metrics.get("confusion_matrix"),
        "accuracy": metrics.get("accuracy"),
        "precision": metrics.get("precision"),
        "recall": metrics.get("recall"),
        "f1_score": metrics.get("f1_score"),
        "model_params": metrics.get("model_params"),
        "sklearn_version": metrics.get("sklearn_version"),
        "numpy_version": metrics.get("numpy_version"),
        "reproduce": (
            "backend/.venv_verify/bin/python ai/train_model.py "
            f"--test-size {metrics.get('test_split_ratio')} "
            f"--seed {metrics.get('random_state')}"
        ),
        "note": metrics.get("validation", {}).get("reason"),
    }
    with open(os.path.join(reports_dir, "baseline.json"), "w", encoding="utf-8") as handle:
        json.dump(baseline, handle, indent=2)
        handle.write("\n")
    logger.info("Wrote model_metrics.json, model_card.md and reports/baseline.json")


def train(
    test_size: Optional[float] = None,
    random_state: Optional[int] = None,
    write: bool = True,
) -> Dict[str, Any]:
    """Run the full artifact-generation pipeline and return metrics."""
    try:
        base_dir = _HERE
        dataset_full_path = os.path.join(base_dir, DATASET_PATH)
        dataset = load_dataset(dataset_full_path)
        features, labels = preprocess_features(dataset)
        logger.info("Dataset shape: %s, positives: %d", features.shape, int(labels.sum()))

        model, scaler, metrics = train_model(
            features,
            labels,
            test_size=test_size,
            random_state=random_state,
            include_diagnostics=True,
        )
        metrics["generated_by"] = "ai/train_model.py"
        metrics["generated_at"] = datetime.now(timezone.utc).isoformat()
        metrics["timestamp"] = metrics["generated_at"]
        metrics["version"] = MODEL_DIRECTORY

        if write:
            save_model_artifacts(
                model, scaler, list(features.columns), metrics, base_dir,
                metrics["threshold"],
            )
            write_reports(metrics, base_dir)

        logger.info("Training pipeline completed: %s", json.dumps(metrics, indent=2))
        return metrics
    except Exception as training_error:
        logger.error("Training failed: %s", training_error)
        raise


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-size", type=float, default=None)
    parser.add_argument("--seed", type=int, default=None)
    parser.add_argument("--no-write", action="store_true")
    args = parser.parse_args(argv)
    train(test_size=args.test_size, random_state=args.seed, write=not args.no_write)


if __name__ == "__main__":
    main()
