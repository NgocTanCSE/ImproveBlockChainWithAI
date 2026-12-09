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

"""Run the engine evaluation and load test from the API (and therefore the Lab UI).

Both helpers reuse the CLI scripts' core functions so a UI run and a CLI run
produce the same numbers and the same report files. Reports are written to
``REPORT_DIR`` (default ``/data/reports`` so they survive the container) and can
be listed/read back through the Lab endpoints.

Synthetic fixtures only; nothing here is production AML evidence.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Hard caps so a UI caller cannot turn the API into a load generator.
MAX_LOAD_WALLETS = 20_000
MAX_LOAD_TX_PER_WALLET = 20
MAX_LOAD_SCAN_SAMPLE = 100

# Keep the directory bounded: the UI lists the newest files, so older ones only
# add noise and disk use. Override with REPORT_RETENTION if needed.
DEFAULT_RETENTION = 20


def _retention() -> int:
    try:
        return max(1, int(os.getenv("REPORT_RETENTION") or DEFAULT_RETENTION))
    except ValueError:
        return DEFAULT_RETENTION


def _prune(kind: str) -> None:
    """Delete all but the newest `kind` reports (md + json pairs)."""
    directory = report_dir()
    paths = sorted(directory.glob(f"{kind}-*.md"), reverse=True)
    for stale in paths[_retention():]:
        for path in (stale, stale.with_suffix(".json")):
            try:
                path.unlink()
            except OSError:
                pass


def report_dir() -> Path:
    configured = os.getenv("REPORT_DIR") or ""
    base = Path(configured) if configured else Path("/data/reports")
    try:
        base.mkdir(parents=True, exist_ok=True)
    except OSError:
        # Read-only filesystem fallback (local dev without /data).
        base = ROOT / "docs" / "reports"
        base.mkdir(parents=True, exist_ok=True)
    return base


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def list_reports() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    directory = report_dir()
    for path in sorted(directory.glob("*.md"), reverse=True):
        json_path = path.with_suffix(".json")
        kind = path.name.split("-", 1)[0]
        items.append(
            {
                "name": path.name,
                "kind": kind,
                "has_json": json_path.is_file(),
                "modified_at": datetime.fromtimestamp(
                    path.stat().st_mtime, tz=timezone.utc
                ).isoformat(),
                "size_bytes": path.stat().st_size,
            }
        )
    return items


def read_report(name: str) -> Optional[Dict[str, Any]]:
    # Only allow a bare file name inside the report directory.
    if not name or "/" in name or "\\" in name or name.startswith("."):
        return None
    path = report_dir() / name
    if not path.is_file():
        return None
    return {
        "name": path.name,
        "kind": path.name.split("-", 1)[0],
        "content": path.read_text(encoding="utf-8", errors="replace"),
    }


def run_eval(
    session,
    *,
    scenarios: Optional[List[str]] = None,
    threshold: float = 70.0,
    min_wallet_f1: float = 0.5,
    min_cluster_f1: float = 0.5,
) -> Dict[str, Any]:
    from scripts.eval_engine import evaluate_scenario, list_scenarios

    scenario_ids = scenarios or [item["id"] for item in list_scenarios()]
    if not scenario_ids:
        raise ValueError("no scenarios found")

    reports = [
        evaluate_scenario(session, scenario_id, threshold=threshold, reset=True)
        for scenario_id in scenario_ids
    ]
    failed = [
        item["scenario"]
        for item in reports
        if item["wallet_metrics"]["f1"] < min_wallet_f1
        or item["cluster_metrics"]["f1"] < min_cluster_f1
    ]
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scenario_count": len(reports),
        "threshold": threshold,
        "min_wallet_f1": min_wallet_f1,
        "min_cluster_f1": min_cluster_f1,
        "verdict": "PASS" if not failed else "FAIL",
        "failed_scenarios": failed,
        "scenarios": reports,
    }

    from scripts.eval_engine import markdown_report

    directory = report_dir()
    stamp = _stamp()
    json_path = directory / f"eval-{stamp}.json"
    md_path = directory / f"eval-{stamp}.md"
    json_path.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    md_path.write_text(markdown_report(report), encoding="utf-8")
    _prune("eval")

    return {
        "report": report,
        "json_name": json_path.name,
        "markdown_name": md_path.name,
        "markdown": markdown_report(report),
    }


def run_load(
    session,
    *,
    wallets: int = 10_000,
    tx_per_wallet: int = 10,
    scan_sample: int = 50,
    scenario_id: Optional[str] = None,
    cleanup: bool = True,
    max_error_rate: float = 0.05,
    max_p95_ms: float = 5000.0,
) -> Dict[str, Any]:
    import resource

    from scripts import load_engine

    wallets = max(1, min(wallets, MAX_LOAD_WALLETS))
    tx_per_wallet = max(1, min(tx_per_wallet, MAX_LOAD_TX_PER_WALLET))
    scan_sample = max(1, min(scan_sample, MAX_LOAD_SCAN_SAMPLE))
    scenario = scenario_id or f"load-{_stamp()}"

    seed_info = load_engine.seed(
        session, scenario=scenario, wallets=wallets, tx_per_wallet=tx_per_wallet
    )
    scan_info = load_engine.scan_sample(session, scenario=scenario, sample=scan_sample)
    ingestion_info = load_engine.ingestion_section(session)
    size_mb = load_engine.db_size_bytes(session) / (1024 * 1024)
    peak_rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    cleanup_info = load_engine.cleanup(session, scenario) if cleanup else None

    failed = (
        scan_info["error_rate"] > max_error_rate
        or scan_info["latency_ms"]["p95"] > max_p95_ms
    )
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "seed": seed_info,
        "scan": scan_info,
        "ingestion": ingestion_info,
        "db_size_mb": round(size_mb, 1),
        "peak_rss_mb": round(peak_rss_mb, 1),
        "cleanup": cleanup_info,
        "thresholds": {
            "max_error_rate": max_error_rate,
            "max_p95_ms": max_p95_ms,
        },
        "verdict": "PASS" if not failed else "FAIL",
    }

    markdown = load_engine.markdown(report)
    directory = report_dir()
    json_path = directory / f"load-{_stamp()}.json"
    md_path = directory / f"load-{_stamp()}.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(markdown, encoding="utf-8")
    _prune("load")

    return {
        "report": report,
        "json_name": json_path.name,
        "markdown_name": md_path.name,
        "markdown": markdown,
    }
