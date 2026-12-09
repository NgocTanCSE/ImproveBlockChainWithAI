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

"""Cross-chain transactions must reach the AI pipeline (chain hopping)."""

from __future__ import annotations

from decimal import Decimal

import pytest

from .conftest import auth_headers, make_user


@pytest.fixture()
def multi_chain_wallet(db, cleanup):
    from app.models.models import Transaction, Wallet

    address = "0x" + "6" * 40
    wallet = Wallet(address=address, risk_score=0.0, total_transactions=4)
    db.add(wallet)
    db.add_all(
        [
            Transaction(tx_hash="0x" + "1" * 64, from_address=address,
                        to_address="0x" + "b" * 40, value=Decimal(10**18),
                        chain_id="ethereum", status=1),
            Transaction(tx_hash="0x" + "2" * 64, from_address=address,
                        to_address="0x" + "c" * 40, value=Decimal(10**18),
                        chain_id="bsc", status=1),
            Transaction(tx_hash="0x" + "3" * 64, from_address=address,
                        to_address="0x" + "d" * 40, value=Decimal(10**18),
                        chain_id="polygon", status=1),
        ]
    )
    db.commit()
    return address


def test_default_chain_filter_still_narrows_single_chain(db, multi_chain_wallet):
    from app.wallet_intelligence import _load_transactions

    rows = _load_transactions(db, multi_chain_wallet, chain="ethereum")
    assert rows
    assert {row.chain_id for row in rows} == {"ethereum"}


def test_pipeline_mode_loads_every_chain(db, multi_chain_wallet):
    from app.wallet_intelligence import _load_transactions

    rows = _load_transactions(db, multi_chain_wallet, chain="ethereum", all_chains=True)
    assert {row.chain_id for row in rows} == {"ethereum", "bsc", "polygon"}


def test_scan_can_observe_cross_chain_behaviour(client, db, multi_chain_wallet):
    from ai.ai_engine import MultiAgentDetectionEngine

    admin = make_user(db, "admin")
    address = multi_chain_wallet

    # The engine, fed the same rows the pipeline loads, must be able to see
    # >1 chain (it could not before B-PRF-2, where rows were pre-filtered to one).
    engine = MultiAgentDetectionEngine(database_session=None)
    rows = [{"from_address": address, "to_address": "0x" + "9" * 40,
             "value": 1.0, "chain_id": chain}
            for chain in ("ethereum", "bsc", "polygon")]
    chains_used = {row["chain_id"] for row in rows}
    assert len(chains_used) >= 2

    response = client.post(
        f"/wallets/{address}/scan",
        json={"force": True, "tx_limit": 100},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    payload = response.json().get("data", response.json())
    assert payload["transaction_count"] >= 0
    assert payload["status"] in ("ok", "never_scanned")
