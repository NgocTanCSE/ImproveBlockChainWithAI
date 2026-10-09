"""
Background auto-retrain worker: keeps the LOCAL Hybrid-ML risk model fresh from
admin feedback labels.

Behavior
--------
* Every --interval (default 300s) polls `feedback_labels` rows that have an
  admin_label set (the ones retrain_from_feedback.py can actually learn from).
* When the labeled count GROWS since the last cycle it runs retrain_from_feedback.py
  (JOINs feedback_labels x transactions, features via feature_extractor, trains
  sklearn RandomForestClassifier + SMOTE + StandardScaler, dumps ai/v_{hash}/ and
  refreshes the `current/` symlink + decision_threshold).
* Then it SYNCs the new versioned artifacts into the flat `ai/` directory that the
  running engine reads (risk_model.pkl, scaler, model_features, decision_threshold,
  model_metrics.json) and writes `ai/model.reloaded` (mtime) so the backend + scanner
  can zero-downtime reload (see /admin/models/reload and scanner.py watchdog).

Launched by entrypoint.sh as STEP 9 (continuous). Use --once for testing.
Shares PYTHONPATH=/app/backend:/app with the rest of the stack (same as scanner/ingester).
"""
from __future__ import annotations

import argparse
import logging
import os
import shutil
import signal
import subprocess
import sys
import time

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s | %(levelname)-8s | %(name)s | %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S',
)
logger = logging.getLogger('feedback_retrain')

AI_DIR = "/app/ai"
ARTIFACTS = (
    "risk_model.pkl",
    "scaler.pkl",
    "model_features.pkl",
    "decision_threshold.pkl",
    "model_metrics.json",
)

_shutdown = False


def _signal_handler(signum, frame):
    global _shutdown
    _shutdown = True
    logger.info("feedback_retrain_worker: signal %s received — shutting down...", signum)


def feedback_count() -> int:
    """Count usable admin-labeled feedback rows (cheap poll trigger)."""
    try:
        from app.core.database import SessionLocal
        from app.models.models import FeedbackLabel
        session = SessionLocal()
        try:
            return int(session.query(FeedbackLabel)
                       .filter(FeedbackLabel.admin_label.isnot(None))
                       .count())
        finally:
            session.close()
    except Exception as e:  # DB may be starting up
        logger.warning("feedback count read failed: %s", e)
        return -1


def sync_flat() -> bool:
    """Sync versioned artifacts (ai/current) -> flat ai/ for the running engine."""
    current = os.path.join(AI_DIR, "current")
    if not os.path.exists(current):
        logger.warning("ai/current missing (no retrain output yet); skipping sync")
        return False
    synced = 0
    for f in ARTIFACTS:
        src = os.path.join(current, f)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(AI_DIR, f))
            synced += 1
    # trigger file: backend /admin/models/reload + scanner watchdog pick mtime up
    trigger = os.path.join(AI_DIR, "model.reloaded")
    with open(trigger, "w") as fh:
        fh.write(time.strftime("%Y-%m-%dT%H:%M:%S"))
    logger.info("synced %d artifact(s) to flat ai/ + wrote model.reloaded trigger", synced)
    return synced == len(ARTIFACTS)


def run_retrain() -> bool:
    """Run retrain_from_feedback.py using the container env (DB + ai/ bind-mount)."""
    logger.info("FEEDBACK_RETRAIN: feedback grew -> retraining from feedback_labels...")
    env = dict(os.environ)
    env["PYTHONPATH"] = "/app/backend:/app:" + AI_DIR
    proc = subprocess.run(
        [sys.executable, os.path.join(AI_DIR, "retrain_from_feedback.py")],
        cwd=AI_DIR, env=env, capture_output=True, text=True,
    )
    if proc.returncode == 0:
        ok = sync_flat()
        logger.info("FEEDBACK_RETRAIN: retrain OK, flat sync=%s", ok)
        return ok
    logger.error("FEEDBACK_RETRAIN failed rc=%s: %s",
                 proc.returncode, (proc.stderr or proc.stdout or "")[-1500:])
    return False


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Auto-retrain ML risk model when admin feedback labels grow.")
    ap.add_argument('--interval', type=int,
                    default=int(os.getenv('FEEDBACK_RETRAIN_INTERVAL', '300')),
                    help='seconds between feedback_label polls (default 300)')
    ap.add_argument('--once', action='store_true',
                    help='run a single poll cycle and exit (testing only)')
    args = ap.parse_args()

    signal.signal(signal.SIGTERM, _signal_handler)
    signal.signal(signal.SIGINT, _signal_handler)

    last = feedback_count()
    logger.info("feedback_retrain_worker started (interval=%ss, initial_feedback=%d)",
                args.interval, last)
    while not _shutdown:
        n = feedback_count()
        if n >= 0 and n != last:
            logger.info("feedback_labels grew %d -> %d; triggering retrain", last, n)
            run_retrain()
            last = n
        if args.once:
            break
        time.sleep(args.interval)
    logger.info("feedback_retrain_worker exited.")


if __name__ == '__main__':
    main()
