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

"""Documentation truth checks: no stale model claims may survive."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"

FORBIDDEN = [
    r"acc(?:uracy)?\s*0[.,]94",
    r"precision\s*0[.,]77",
    r"F1\s*0[.,]75",
    r"500\s*(?:cây|trees)",
    r"XGBoost",
    r"5-fold",
    r"12[.,]248",
    r"air-gapped",
    r"14\s*container",
    r"nền tảp",
    r"góóp",
    r"tung tâm",
]

# A corrected README is allowed to name a claim in order to retract it. What it
# must never do is present the retired claim as a capability, so every mention
# has to sit on a line that also carries a negation marker.
NEGATION_MARKERS = (
    "không", "Không", "KHÔNG", "0 ", "sai", "Sai", "retract",
    "no longer", "not ", "never", "khong",
)


def test_readme_never_advertises_stale_claims() -> None:
    lines = README.read_text(encoding="utf-8").splitlines()
    advertised = []
    for number, line in enumerate(lines, start=1):
        for pattern in FORBIDDEN:
            if re.search(pattern, line, flags=re.IGNORECASE):
                if not any(marker in line for marker in NEGATION_MARKERS):
                    advertised.append((number, pattern, line.strip()))
    assert advertised == [], f"README still advertises retired claims: {advertised}"


def test_readme_states_the_measured_numbers() -> None:
    text = README.read_text(encoding="utf-8")
    for value in ("0,8742", "0,9113", "0,5952", "0,5291", "0,4792"):
        assert value in text, f"README must state measured value {value}"


def test_readme_matches_the_legacy_artifact_numbers() -> None:
    """The README documents the leaky synthetic artifact's measured numbers.

    That artifact is still on disk (for the leakage diagnostics and for the
    history of why ML was not gated). The served model is the behaviour one and
    has its own metrics file, checked separately below.
    """
    import json

    metrics = json.loads(
        (ROOT / "ai" / "v_20261009_025204" / "model_metrics.json").read_text(
            encoding="utf-8"
        )
    )
    text = README.read_text(encoding="utf-8")
    for key in ("auc_all", "auc_leak13", "auc_rest30", "accuracy"):
        value = round(float(metrics[key]), 4)
        formatted = f"{value:.4f}".replace(".", ",")
        assert formatted in text, f"README is missing {key}={formatted}"


def test_readme_states_the_served_model_operating_point() -> None:
    """The README must not claim a leaky model is what scores wallets."""
    import json

    metrics = json.loads(
        (ROOT / "ai" / "model_metrics.json").read_text(encoding="utf-8")
    )
    text = README.read_text(encoding="utf-8")
    assert metrics["intended_use"].startswith("synthetic behaviour")
    operating = metrics["operating_point"]
    assert operating["budget_met"] is True
    recall = f"{operating['recall'] * 100:.1f}".replace(".", ",")
    fp_rate = f"{operating['false_positive_rate'] * 100:.1f}".replace(".", ",")
    assert recall in text, f"README is missing served recall {recall}"
    assert fp_rate in text, f"README is missing served FP rate {fp_rate}"
