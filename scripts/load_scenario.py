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

"""Load or reset a deterministic fixture scenario.

Usage:
    PYTHONPATH=backend DATABASE_URL=... python scripts/load_scenario.py --list
    PYTHONPATH=backend DATABASE_URL=... python scripts/load_scenario.py \
        --scenario structuring-ring --reset

Synthetic/test data only; never use these rows as production evidence.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.scenario_loader import (  # noqa: E402
    ScenarioError,
    list_scenarios,
    load_scenario,
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", help="scenario id, e.g. structuring-ring")
    parser.add_argument("--list", action="store_true", help="list available scenarios")
    parser.add_argument(
        "--reset",
        dest="reset",
        action="store_true",
        default=True,
        help="reset the scenario before loading (default)",
    )
    parser.add_argument(
        "--no-reset",
        dest="reset",
        action="store_false",
        help="append to the scenario instead of replacing it",
    )
    args = parser.parse_args()

    if args.list:
        print(json.dumps({"items": list_scenarios()}, indent=2))
        return 0
    if not args.scenario:
        parser.error("--scenario is required unless --list is used")

    try:
        from app.core.database import SessionLocal

        session = SessionLocal()
        try:
            result = load_scenario(session, args.scenario, reset=args.reset)
        finally:
            session.close()
    except ScenarioError as error:
        print(json.dumps({"error": str(error)}), file=sys.stderr)
        return 2

    print(
        json.dumps(
            {
                "scenario_id": result["scenario"]["id"],
                "reset": result["reset"],
                "created_wallets": result["created_wallets"],
                "updated_wallets": result["updated_wallets"],
                "created_transactions": result["created_transactions"],
                "skipped_transactions": result["skipped_transactions"],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
