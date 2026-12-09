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

"""Backend cron worker: periodically retrain the risk model from admin feedback.

Usage::

    PYTHONPATH="/app/backend:/app" python feedback_retrain_worker.py --interval 300

Runs as a background daemon inside the container. Every ``--interval`` seconds
it counts never-used feedback labels and only retrains when at least
``RETRAIN_MIN_LABELS`` (default 5) are pending, so a single label cannot churn
the served artifact. Each attempt is logged with its promoted / not-promoted
outcome; a failure rolls the session back and never kills the loop.
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(_HERE, "backend"))
sys.path.insert(0, _HERE)


logger = logging.getLogger(__name__)

DEFAULT_MIN_LABELS = 5
FEEDBACK_LABELS = ("fraud", "safe")


def min_labels() -> int:
    """Minimum pending labels required before a retrain is attempted."""
    try:
        return max(1, int(os.getenv("RETRAIN_MIN_LABELS", DEFAULT_MIN_LABELS)))
    except (TypeError, ValueError):
        return DEFAULT_MIN_LABELS


def _fresh_label_count(db) -> int:
    """Number of admin feedback labels not yet used for training."""
    from app.models.models import FeedbackLabel  # noqa: E402

    return (
        db.query(FeedbackLabel)
        .filter(
            FeedbackLabel.admin_label.in_(FEEDBACK_LABELS),
            FeedbackLabel.used_for_training.is_(False),
        )
        .count()
    )


def _tick(db) -> None:
    """One check/retrain cycle; exceptions are the caller's to log."""
    threshold = min_labels()
    count = _fresh_label_count(db)
    if count < threshold:
        logger.info(
            "feedback_retrain_worker: skip, %d pending label(s) < RETRAIN_MIN_LABELS=%d",
            count,
            threshold,
        )
        return

    from ai.retrain_from_feedback import retrain  # noqa: E402

    logger.info(
        "feedback_retrain_worker: %d pending label(s) >= %d, retraining",
        count,
        threshold,
    )
    result = retrain(session=db)
    promoted = bool(result.get("promoted"))
    if promoted:
        logger.info(
            "feedback_retrain_worker: promoted %s (%d labels used) — %s",
            result.get("version"),
            result.get("labels_used", 0),
            result.get("reason"),
        )
    else:
        logger.warning(
            "feedback_retrain_worker: not promoted — %s",
            result.get("reason"),
        )


def run(interval: int = 300) -> None:
    """Run the retrain loop until it is interrupted."""
    logger.info(
        "feedback_retrain_worker: starting (interval=%ds, min_labels=%d)",
        interval,
        min_labels(),
    )

    while True:
        db = __import__("app.core.database", fromlist=["SessionLocal"]).SessionLocal()
        try:
            _tick(db)
        except Exception as error:
            logger.exception("feedback_retrain_worker: retrain run failed: %s", error)
            try:
                db.rollback()
            except Exception:
                logger.debug("feedback_retrain_worker: session rollback failed", exc_info=True)
        finally:
            db.close()

        time.sleep(interval)


def parse_args(argv=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Retrain the risk model from admin feedback.")
    parser.add_argument("--interval", type=int, default=300, help="seconds between retrain checks")
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
    run(interval=args.interval)
