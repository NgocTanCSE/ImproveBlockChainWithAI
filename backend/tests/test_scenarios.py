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

"""Scenario fixtures validate and reload without duplicating rows."""

from __future__ import annotations


def test_scenario_list_has_four_named_fixtures(app_module):
    from app.scenario_loader import list_scenarios

    items = list_scenarios()
    ids = {item["id"] for item in items}
    assert {
        "structuring-ring",
        "mixer-gateway",
        "wash-trading-ring",
        "normal-payroll",
    } <= ids


def test_scenario_load_reset_is_idempotent(db, cleanup):
    from app.models.models import Transaction, Wallet
    from app.scenario_loader import get_scenario, load_scenario

    scenario = get_scenario("structuring-ring")
    assert len(scenario["wallets"]) == 6
    assert len(scenario["expected"]["cycles"]) == 1

    first = load_scenario(db, "structuring-ring", reset=True)
    assert first["created_wallets"] == 6
    assert first["created_transactions"] == 6
    assert db.query(Wallet).filter(Wallet.scenario_id == "structuring-ring").count() == 6
    assert (
        db.query(Transaction)
        .filter(Transaction.scenario_id == "structuring-ring")
        .count()
        == 6
    )

    second = load_scenario(db, "structuring-ring", reset=True)
    assert second["reset"]["wallets"] == 6
    assert second["reset"]["transactions"] == 6
    assert second["created_wallets"] == 6
    assert second["created_transactions"] == 6
    assert (
        db.query(Transaction)
        .filter(Transaction.scenario_id == "structuring-ring")
        .count()
        == 6
    )
