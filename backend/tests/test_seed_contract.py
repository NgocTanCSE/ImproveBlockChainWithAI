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

"""Seed/test-fixture contracts: addresses must be real 40-hex values and
auto-fix must never manufacture rows to make integrity checks pass."""

from __future__ import annotations

import re
import uuid
from pathlib import Path

import pytest
from fastapi import HTTPException

from .conftest import auth_headers, make_user

ADDRESS_RE = re.compile(r"^0x[a-f0-9]{40}$")
FIXTURE_WALLET_RS = (
    Path(__file__).resolve().parents[2]
    / "web"
    / "ui"
    / "src"
    / "components"
    / "wallet"
    / "fixture.rs"
)


def test_fixture_wallet_address_is_40_hex():
    if not FIXTURE_WALLET_RS.exists():
        pytest.skip("web source is not part of the runtime image")
    text = FIXTURE_WALLET_RS.read_text(encoding="utf-8")
    match = re.search(r'FIXTURE_WALLET_ADDRESS: &str = "(0x[0-9a-fA-F]+)"', text)
    assert match, "FIXTURE_WALLET_ADDRESS constant not found"
    assert ADDRESS_RE.match(match.group(1).lower()), match.group(1)


def test_validator_accepts_40_hex_and_rejects_off_by_one(app_module):
    validate = app_module._validate_ethereum_address

    valid = "0x" + "a" * 40
    assert validate(valid.upper()) == valid
    with pytest.raises(HTTPException) as short:
        validate("0x" + "a" * 39)
    assert short.value.status_code == 400
    with pytest.raises(HTTPException) as long:
        validate("0x" + "a" * 41)
    assert long.value.status_code == 400


def test_legacy_short_addresses_are_padded_in_place(client, db):
    from app.core.database import engine, normalize_legacy_addresses
    from app.models.models import Wallet

    short = "0x" + uuid.uuid4().hex[:32]
    wallet = Wallet(address=short, account_status="active", risk_score=0.0)
    db.add(wallet)
    db.commit()

    with engine.begin() as connection:
        updated = normalize_legacy_addresses(connection)

    db.expire_all()
    assert updated >= 1
    assert db.query(Wallet).filter(Wallet.address == short).count() == 0
    padded = db.query(Wallet).filter(Wallet.address == short + "0" * 8).one()
    assert ADDRESS_RE.match(padded.address)

    db.delete(padded)
    db.commit()


def test_auto_fix_never_invents_seed_rows(client, db):
    from app.models.models import FeatureStoreConfig, ModelRegistry, NodeEndpoint

    admin = make_user(db, "admin")
    before = (
        db.query(FeatureStoreConfig).count(),
        db.query(ModelRegistry).count(),
        db.query(NodeEndpoint).count(),
    )

    response = client.post(
        "/ops/system/data-integrity/auto-fix", headers=auth_headers(admin)
    )
    assert response.status_code == 200
    assert response.json().get("ok") is True

    db.expire_all()
    after = (
        db.query(FeatureStoreConfig).count(),
        db.query(ModelRegistry).count(),
        db.query(NodeEndpoint).count(),
    )
    assert after == before
