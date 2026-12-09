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

"""Capability-coverage reports the UI shows next to the data-integrity checks.

Three things are measured separately on purpose, because lumping them together
is how an evidence layer starts looking like a KYT product:

* **Entity attribution** — how many wallets actually carry an owner label, and
  where those labels came from. Today the only source is the synthetic seed, so
  the report says ``licensed_source: null`` and ``production_ready: false``.
* **Sanctions ingestion** — what is in the local blacklist table, which sources
  wrote it, and whether a sanctions feed is configured at all. It is not, so the
  report says so instead of implying OFAC/EU/UN sync.
* **Ingestion lag** — chain head vs. the newest indexed block, plus the
  pipeline's own processing latency. This is deliberately *not* scan latency.

Nothing here fabricates a number: a missing measurement is reported as ``None``.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.models import Blacklist, Transaction, Wallet

# The seed writes this string into `blacklist.source`; it is a fixture label, not
# a feed subscription. Anything equal to it is reported as fixture data.
FIXTURE_SOURCE_MARKERS = (
    "ofac / chain sentinel intelligence",
    "anti-phishing feed",
)

CHECKPOINT_FILE = os.getenv("INGESTION_CHECKPOINT_FILE", "/data/anvil_last_block.txt")


def _iso(value: Optional[datetime]) -> Optional[str]:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _pct(part: int, total: int) -> float:
    return round(part / total * 100.0, 2) if total else 0.0


def entity_attribution_report(session: Session) -> Dict[str, Any]:
    """Owner-label coverage. Unknown / blank labels count as unattributed."""
    total = session.query(func.count(Wallet.id)).scalar() or 0
    unknown = (
        session.query(func.count(Wallet.id))
        .filter(
            (Wallet.entity_type.is_(None))
            | (func.trim(Wallet.entity_type) == "")
            | (Wallet.entity_type == "Unknown")
        )
        .scalar()
        or 0
    )
    rows = (
        session.query(Wallet.entity_type, func.count(Wallet.id))
        .group_by(Wallet.entity_type)
        .order_by(func.count(Wallet.id).desc())
        .limit(12)
        .all()
    )
    labeled = max(0, total - unknown)
    by_type = [
        {"entity_type": entity_type or "Unknown", "wallets": int(count)}
        for entity_type, count in rows
    ]
    return {
        "total_wallets": int(total),
        "labeled_wallets": int(labeled),
        "unknown_wallets": int(unknown),
        "coverage_pct": _pct(labeled, total),
        "by_entity_type": by_type,
        "source": {
            "kind": "fixture",
            "licensed_source": None,
            "note": (
                "Labels come from the synthetic seed only; no licensed "
                "attribution provider is configured."
            ),
        },
        # A label that exists is not a label that is defensible. This stays false
        # until a licensed attribution source is wired in.
        "production_ready": False,
    }


def sanctions_ingestion_report(session: Session) -> Dict[str, Any]:
    """What the local blacklist holds and whether a sanctions feed exists."""
    total = session.query(func.count(Blacklist.id)).scalar() or 0
    active = (
        session.query(func.count(Blacklist.id))
        .filter(Blacklist.is_active.is_(True))
        .scalar()
        or 0
    )
    rows = (
        session.query(
            Blacklist.source,
            Blacklist.category,
            func.count(Blacklist.id),
            func.max(Blacklist.reported_at),
        )
        .group_by(Blacklist.source, Blacklist.category)
        .order_by(func.count(Blacklist.id).desc())
        .all()
    )
    sources: List[Dict[str, Any]] = []
    fixture_entries = 0
    for source, category, count, latest in rows:
        is_fixture = (source or "").strip().lower() in FIXTURE_SOURCE_MARKERS
        if is_fixture:
            fixture_entries += int(count)
        sources.append(
            {
                "source": source or "unattributed",
                "category": category or "uncategorised",
                "entries": int(count),
                "latest_reported_at": _iso(latest),
                "kind": "fixture" if is_fixture else "unknown",
            }
        )
    return {
        "total_entries": int(total),
        "active_entries": int(active),
        "fixture_entries": int(fixture_entries),
        "sources": sources,
        # No scheduler, no provider client, no snapshot store: a screen against
        # this table must not be presented as sanctions screening.
        "feed": {
            "configured": False,
            "provider": None,
            "lists": [],
            "last_sync_at": None,
            "freshness_hours": None,
            "note": (
                "No OFAC/EU/UN feed is ingested. The blacklist table is fixture "
                "data written by the seed script."
            ),
        },
        "production_ready": False,
    }


def _pipeline_percentile(values: List[float], fraction: float) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(fraction * len(ordered)) - 1))
    return round(ordered[index], 2)


def _rpc_chain_head() -> Dict[str, Any]:
    """Best-effort chain head. Unreachable node is a reported state, not an error."""
    urls = [
        os.getenv("BLOCKCHAIN_RPC_URL") or "",
        os.getenv("LOCAL_RPC_URL") or "http://127.0.0.1:8545",
    ]
    try:
        import requests
    except Exception:  # pragma: no cover - requests is a hard dependency
        return {"reachable": False, "block": None, "block_at": None, "error": "requests unavailable"}

    for url in [item for item in urls if item]:
        try:
            response = requests.post(
                url,
                json={"jsonrpc": "2.0", "method": "eth_blockNumber", "params": [], "id": 1},
                timeout=2,
            )
            if response.status_code != 200:
                continue
            block_hex = (response.json() or {}).get("result")
            if not block_hex:
                continue
            block = int(block_hex, 16)
            block_at = None
            try:
                detail = requests.post(
                    url,
                    json={
                        "jsonrpc": "2.0",
                        "method": "eth_getBlockByNumber",
                        "params": [block_hex, False],
                        "id": 2,
                    },
                    timeout=2,
                )
                timestamp_hex = ((detail.json() or {}).get("result") or {}).get("timestamp")
                if timestamp_hex:
                    block_at = datetime.fromtimestamp(int(timestamp_hex, 16), tz=timezone.utc)
            except Exception:
                block_at = None
            return {"reachable": True, "block": block, "block_at": block_at, "error": None}
        except Exception:
            continue
    return {"reachable": False, "block": None, "block_at": None, "error": "no reachable RPC"}


def _checkpoint_block() -> Optional[int]:
    try:
        with open(CHECKPOINT_FILE, "r", encoding="utf-8") as handle:
            return int(handle.read().strip())
    except Exception:
        return None


def _block_timestamp(block: int) -> Optional[datetime]:
    """Timestamp of `block` from the node, or None when it cannot be read."""
    urls = [
        os.getenv("BLOCKCHAIN_RPC_URL") or "",
        os.getenv("LOCAL_RPC_URL") or "http://127.0.0.1:8545",
    ]
    try:
        import requests
    except Exception:  # pragma: no cover
        return None
    for url in [item for item in urls if item]:
        try:
            response = requests.post(
                url,
                json={
                    "jsonrpc": "2.0",
                    "method": "eth_getBlockByNumber",
                    "params": [hex(block), False],
                    "id": 3,
                },
                timeout=2,
            )
            if response.status_code != 200:
                continue
            timestamp_hex = ((response.json() or {}).get("result") or {}).get("timestamp")
            if timestamp_hex:
                return datetime.fromtimestamp(int(timestamp_hex, 16), tz=timezone.utc)
        except Exception:
            continue
    return None


def ingestion_lag_report(session: Session, *, limit: int = 200) -> Dict[str, Any]:
    """Chain-follow lag, reported apart from pipeline processing latency.

    The ingester's checkpoint file is the authoritative cursor: it is exactly the
    block the worker has finished indexing. Transactions cannot be used for this,
    because fixture rows carry block numbers from their own generator (the load
    test seeds block 18,000,000+), which would make the index look caught up — or
    ahead of the chain — for a reason unrelated to ingestion. When no checkpoint
    exists, the newest non-fixture block below the chain head is used instead, so
    the fallback can never report a cursor ahead of the chain.
    """
    head = _rpc_chain_head()
    checkpoint = _checkpoint_block()

    indexed_block, indexed_at = (
        session.query(func.max(Transaction.block_number), func.max(Transaction.timestamp))
        .filter(Transaction.scenario_id.is_(None))
        .filter(Transaction.block_number <= (head["block"] if head["block"] is not None else 0))
        .one()
    )
    indexed_block = int(indexed_block) if indexed_block is not None else None

    # The checkpoint is the real cursor; the max indexed block is a sanity floor.
    cursor = checkpoint if checkpoint is not None else indexed_block
    source = "checkpoint" if checkpoint is not None else ("transactions" if indexed_block else None)

    lag_blocks = None
    lag_seconds = None
    comparable = True
    note = None

    if head["block"] is None:
        note = "Chain head unavailable; reporting the indexed cursor only."
    elif cursor is None:
        note = "No ingestion checkpoint or indexed rows yet."
    elif cursor > int(head["block"]):
        # A stale checkpoint from another chain/run: the numbers describe
        # different windows, so a lag calculation would be fiction.
        comparable = False
        note = (
            "Ingestion cursor is above the node's chain head; the checkpoint and "
            "this chain do not describe the same window, so lag is not comparable."
        )
    else:
        lag_blocks = int(head["block"]) - cursor
        # Block time is the honest clock for chain-follow lag: head timestamp
        # minus the cursor block's timestamp. Unavailable => reported as None.
        cursor_at = _block_timestamp(cursor)
        head_at = head["block_at"]
        if cursor_at is not None and head_at is not None:
            if head_at.tzinfo is None:
                head_at = head_at.replace(tzinfo=timezone.utc)
            lag_seconds = round(max(0.0, (head_at - cursor_at).total_seconds()), 2)

    from app.models.models import PipelineMetric

    # Only block-ingestion samples: the scanner also writes PipelineMetric rows
    # (with no block number) for its own wallet-fetch timing. Averaging those in
    # would report a mix of two unrelated measurements.
    samples = (
        session.query(PipelineMetric)
        .filter(PipelineMetric.block_number.isnot(None))
        .order_by(PipelineMetric.inserted_at.desc())
        .limit(limit)
        .all()
    )
    ingest_values = [
        float(item.ingestion_latency_ms) for item in samples if item.ingestion_latency_ms is not None
    ]
    decode_values = [
        float(item.decode_latency_ms) for item in samples if item.decode_latency_ms is not None
    ]
    latest_sample_at = _iso(samples[0].inserted_at) if samples else None

    return {
        "chain": "ethereum",
        "chain_reachable": bool(head["reachable"]),
        "chain_error": head["error"],
        "chain_head_block": head["block"],
        "chain_head_at": _iso(head["block_at"]),
        "indexed_head_block": cursor,
        "indexed_head_at": _iso(indexed_at),
        "checkpoint_block": checkpoint,
        "cursor_source": source,
        "lag_blocks": lag_blocks,
        "lag_seconds": lag_seconds,
        "comparable": comparable,
        "note": note,
        "processing": {
            "samples": len(samples),
            "ingest_p50_ms": _pipeline_percentile(ingest_values, 0.50),
            "ingest_p95_ms": _pipeline_percentile(ingest_values, 0.95),
            "decode_p50_ms": _pipeline_percentile(decode_values, 0.50),
            "decode_p95_ms": _pipeline_percentile(decode_values, 0.95),
            "latest_sample_at": latest_sample_at,
        },
        # Lag is a measurement, not a pass/fail gate; thresholds live in the
        # ingest SLO endpoint.
        "verdict": (
            "NOT_COMPARABLE"
            if not comparable
            else "UNMEASURED"
            if lag_blocks is None
            else ("CAUGHT_UP" if lag_blocks == 0 else "BEHIND")
        ),
    }
