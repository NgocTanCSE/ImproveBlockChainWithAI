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

"""Load deterministic synthetic scenarios into PostgreSQL.

Scenarios are fixture data for accuracy, clustering and Anvil tests — never
production evidence. The loader validates every address/value/hash before it
writes anything and stamps rows with `scenario_id` so a rerun can reset only
that scenario.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.database import ensure_schema
from app.models.models import Alert, BlockedTransfer, Transaction, Wallet

SCENARIOS_DIR = Path(
    os.getenv(
        "SCENARIOS_DIR",
        str(Path(__file__).resolve().parents[2] / "scenarios"),
    )
)
SCENARIO_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
ADDRESS_RE = re.compile(r"^0x[a-f0-9]{40}$")
TX_RE = re.compile(r"^0x[a-f0-9]{64}$")
WEI = Decimal(10**18)


class ScenarioError(ValueError):
    """Invalid scenario file or unknown scenario."""


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _parse_timestamp(raw: Optional[str], index: int) -> datetime:
    if not raw:
        return datetime.now(timezone.utc)
    try:
        value = raw.replace("Z", "+00:00")
        stamp = datetime.fromisoformat(value)
    except ValueError as error:
        raise ScenarioError(f"transaction[{index}] invalid timestamp: {raw}") from error
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp


def _tx_hash(scenario_id: str, tx: Dict[str, Any], index: int) -> str:
    explicit = str(tx.get("tx_hash") or "").lower()
    if explicit:
        if not TX_RE.match(explicit):
            raise ScenarioError(f"transaction[{index}] tx_hash must be 0x + 64 hex")
        return explicit
    material = _canonical(
        {
            "scenario": scenario_id,
            "index": index,
            "from": tx["from"],
            "to": tx["to"],
            "value_eth": tx["value_eth"],
            "timestamp": tx.get("timestamp"),
        }
    )
    return "0x" + hashlib.sha256(material.encode("utf-8")).hexdigest()


def _normalize_scenario(data: Dict[str, Any]) -> Dict[str, Any]:
    scenario_id = str(data.get("id") or "")
    if not SCENARIO_RE.match(scenario_id):
        raise ScenarioError("scenario id must be lowercase letters/digits/hyphen")

    wallets = data.get("wallets")
    transactions = data.get("transactions")
    expected = data.get("expected")
    if not isinstance(wallets, list) or not wallets:
        raise ScenarioError("scenario.wallets must be a non-empty list")
    if not isinstance(transactions, list) or not transactions:
        raise ScenarioError("scenario.transactions must be a non-empty list")
    if not isinstance(expected, dict):
        raise ScenarioError("scenario.expected must be an object")

    wallet_map: Dict[str, Dict[str, Any]] = {}
    for index, raw in enumerate(wallets):
        address = str(raw.get("address") or "").lower()
        if not ADDRESS_RE.match(address):
            raise ScenarioError(f"wallet[{index}] invalid address")
        if address in wallet_map:
            raise ScenarioError(f"wallet[{index}] duplicate address")
        wallet_map[address] = {**raw, "address": address}

    seen_hashes: set[str] = set()
    normalized_txs: List[Dict[str, Any]] = []
    for index, raw in enumerate(transactions):
        source = str(raw.get("from") or "").lower()
        target = str(raw.get("to") or "").lower()
        if not ADDRESS_RE.match(source) or not ADDRESS_RE.match(target):
            raise ScenarioError(f"transaction[{index}] invalid from/to address")
        if source not in wallet_map or target not in wallet_map:
            raise ScenarioError(
                f"transaction[{index}] from/to must exist in scenario.wallets"
            )
        try:
            value_eth = float(raw.get("value_eth"))
        except (TypeError, ValueError) as error:
            raise ScenarioError(f"transaction[{index}] invalid value_eth") from error
        if value_eth <= 0:
            raise ScenarioError(f"transaction[{index}] value_eth must be > 0")
        tx_hash = _tx_hash(scenario_id, {**raw, "from": source, "to": target}, index)
        if tx_hash in seen_hashes:
            raise ScenarioError(f"transaction[{index}] duplicate tx_hash")
        seen_hashes.add(tx_hash)
        normalized_txs.append(
            {
                **raw,
                "from": source,
                "to": target,
                "value_eth": value_eth,
                "tx_hash": tx_hash,
                "timestamp": _parse_timestamp(raw.get("timestamp"), index),
            }
        )

    def address_list(key: str) -> List[str]:
        values = expected.get(key) or []
        if not isinstance(values, list):
            raise ScenarioError(f"expected.{key} must be a list")
        result = [str(value).lower() for value in values]
        for address in result:
            if not ADDRESS_RE.match(address) or address not in wallet_map:
                raise ScenarioError(f"expected.{key} contains unknown address {address}")
        return result

    clusters = expected.get("clusters") or []
    cycles = expected.get("cycles") or []
    if not isinstance(clusters, list) or not isinstance(cycles, list):
        raise ScenarioError("expected.clusters/cycles must be lists")
    normalized_clusters = []
    for cluster in clusters:
        values = [str(value).lower() for value in cluster]
        if not values:
            raise ScenarioError("expected.clusters contains an empty cluster")
        for address in values:
            if address not in wallet_map:
                raise ScenarioError(f"expected.clusters unknown address {address}")
        normalized_clusters.append(values)
    normalized_cycles = []
    for cycle in cycles:
        values = [str(value).lower() for value in cycle]
        if len(values) < 2:
            raise ScenarioError("expected.cycles needs at least two addresses")
        for address in values:
            if address not in wallet_map:
                raise ScenarioError(f"expected.cycles unknown address {address}")
        normalized_cycles.append(values)

    return {
        "id": scenario_id,
        "description": str(data.get("description") or ""),
        "wallets": list(wallet_map.values()),
        "transactions": normalized_txs,
        "expected": {
            "risky_wallets": address_list("risky_wallets"),
            "clusters": normalized_clusters,
            "cycles": normalized_cycles,
            "hubs": address_list("hubs"),
        },
    }


def get_scenario(scenario_id: str) -> Dict[str, Any]:
    if not SCENARIO_RE.match(scenario_id):
        raise ScenarioError("invalid scenario id")
    path = SCENARIOS_DIR / f"{scenario_id}.json"
    if not path.is_file():
        raise ScenarioError(f"scenario not found: {scenario_id}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ScenarioError(f"cannot read {path}: {error}") from error
    scenario = _normalize_scenario(raw)
    if scenario["id"] != scenario_id:
        raise ScenarioError(
            f"file {path.name} declares id {scenario['id']!r}, expected {scenario_id!r}"
        )
    return scenario


def list_scenarios() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    if not SCENARIOS_DIR.is_dir():
        return items
    for path in sorted(SCENARIOS_DIR.glob("*.json")):
        try:
            scenario = get_scenario(path.stem)
        except ScenarioError:
            continue
        items.append(
            {
                "id": scenario["id"],
                "description": scenario["description"],
                "wallet_count": len(scenario["wallets"]),
                "transaction_count": len(scenario["transactions"]),
                "risky_wallet_count": len(scenario["expected"]["risky_wallets"]),
                "cluster_count": len(scenario["expected"]["clusters"]),
                "cycle_count": len(scenario["expected"]["cycles"]),
            }
        )
    return items


def reset_scenario(session: Session, scenario_id: str) -> Dict[str, int]:
    """Delete only rows owned by one scenario, children before parents."""
    wallets = (
        session.query(Wallet).filter(Wallet.scenario_id == scenario_id).all()
    )
    addresses = [wallet.address for wallet in wallets]
    alerts = 0
    blocked = 0
    if addresses:
        alerts = (
            session.query(Alert)
            .filter(Alert.wallet_address.in_(addresses))
            .delete(synchronize_session=False)
        )
        blocked = (
            session.query(BlockedTransfer)
            .filter(
                (BlockedTransfer.sender_address.in_(addresses))
                | (BlockedTransfer.receiver_address.in_(addresses))
            )
            .delete(synchronize_session=False)
        )
    transactions = (
        session.query(Transaction)
        .filter(Transaction.scenario_id == scenario_id)
        .delete(synchronize_session=False)
    )
    deleted_wallets = (
        session.query(Wallet)
        .filter(Wallet.scenario_id == scenario_id)
        .delete(synchronize_session=False)
    )
    session.commit()
    return {
        "transactions": int(transactions or 0),
        "wallets": int(deleted_wallets or 0),
        "alerts": int(alerts or 0),
        "blocked_transfers": int(blocked or 0),
    }


def load_scenario(
    session: Session,
    scenario_id: str,
    *,
    reset: bool = True,
) -> Dict[str, Any]:
    scenario = get_scenario(scenario_id)
    ensure_schema()
    reset_counts = (
        reset_scenario(session, scenario_id)
        if reset
        else {"transactions": 0, "wallets": 0, "alerts": 0, "blocked_transfers": 0}
    )

    created_wallets = 0
    updated_wallets = 0
    for raw in scenario["wallets"]:
        wallet = (
            session.query(Wallet)
            .filter(Wallet.address == raw["address"])
            .one_or_none()
        )
        if wallet is None:
            wallet = Wallet(address=raw["address"], scenario_id=scenario["id"])
            session.add(wallet)
            created_wallets += 1
        else:
            updated_wallets += 1
        wallet.scenario_id = scenario["id"]
        wallet.label = raw.get("label") or wallet.label
        wallet.entity_type = raw.get("entity_type") or wallet.entity_type or "Unknown"
        wallet.risk_score = float(raw.get("risk_score") or 0.0)
        wallet.intel_risk_score = float(raw.get("risk_score") or 0.0)
        wallet.risk_category = raw.get("risk_category")
        wallet.account_status = raw.get("account_status") or "active"
        wallet.is_blacklisted = bool(raw.get("is_blacklisted"))
        wallet.chain_id = raw.get("chain_id") or "ethereum"
    session.flush()

    existing_hashes = {
        row.tx_hash
        for row in session.query(Transaction.tx_hash)
        .filter(Transaction.tx_hash.in_([tx["tx_hash"] for tx in scenario["transactions"]]))
        .all()
    }
    created_transactions = 0
    skipped_transactions = 0
    for tx in scenario["transactions"]:
        if tx["tx_hash"] in existing_hashes:
            skipped_transactions += 1
            continue
        session.add(
            Transaction(
                tx_hash=tx["tx_hash"],
                from_address=tx["from"],
                to_address=tx["to"],
                value=int(Decimal(str(tx["value_eth"])) * WEI),
                timestamp=tx["timestamp"],
                status=1,
                chain_id=tx.get("chain_id") or "ethereum",
                scenario_id=scenario["id"],
                case_status="PENDING",
            )
        )
        created_transactions += 1
    session.commit()

    # Recompute wallet aggregates from the scenario's persisted transactions so
    # the fixture manager and UI see truthful totals after a reload.
    addresses = [wallet["address"] for wallet in scenario["wallets"]]
    rows = (
        session.query(Transaction)
        .filter(
            Transaction.scenario_id == scenario["id"],
            (Transaction.from_address.in_(addresses))
            | (Transaction.to_address.in_(addresses)),
        )
        .all()
    )
    totals = {address: {"count": 0, "sent": 0, "received": 0} for address in addresses}
    for row in rows:
        source = (row.from_address or "").lower()
        target = (row.to_address or "").lower()
        if source in totals:
            totals[source]["count"] += 1
            totals[source]["sent"] += int(row.value or 0)
        if target in totals:
            totals[target]["count"] += 1
            totals[target]["received"] += int(row.value or 0)
    for wallet in session.query(Wallet).filter(Wallet.scenario_id == scenario["id"]).all():
        aggregate = totals.get(wallet.address, {"count": 0, "sent": 0, "received": 0})
        wallet.total_transactions = aggregate["count"]
        wallet.total_value_sent = aggregate["sent"]
        wallet.total_value_received = aggregate["received"]
        wallet.last_activity_at = max(
            (row.timestamp for row in rows if row.timestamp), default=None
        )
    session.commit()

    return {
        "scenario": scenario,
        "reset": reset_counts,
        "created_wallets": created_wallets,
        "updated_wallets": updated_wallets,
        "created_transactions": created_transactions,
        "skipped_transactions": skipped_transactions,
    }
