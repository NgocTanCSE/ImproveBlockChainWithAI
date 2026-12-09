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

"""Retrain the served risk model from held-out behaviour data + analyst labels.

Why this no longer reads ``transaction_dataset.csv``
----------------------------------------------------
That file's label and 13 feature columns share one latent signal (non-leak AUC
0.479), so a model trained on it cannot generalise. The served artifact is the
behaviour-trained one from :mod:`ai.train_behaviour_model`. Retraining on the
old CSV silently regressed the live model, so this module now trains on the
*same* source as the served artifact: the behaviour archetypes in
:mod:`ai.behaviour_benchmark`. Analyst decisions from ``feedback_labels`` are
appended as extra supervised rows, featurised with the exact same extractor the
scanner uses.

Safety properties
-----------------
* **Seed split.** Train and eval use disjoint benchmark seed ranges, never a
  row split, so a retrain cannot memorise its own evaluation rows.
* **Gate before promote.** A new version is only served when the held-out AUC
  is >= ``min_auc`` (0.85) and the false-positive rate at the selected
  operating point is <= ``fp_budget`` (0.02). A failing retrain leaves the
  previously served artifact untouched.
* **Atomic promote.** Artifacts are written to ``ai/v_feedback_<ts>/`` and only
  then advertised through the ``ai/current`` symlink. ``ai/current`` is a
  sibling of the version directories, never inside one.
* **Honest metrics.** The metrics file records ``benchmark_validation`` and
  ``intended_use`` in the shape ``MLRiskPredictor.validation_status`` reads, so
  a promoted model is decision-eligible instead of silently dropping to
  advisory.
* **No-op on an empty label pool.** Zero new labels returns without touching
  the artifact.

Only labels actually used in the successful retrain are marked
``used_for_training=True``.
"""

from __future__ import annotations

import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import joblib
import numpy as np
import pandas as pd

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent
sys.path.insert(0, str(_ROOT / "backend"))
sys.path.insert(0, str(_ROOT))

from app.core.config import (  # noqa: E402
    MODEL_DIRECTORY,
    RISK_MODEL_FILENAME,
    SCALER_FILENAME,
    FEATURES_FILENAME,
    DECISION_THRESHOLD_FILENAME,
)
from app.models.models import FeedbackLabel, Transaction, ModelRegistry  # noqa: E402
from ai.feature_extractor import extract_transaction_features  # noqa: E402
from ai import behaviour_benchmark as benchmark  # noqa: E402
from ai.train_behaviour_model import _auc, _operating_point  # noqa: E402
from ai.train_model import (  # noqa: E402
    N_ESTIMATORS,
    MAX_DEPTH,
    MIN_SAMPLES_SPLIT,
    MIN_SAMPLES_LEAF,
    MAX_FEATURES,
    CLASS_WEIGHT,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

DEFAULT_FP_BUDGET = 0.02
DEFAULT_MIN_AUC = 0.85
DEFAULT_TRAIN_SEEDS = 200
DEFAULT_EVAL_SEEDS = 80
FEEDBACK_LABELS = ("fraud", "safe")
INTENDED_USE = "synthetic behaviour benchmark + analyst feedback; not production AML evidence"

# The 39 behavioural features the extractor owns. The model's feature schema is
# taken from the training frame at fit time; this list only seeds an empty frame
# and lets the label tests assert the contract.
FEATURE_COLUMNS: List[str] = list(
    extract_transaction_features("0x" + "0" * 40, []).columns
)


# ---------------------------------------------------------------------------
# Feedback label extraction (pure helpers keep this unit-testable)
# ---------------------------------------------------------------------------

def feedback_frame(
    samples: Sequence[Tuple[str, str, Sequence[Dict[str, Any]]]],
) -> pd.DataFrame:
    """Featurise ``(wallet, label, transactions)`` samples into one frame.

    The transaction dicts must use the explicit ``value_wei`` unit; the
    extractor converts wei -> ETH itself and never guesses from magnitude.
    """
    rows: List[Dict[str, Any]] = []
    for wallet, label, transactions in samples:
        features = extract_transaction_features(wallet, list(transactions))
        if features is None or features.empty:
            logger.warning("Skipping feedback wallet %s: feature extraction failed", wallet)
            continue
        row = features.iloc[0].to_dict()
        row["flag"] = 1 if str(label).strip().lower() == "fraud" else 0
        rows.append(row)
    if not rows:
        return pd.DataFrame(columns=FEATURE_COLUMNS + ["flag"])
    return (
        pd.DataFrame(rows)
        .reindex(columns=FEATURE_COLUMNS + ["flag"])
        .fillna(0.0)
    )


def collect_feedback_rows(
    db, labels: Optional[Sequence[FeedbackLabel]] = None
) -> Tuple[pd.DataFrame, List[FeedbackLabel]]:
    """Build the feedback training frame and the labels it actually used.

    Only labels whose wallet has transactions and whose feature vector can be
    extracted are returned as used; a wallet with no data must not be marked as
    trained on.
    """
    if labels is None:
        labels = (
            db.query(FeedbackLabel)
            .filter(
                FeedbackLabel.admin_label.in_(FEEDBACK_LABELS),
                FeedbackLabel.used_for_training.is_(False),
            )
            .order_by(FeedbackLabel.created_at.asc())
            .all()
        )
    if not labels:
        return pd.DataFrame(columns=FEATURE_COLUMNS + ["flag"]), []

    samples: List[Tuple[str, str, Sequence[Dict[str, Any]]]] = []
    used: List[FeedbackLabel] = []
    for lbl in labels:
        address = (lbl.wallet_address or "").lower()
        txs = (
            db.query(Transaction)
            .filter(
                (Transaction.from_address == address)
                | (Transaction.to_address == address)
            )
            .order_by(Transaction.timestamp.desc().nullslast())
            .limit(100)
            .all()
        )
        if not txs:
            logger.warning("Skipping feedback wallet %s: no transactions found", address)
            continue
        tx_dicts = [
            {
                "tx_hash": tx.tx_hash,
                "from_address": tx.from_address,
                "to_address": tx.to_address,
                # The column stores wei; make the unit explicit so the
                # extractor never falls back to magnitude guessing.
                "value_wei": int(tx.value or 0),
                "timestamp": tx.timestamp.isoformat() if tx.timestamp else None,
                "gas_price": int(tx.gas_price or 0),
                "gas_used": int(tx.gas_used or 0),
                "block_number": int(tx.block_number or 0),
                "chain_id": tx.chain_id,
            }
            for tx in txs
        ]
        samples.append((address, lbl.admin_label, tx_dicts))
        used.append(lbl)

    frame = feedback_frame(samples)
    if frame.empty:
        logger.info("No feedback samples with usable transaction data")
        return frame, []
    logger.info(
        "Loaded %d feedback samples with full features (%d fraud)",
        len(frame),
        int(frame["flag"].sum()),
    )
    return frame, used


def apply_training_marks(
    db,
    labels: Sequence[FeedbackLabel],
    *,
    batch_id: str,
    promoted: bool,
) -> int:
    """Mark labels used only after a successful promote.

    Factored out of the promotion transaction so the invariant is unit-tested
    without a database: a rejected retrain must not consume the labels.
    """
    if not promoted or not labels:
        return 0
    for lbl in labels:
        lbl.used_for_training = True
        lbl.training_batch_id = batch_id
    return len(labels)


# ---------------------------------------------------------------------------
# Training + evaluation
# ---------------------------------------------------------------------------

def _now_tag() -> str:
    return "v_feedback_" + datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def _parameter_block() -> Dict[str, Any]:
    return {
        "n_estimators": N_ESTIMATORS,
        "max_depth": MAX_DEPTH,
        "min_samples_split": MIN_SAMPLES_SPLIT,
        "min_samples_leaf": MIN_SAMPLES_LEAF,
        "max_features": MAX_FEATURES,
        "class_weight": CLASS_WEIGHT,
        "n_jobs": -1,
        "random_state": 42,
    }


def _train_and_evaluate(
    feedback: pd.DataFrame,
    *,
    train_seeds: int,
    eval_seeds: int,
    fp_budget: float,
    min_auc: float,
) -> Dict[str, Any]:
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.preprocessing import StandardScaler

    kinds = list(benchmark.ARCHETYPES)
    x_train, y_train, _, _ = benchmark.build_split(
        kinds, list(range(train_seeds))
    )
    # Eval seeds are disjoint from the train range: scoring the same instances
    # would let the model memorise their graph and inflate the result.
    x_eval, y_eval, eval_instances, eval_index = benchmark.build_split(
        kinds, list(range(100_000, 100_000 + eval_seeds))
    )

    feedback_rows = 0
    if feedback is not None and not feedback.empty:
        aligned = feedback.reindex(columns=list(x_train.columns)).fillna(0.0)
        x_train = pd.concat(
            [x_train.reset_index(drop=True), aligned], ignore_index=True
        )
        y_train = np.concatenate(
            [y_train, feedback["flag"].to_numpy(dtype=int)]
        )
        feedback_rows = int(len(aligned))

    # Fit on the DataFrame (not .to_numpy()) so the scaler records the feature
    # names, matching ai/train_behaviour_model.py and the serving alignment code.
    scaler = StandardScaler()
    train_matrix = scaler.fit_transform(x_train)
    eval_matrix = scaler.transform(x_eval)

    parameters = _parameter_block()
    model = RandomForestClassifier(**parameters)
    model.fit(train_matrix, y_train)
    probabilities = model.predict_proba(eval_matrix)[:, 1]

    threshold, operating = _operating_point(probabilities, y_eval, fp_budget)
    auc = _auc(probabilities, y_eval)
    predictions = probabilities >= threshold

    per_kind: Dict[str, Dict[str, Any]] = {}
    instance_kinds = [instance["kind"] for instance in eval_instances]
    owners = eval_index.tolist()
    for kind in kinds:
        rows = [
            index
            for index, owner in enumerate(owners)
            if instance_kinds[owner] == kind
        ]
        if not rows:
            continue
        per_kind[kind] = {
            "threat": benchmark.ARCHETYPES[kind][0],
            "category": benchmark.ARCHETYPES[kind][1],
            "instances": len(rows),
            "ml_flag_rate": round(float(predictions[rows].mean()), 4),
        }

    metrics: Dict[str, Any] = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "behaviour archetypes (ai/behaviour_benchmark.py) + analyst feedback",
        "intended_use": INTENDED_USE,
        "artifact_dir": None,  # set once the version directory is known
        "threshold": round(threshold, 4),
        "operating_point": operating,
        # Consumed by MLRiskPredictor.validation_status to decide the gate.
        "benchmark_validation": {
            "auc_wallet": auc,
            "false_positive_rate": operating["false_positive_rate"],
            "fp_budget": fp_budget,
            "min_auc": min_auc,
        },
        "split": {
            "train_seeds": train_seeds,
            "eval_seeds": eval_seeds,
            "seed_ranges": [
                0,
                max(0, train_seeds - 1),
                100_000,
                100_000 + max(0, eval_seeds - 1),
            ],
            "train_rows": int(len(y_train)),
            "eval_rows": int(len(y_eval)),
            "feedback_rows": feedback_rows,
        },
        "metrics": {
            "auc_wallet": auc,
            "recall": operating["recall"],
            "false_positive_rate": operating["false_positive_rate"],
            "precision": operating["precision"],
        },
        "feedback": {
            "rows": feedback_rows,
            "fraud": int(feedback["flag"].sum()) if feedback_rows else 0,
            "safe": int(feedback_rows - feedback["flag"].sum()) if feedback_rows else 0,
        },
        "per_kind": per_kind,
        "parameters": parameters,
        "versions": {
            "sklearn": __import__("sklearn").__version__,
            "numpy": np.__version__,
            "pandas": pd.__version__,
        },
        "limitations": [
            "Trained on synthetic archetypes, not mainnet labels.",
            "Analyst feedback wallets are real rows but a small, "
            "selection-biased sample; they supplement, not replace, the benchmark.",
            "Archetype shapes and the detector come from the same team; overlap "
            "inflates the score. Treat it as an upper bound.",
            "Real prevalence is much lower than the benchmark's, so live "
            "precision will be lower than measured here.",
        ],
    }
    return {
        "model": model,
        "scaler": scaler,
        "feature_names": list(x_train.columns),
        "metrics": metrics,
        "auc": auc,
        "operating": operating,
    }


def _write_version(
    artifact_root: Path,
    trained: Dict[str, Any],
) -> Tuple[str, Path]:
    """Write a new version directory under ``artifact_root`` (never nested)."""
    tag = _now_tag()
    directory = artifact_root / tag
    suffix = 1
    while directory.exists():
        directory = artifact_root / f"{tag}_{suffix}"
        suffix += 1
    directory.mkdir(parents=True, exist_ok=False)

    metrics = trained["metrics"]
    try:
        metrics["artifact_dir"] = os.path.relpath(directory, _ROOT)
    except ValueError:  # pragma: no cover - different drive on Windows
        metrics["artifact_dir"] = str(directory)

    joblib.dump(trained["model"], directory / RISK_MODEL_FILENAME)
    joblib.dump(trained["scaler"], directory / SCALER_FILENAME)
    joblib.dump(list(trained["feature_names"]), directory / FEATURES_FILENAME)
    joblib.dump(float(metrics["threshold"]), directory / DECISION_THRESHOLD_FILENAME)
    (directory / "model_metrics.json").write_text(
        json.dumps(metrics, indent=2) + "\n", encoding="utf-8"
    )
    return tag, directory


def _swap_current(artifact_root: Path, version_dir: Path) -> Optional[str]:
    """Point ``artifact_root/current`` at ``version_dir`` atomically.

    Returns the previous symlink target so a failed registry commit can restore
    the artifact that was serving before this attempt.
    """
    link = artifact_root / "current"
    previous: Optional[str] = None
    if os.path.islink(link):
        previous = os.readlink(link)
    elif os.path.exists(link):
        raise RuntimeError(f"{link} exists and is not a symlink; refusing to replace it")

    temporary = artifact_root / f".current.{os.getpid()}.tmp"
    if os.path.islink(temporary) or os.path.exists(temporary):
        os.remove(temporary)
    os.symlink(version_dir.name, temporary)
    os.replace(temporary, link)
    return previous


def _restore_current(artifact_root: Path, previous: Optional[str]) -> None:
    link = artifact_root / "current"
    temporary = artifact_root / f".current.{os.getpid()}.restore"
    try:
        if os.path.islink(temporary) or os.path.exists(temporary):
            os.remove(temporary)
        os.symlink(previous, temporary)
        os.replace(temporary, link)
    except OSError:
        logger.exception("Could not restore the previous current symlink at %s", link)


def _register_promotion(
    db,
    *,
    tag: str,
    version_dir: Path,
    actor: Any,
    labels: Sequence[FeedbackLabel],
) -> None:
    """Insert the active registry row, deactivate old ones, consume labels."""
    entry = ModelRegistry(
        model_name="risk_predictor",
        version=tag,
        artifact_uri=str(version_dir),
        framework="sklearn",
        is_active=True,
        promoted_by=getattr(actor, "id", None),
        promoted_at=datetime.now(timezone.utc),
    )
    db.add(entry)
    db.flush()  # assign the id before the deactivation filter runs
    (
        db.query(ModelRegistry)
        .filter(
            ModelRegistry.model_name == "risk_predictor",
            ModelRegistry.id != entry.id,
            ModelRegistry.is_active.is_(True),
        )
        .update({"is_active": False}, synchronize_session=False)
    )
    apply_training_marks(db, labels, batch_id=tag, promoted=True)


def _reload_predictor() -> None:
    try:
        from ai.ai_engine import MLRiskPredictor

        MLRiskPredictor().reload()
        logger.info("ML predictor reloaded from the promoted artifact")
    except Exception as error:  # pragma: no cover - best effort
        logger.warning("ML predictor reload failed after promote: %s", error)


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def retrain(
    *,
    session=None,
    actor: Any = None,
    artifact_root: Optional[os.PathLike | str] = None,
    train_seeds: Optional[int] = None,
    eval_seeds: Optional[int] = None,
    fp_budget: Optional[float] = None,
    min_auc: Optional[float] = None,
) -> Dict[str, Any]:
    """Retrain on behaviour data + new analyst labels, promoting only on gate.

    Returns a structured result ``{promoted, reason, metrics}``. The served
    artifact is modified only when the gate passes; an empty label pool is a
    no-op.
    """
    train_seeds = (
        int(os.getenv("RETRAIN_TRAIN_SEEDS", DEFAULT_TRAIN_SEEDS))
        if train_seeds is None
        else int(train_seeds)
    )
    eval_seeds = (
        int(os.getenv("RETRAIN_EVAL_SEEDS", DEFAULT_EVAL_SEEDS))
        if eval_seeds is None
        else int(eval_seeds)
    )
    fp_budget = (
        float(os.getenv("RETRAIN_FP_BUDGET", DEFAULT_FP_BUDGET))
        if fp_budget is None
        else float(fp_budget)
    )
    min_auc = (
        float(os.getenv("RETRAIN_MIN_AUC", DEFAULT_MIN_AUC))
        if min_auc is None
        else float(min_auc)
    )

    resolved_root = Path(artifact_root).resolve() if artifact_root else _HERE
    owns_session = session is None
    db = session
    if db is None:
        from app.core.database import SessionLocal

        db = SessionLocal()

    try:
        pending = (
            db.query(FeedbackLabel)
            .filter(
                FeedbackLabel.admin_label.in_(FEEDBACK_LABELS),
                FeedbackLabel.used_for_training.is_(False),
            )
            .order_by(FeedbackLabel.created_at.asc())
            .all()
        )
        if not pending:
            logger.info("retrain: no new feedback labels; leaving the served model as-is")
            return {
                "promoted": False,
                "reason": "no new feedback labels",
                "metrics": {},
                "version": None,
                "labels_used": 0,
            }

        feedback, used_labels = collect_feedback_rows(db, pending)
        if feedback.empty:
            reason = (
                f"no usable feedback samples ({len(pending)} labels, "
                "none had extractable transactions)"
            )
            logger.warning("retrain: %s; leaving the served model as-is", reason)
            return {
                "promoted": False,
                "reason": reason,
                "metrics": {},
                "version": None,
                "labels_used": 0,
            }

        logger.info(
            "retrain: training on behaviour benchmark (%d train / %d eval seeds) "
            "plus %d analyst labels under fp_budget=%.3f, min_auc=%.2f",
            train_seeds, eval_seeds, len(used_labels), fp_budget, min_auc,
        )
        trained = _train_and_evaluate(
            feedback,
            train_seeds=train_seeds,
            eval_seeds=eval_seeds,
            fp_budget=fp_budget,
            min_auc=min_auc,
        )
        metrics = trained["metrics"]
        auc = trained["auc"]
        operating = trained["operating"]

        gate_passed = bool(
            fp_budget > 0
            and auc is not None
            and auc >= min_auc
            and operating["false_positive_rate"] <= fp_budget
        )
        if not gate_passed:
            reason = (
                "gate failed: "
                f"auc_wallet={auc} (min {min_auc}), "
                f"false_positive_rate={operating['false_positive_rate']} "
                f"(budget {fp_budget}); previous model left serving"
            )
            logger.error("retrain: %s", reason)
            return {
                "promoted": False,
                "reason": reason,
                "metrics": metrics,
                "version": None,
                "labels_used": 0,
            }

        tag, version_dir = _write_version(resolved_root, trained)
        previous = _swap_current(resolved_root, version_dir)
        try:
            _register_promotion(
                db,
                tag=tag,
                version_dir=version_dir,
                actor=actor,
                labels=used_labels,
            )
            db.commit()
        except Exception:
            db.rollback()
            if previous is None:
                link = resolved_root / "current"
                try:
                    os.remove(link)
                except OSError:
                    pass
            else:
                _restore_current(resolved_root, previous)
            raise

        logger.info(
            "retrain: promoted %s over pinned %s (auc=%.4f, fp=%.4f <= %.3f); "
            "%d labels marked used",
            tag, MODEL_DIRECTORY, auc, operating["false_positive_rate"], fp_budget,
            len(used_labels),
        )
        if resolved_root == _HERE:
            _reload_predictor()
        return {
            "promoted": True,
            "reason": (
                f"promoted {tag}: auc_wallet={auc} >= {min_auc}, "
                f"false_positive_rate={operating['false_positive_rate']} <= {fp_budget}"
            ),
            "metrics": metrics,
            "version": tag,
            "artifact_uri": str(version_dir),
            "labels_used": len(used_labels),
        }
    except Exception as error:
        logger.exception("retrain: failed without promoting: %s", error)
        return {
            "promoted": False,
            "reason": f"retrain failed: {type(error).__name__}: {error}",
            "metrics": {},
            "version": None,
            "labels_used": 0,
        }
    finally:
        if owns_session:
            db.close()


if __name__ == "__main__":
    print(json.dumps(retrain(), indent=2, default=str))
