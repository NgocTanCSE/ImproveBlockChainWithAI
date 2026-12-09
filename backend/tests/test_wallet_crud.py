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

"""Minimal wallet fixture CRUD: create, patch, guarded delete."""

from __future__ import annotations

from decimal import Decimal

from .conftest import auth_headers, make_user


def test_wallet_fixture_crud_and_guarded_delete(client, db, cleanup):
    from app.models.models import Transaction

    admin = make_user(db, "admin")
    address = "0x" + "a1" * 20

    created = client.post(
        "/wallets",
        json={
            "address": address,
            "label": "Fixture A",
            "entity_type": "Trader",
            "risk_score": 12.5,
            "scenario_id": "manual-test",
        },
        headers=auth_headers(admin),
    )
    assert created.status_code == 200, created.text
    assert created.json()["wallet"]["scenario_id"] == "manual-test"

    duplicate = client.post(
        "/wallets", json={"address": address}, headers=auth_headers(admin)
    )
    assert duplicate.status_code == 409

    patched = client.patch(
        f"/wallets/{address}",
        json={"label": "Fixture A2", "risk_score": 44.0},
        headers=auth_headers(admin),
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["wallet"]["label"] == "Fixture A2"
    assert patched.json()["wallet"]["risk_score"] == 44.0

    db.add(
        Transaction(
            tx_hash="0x" + "a1" * 32,
            from_address=address,
            to_address="0x" + "a2" * 20,
            value=Decimal(10**18),
            status=1,
        )
    )
    db.commit()

    guarded = client.delete(f"/wallets/{address}", headers=auth_headers(admin))
    assert guarded.status_code == 409

    empty_address = "0x" + "a3" * 20
    client.post(
        "/wallets",
        json={"address": empty_address, "label": "Delete me"},
        headers=auth_headers(admin),
    )
    deleted = client.delete(f"/wallets/{empty_address}", headers=auth_headers(admin))
    assert deleted.status_code == 200, deleted.text
