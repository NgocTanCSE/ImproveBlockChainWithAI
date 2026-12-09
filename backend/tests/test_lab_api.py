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

"""Lab fixture endpoints seed and reset a scenario without touching prod rows."""

from __future__ import annotations

from .conftest import auth_headers, make_user


def test_lab_list_load_and_reset(client, db, cleanup):
    from app.models.models import Transaction, Wallet

    admin = make_user(db, "admin")
    listing = client.get("/ops/lab/scenarios", headers=auth_headers(admin))
    assert listing.status_code == 200, listing.text
    assert listing.json()["data"]["count"] >= 4

    load = client.post(
        "/ops/lab/scenarios/structuring-ring/load?reset=true",
        headers=auth_headers(admin),
    )
    assert load.status_code == 200, load.text
    result = load.json()["data"]
    assert result["scenario_id"] == "structuring-ring"
    assert result["created_wallets"] == 6
    assert result["created_transactions"] == 6
    assert db.query(Wallet).filter(Wallet.scenario_id == "structuring-ring").count() == 6
    assert (
        db.query(Transaction)
        .filter(Transaction.scenario_id == "structuring-ring")
        .count()
        == 6
    )

    reset = client.post(
        "/ops/lab/scenarios/structuring-ring/reset",
        headers=auth_headers(admin),
    )
    assert reset.status_code == 200, reset.text
    assert reset.json()["data"]["wallets"] == 6
    assert db.query(Wallet).filter(Wallet.scenario_id == "structuring-ring").count() == 0
