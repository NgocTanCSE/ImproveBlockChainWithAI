#!/usr/bin/env python3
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

"""Evaluate the detector against deterministic scenario ground truth.

For each scenario:
  reset + seed -> scan every wallet -> compare risky labels, graph clusters,
  directed cycles and hubs -> write JSON + Markdown reports.

Synthetic fixtures only. The model metrics are a PoC baseline, not a claim of
production AML accuracy.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Sequence, Set, Tuple

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT))

from app.scenario_loader import list_scenarios, load_scenario  # noqa: E402
from ai.ai_engine import RISK_THRESHOLD_HIGH  # noqa: E402

# A wallet is "risky" at the same level the product escalates/blocks at. Using
# an independent number here (it was 80) let the report disagree with the engine:
# a 72-point HIGH ring failed F1 while the ledger called every member HIGH.
DEFAULT_RISKY_THRESHOLD = float(RISK_THRESHOLD_HIGH)


def _pairs(groups: Iterable[Sequence[str]]) -> Set[Tuple[str, str]]:
    result: Set[Tuple[str, str]] = set()
    for group in groups:
        members = sorted(set(group))
        for index, left in enumerate(members):
            for right in members[index + 1 :]:
                result.add((left, right))
    return result


def pairwise_metrics(
    expected: Iterable[Sequence[str]], predicted: Iterable[Sequence[str]]
) -> Dict[str, float]:
    expected_pairs = _pairs(expected)
    predicted_pairs = _pairs(predicted)
    true_positive = len(expected_pairs & predicted_pairs)
    precision = true_positive / len(predicted_pairs) if predicted_pairs else 0.0
    recall = true_positive / len(expected_pairs) if expected_pairs else 0.0
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision + recall
        else 0.0
    )
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "expected_pairs": len(expected_pairs),
        "predicted_pairs": len(predicted_pairs),
        "true_positive_pairs": true_positive,
    }


def adjusted_rand_index(
    expected: Iterable[Sequence[str]], predicted: Iterable[Sequence[str]]
) -> float:
    labels_true: Dict[str, int] = {}
    labels_pred: Dict[str, int] = {}
    for index, group in enumerate(expected):
        for address in group:
            labels_true[address] = index
    for index, group in enumerate(predicted):
        for address in group:
            labels_pred[address] = index
    addresses = sorted(set(labels_true) & set(labels_pred))
    n = len(addresses)
    if n < 2:
        return 1.0
    contingency: Dict[Tuple[int, int], int] = {}
    for address in addresses:
        key = (labels_true[address], labels_pred[address])
        contingency[key] = contingency.get(key, 0) + 1
    sum_comb = sum(math.comb(value, 2) for value in contingency.values())
    sum_true = sum(
        math.comb(sum(1 for a in addresses if labels_true[a] == label), 2)
        for label in set(labels_true[a] for a in addresses)
    )
    sum_pred = sum(
        math.comb(sum(1 for a in addresses if labels_pred[a] == label), 2)
        for label in set(labels_pred[a] for a in addresses)
    )
    total = math.comb(n, 2)
    expected_index = sum_true * sum_pred / total if total else 0.0
    max_index = 0.5 * (sum_true + sum_pred)
    denominator = max_index - expected_index
    return round((sum_comb - expected_index) / denominator, 4) if denominator else 1.0


def set_metrics(expected: Set[Any], predicted: Set[Any]) -> Dict[str, Any]:
    if not expected and not predicted:
        return {"precision": 1.0, "recall": 1.0, "f1": 1.0, "true_positive": 0}
    true_positive = len(expected & predicted)
    precision = true_positive / len(predicted) if predicted else 0.0
    recall = true_positive / len(expected) if expected else 0.0
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision + recall
        else 0.0
    )
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "true_positive": true_positive,
    }


def binary_metrics(labels: Sequence[int], predictions: Sequence[int]) -> Dict[str, Any]:
    tp = sum(1 for label, pred in zip(labels, predictions) if label == 1 and pred == 1)
    fp = sum(1 for label, pred in zip(labels, predictions) if label == 0 and pred == 1)
    fn = sum(1 for label, pred in zip(labels, predictions) if label == 1 and pred == 0)
    tn = sum(1 for label, pred in zip(labels, predictions) if label == 0 and pred == 0)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    accuracy = (tp + tn) / len(labels) if labels else 0.0
    if labels and not any(labels) and not any(predictions):
        # No positive examples and no false alarms: perfect, not 0/0.
        precision = recall = f1 = accuracy = 1.0
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "accuracy": round(accuracy, 4),
    }


def roc_auc(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    positives = [score for score, label in zip(scores, labels) if label == 1]
    negatives = [score for score, label in zip(scores, labels) if label == 0]
    if not positives or not negatives:
        # AUC is undefined with one class; report n/a rather than a fake 0.5.
        return None
    wins = 0.0
    for positive in positives:
        for negative in negatives:
            if positive > negative:
                wins += 1.0
            elif positive == negative:
                wins += 0.5
    return round(wins / (len(positives) * len(negatives)), 4)


def _graph(scenario: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[Tuple[str, str], Any]]:
    nodes = {
        wallet["address"]: {
            "risk_score": float(wallet.get("risk_score") or 0.0),
            "is_blacklisted": bool(wallet.get("is_blacklisted")),
        }
        for wallet in scenario["wallets"]
    }
    edges: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for tx in scenario["transactions"]:
        key = (tx["from"], tx["to"])
        edge = edges.setdefault(
            key, {"tx_count": 0, "total_value_wei": 0}
        )
        edge["tx_count"] += 1
        edge["total_value_wei"] += int(float(tx["value_eth"]) * 10**18)
    return nodes, edges


def evaluate_scenario(
    session,
    scenario_id: str,
    *,
    threshold: float,
    reset: bool,
) -> Dict[str, Any]:
    from app.wallet_intelligence import (
        _find_clusters,
        _find_cycles,
        _find_hubs,
        scan_wallet,
    )

    started = time.perf_counter()
    loaded = load_scenario(session, scenario_id, reset=reset)
    scenario = loaded["scenario"]
    expected_risky = set(scenario["expected"]["risky_wallets"])

    rows: List[Dict[str, Any]] = []
    for wallet in scenario["wallets"]:
        address = wallet["address"]
        scan = scan_wallet(
            session,
            address,
            persist=True,
            force=True,
            tx_limit=500,
            window_days=365,
        )
        # Evaluate the *detector*, not the seeded fixture label. A scenario
        # wallet is seeded with a curated `risk_score`; reading that back made
        # the report look perfect while the engine returned 0 for every ring.
        fresh = scan.get("assessment_score")
        if fresh is None:
            fresh = scan.get("model_score")
        if fresh is None:
            fresh = scan.get("risk_score")
        fresh = float(fresh or 0.0)
        decision = float(scan.get("headline_score", scan.get("risk_score", 0.0)) or 0.0)
        rows.append(
            {
                "wallet": address,
                "expected_risky": address in expected_risky,
                "model_score": round(fresh, 2),
                "headline_score": round(decision, 2),
                "risk_level": scan.get("assessment_level") or scan.get("risk_level"),
                "recommended_action": scan.get("recommended_action"),
                "evidence_id": scan.get("evidence_id"),
                "detection_count": scan.get("detection_count"),
                "seeded_score": float(wallet.get("risk_score") or 0.0),
            }
        )

    labels = [1 if row["expected_risky"] else 0 for row in rows]
    predictions = [1 if row["model_score"] >= threshold else 0 for row in rows]
    wallet_metrics = binary_metrics(labels, predictions)
    wallet_metrics["auc"] = roc_auc(labels, [row["model_score"] for row in rows])
    wallet_metrics["threshold"] = threshold

    nodes, edges = _graph(scenario)
    predicted_clusters = _find_clusters(nodes, edges)
    predicted_members = [
        cluster["members"] for cluster in predicted_clusters if cluster["size"] > 1
    ]
    cluster_metrics = pairwise_metrics(
        scenario["expected"]["clusters"], predicted_members
    )
    cluster_metrics["ari"] = adjusted_rand_index(
        scenario["expected"]["clusters"], predicted_members
    )
    cluster_metrics["predicted_cluster_count"] = len(predicted_members)

    expected_cycles = {frozenset(cycle) for cycle in scenario["expected"]["cycles"]}
    predicted_cycles = {
        frozenset(cycle["path"]) for cycle in _find_cycles(nodes, edges)
    }
    cycle_metrics = set_metrics(expected_cycles, predicted_cycles)

    expected_hubs = set(scenario["expected"].get("hubs") or [])
    predicted_hubs = {hub["address"] for hub in _find_hubs(nodes, edges)}
    hub_metrics = set_metrics(expected_hubs, predicted_hubs)

    return {
        "scenario": scenario_id,
        "description": scenario["description"],
        "wallet_count": len(scenario["wallets"]),
        "transaction_count": len(scenario["transactions"]),
        "wallet_metrics": wallet_metrics,
        "cluster_metrics": cluster_metrics,
        "cycle_metrics": {
            **cycle_metrics,
            "expected": sorted(sorted(cycle) for cycle in expected_cycles),
            "predicted": sorted(sorted(cycle) for cycle in predicted_cycles),
        },
        "hub_metrics": {
            **hub_metrics,
            "expected": sorted(expected_hubs),
            "predicted": sorted(predicted_hubs),
        },
        "wallets": rows,
        "duration_ms": int((time.perf_counter() - started) * 1000),
    }


def markdown_report(report: Dict[str, Any]) -> str:
    lines = [
        "# Sentinel engine evaluation",
        "",
        f"- Generated: {report['generated_at']}",
        f"- Scenarios: {report['scenario_count']}",
        "- Data: synthetic fixtures; not production AML evidence.",
        "",
        "| Scenario | Wallet F1 | Precision | Recall | AUC | Cluster F1 | ARI | Cycle F1 | Hub F1 |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for item in report["scenarios"]:
        wallet = item["wallet_metrics"]
        cluster = item["cluster_metrics"]
        auc = wallet["auc"] if wallet["auc"] is not None else "n/a"
        lines.append(
            "| {scenario} | {f1} | {precision} | {recall} | {auc} | "
            "{cluster_f1} | {ari} | {cycle_f1} | {hub_f1} |".format(
                scenario=item["scenario"],
                f1=wallet["f1"],
                precision=wallet["precision"],
                recall=wallet["recall"],
                auc=auc,
                cluster_f1=cluster["f1"],
                ari=cluster["ari"],
                cycle_f1=item["cycle_metrics"]["f1"],
                hub_f1=item["hub_metrics"]["f1"],
            )
        )
    lines.extend(
        [
            "",
            "Wallet metrics use the **fresh assessment score** from this scan, not the",
            "seeded fixture label. Cluster/cycle/hub metrics use the graph built from the scenario's",
            "transactions and the engine's graph functions.",
            "",
            f"Verdict: **{report['verdict']}**",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", action="append", help="scenario id (repeatable)")
    parser.add_argument(
        "--threshold",
        type=float,
        default=DEFAULT_RISKY_THRESHOLD,
        help="Score at/above which a wallet counts as risky (default: engine HIGH band)",
    )
    parser.add_argument("--min-wallet-f1", type=float, default=0.5)
    parser.add_argument("--min-cluster-f1", type=float, default=0.5)
    parser.add_argument("--no-reset", dest="reset", action="store_false", default=True)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "docs" / "reports")
    args = parser.parse_args()

    scenario_ids = args.scenario or [item["id"] for item in list_scenarios()]
    if not scenario_ids:
        print("ERROR: no scenarios found", file=sys.stderr)
        return 2

    from app.core.database import SessionLocal

    session = SessionLocal()
    try:
        reports = [
            evaluate_scenario(
                session,
                scenario_id,
                threshold=args.threshold,
                reset=args.reset,
            )
            for scenario_id in scenario_ids
        ]
    finally:
        session.close()

    failed = [
        item["scenario"]
        for item in reports
        if item["wallet_metrics"]["f1"] < args.min_wallet_f1
        or item["cluster_metrics"]["f1"] < args.min_cluster_f1
    ]
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scenario_count": len(reports),
        "threshold": args.threshold,
        "min_wallet_f1": args.min_wallet_f1,
        "min_cluster_f1": args.min_cluster_f1,
        "verdict": "PASS" if not failed else "FAIL",
        "failed_scenarios": failed,
        "scenarios": reports,
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    json_path = args.output_dir / f"eval-{stamp}.json"
    md_path = args.output_dir / f"eval-{stamp}.md"
    json_path.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    md_path.write_text(markdown_report(report), encoding="utf-8")

    print(json.dumps({k: report[k] for k in (
        "verdict", "failed_scenarios", "scenario_count", "threshold"
    )}, indent=2))
    print(f"JSON: {json_path}")
    print(f"MD:   {md_path}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
