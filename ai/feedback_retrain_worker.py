"""Backend cron worker: periodically retrains the risk model when admin
feedback shows enough new labels ("fraud"/"safe") accumulated since the last run.

Usage::

    PYTHONPATH="/app/backend:/app" python feedback_retrain_worker.py --interval 300

Runs as a background daemon inside the container; every `--interval` seconds it
checks the DB for never-used feedback labels, and only retrains when there are
some, so retraining never wastes a cycle on an empty label pool.
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "backend"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.core.config import MODEL_DIRECTORY  # noqa: E402

logger = logging.getLogger(__name__)


def _fresh_label_count(db) -> int:
    """Number of admin feedback labels not yet used for training."""
    from app.models.models import FeedbackLabel  # noqa: E402

    return db.query(FeedbackLabel).filter(FeedbackLabel.used_for_training is False).count()


def run(interval: int = 300) -> None:
    """Run the retrain loop until it is interrupted."""
    from ai.retrain_from_feedback import retrain  # noqa: E402

    base_dir = os.path.dirname(os.path.abspath(__file__))

    logger.info("feedback_retrain_worker: starting (interval=%ds)", interval)
    last_run = None

    while True:
        db = __import__("app.core.database", fromlist=["SessionLocal"]).SessionLocal()
        try:
            count = _fresh_label_count(db)
            if count <= 0:
                logger.info("feedback_retrain_worker: no new feedback labels")
            else:
                logger.info("feedback_retrain_worker: %d new feedback labels, retraining", count)
                retrain()
                last_run = time.time()
        except Exception as e:
            logger.exception("feedback_retrain_worker: retrain run failed: %s", e)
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
