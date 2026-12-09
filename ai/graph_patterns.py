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

"""Graph-pattern detection shared by the scan engine and the deep-scan view.

Every scan only receives the transactions that touch one wallet. That is enough
for per-wallet heuristics, but money-laundering typologies are *relational*:

* structuring is many distinct senders paying one recipient near-identical
  amounts in a short window;
* a mixer gateway is fan-in followed by one concentrated outbound;
* wash trading is a value-preserving cycle;
* layering is a wallet that receives from a flagged hub and immediately
  forwards the funds.

Passing only the target's own rows made every one of these invisible: each
smurf saw a single payment, each ring member saw one leg. The scan pipeline now
loads a bounded one-hop neighbourhood and these pure functions evaluate it. No
database or model dependency, so they are directly unit-testable.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

import numpy as np

WEI_PER_ETH = 10**18
# 1e12 wei = 1e-6 ETH. Below this a "value" is dust regardless of unit.
DUST_WEI = 10**12
DUST_ETH = DUST_WEI / WEI_PER_ETH
# Burn/zero addresses receive by design; they must never be treated as a
# suspicious hub whose downstream wallets inherit risk.
BURN_ADDRESSES = {
    "0x0000000000000000000000000000000000000000",
    "0x000000000000000000000000000000000000dead",
}


def parse_timestamp(value: Any) -> Optional[datetime]:
    """Best-effort aware UTC datetime. Returns ``None`` when unparseable."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, (int, float)):
        ts = float(value)
        if ts > 1e12:  # milliseconds since epoch
            ts /= 1000.0
        try:
            dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    elif isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def value_wei(tx: Dict[str, Any]) -> float:
    """Transaction value in wei, using an explicit unit when the caller knows it.

    DB rows must pass ``value_wei``; fixtures may pass ``value_eth``. A bare
    ``value`` keeps the historical inference (int => wei, large float => wei,
    small float => ETH) for legacy callers, but the scan pipeline no longer
    relies on it, so dust can never be read as 500 ETH.
    """
    if tx.get("value_wei") is not None:
        return _num(tx.get("value_wei"))
    if tx.get("value_eth") is not None:
        return _num(tx.get("value_eth")) * WEI_PER_ETH
    value = tx.get("value", 0)
    numeric = _num(value)
    if isinstance(value, int) and not isinstance(value, bool):
        return numeric
    if numeric >= DUST_WEI:
        return numeric
    return numeric * WEI_PER_ETH


def value_eth(tx: Dict[str, Any]) -> float:
    return value_wei(tx) / WEI_PER_ETH


def _num(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if hasattr(value, "item"):
        try:
            return float(value.item())
        except (TypeError, ValueError):
            return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def short_address(address: Optional[str]) -> str:
    if not address:
        return ""
    if len(address) <= 14:
        return address
    return f"{address[:8]}...{address[-6:]}"


def _address(tx: Dict[str, Any], key: str) -> str:
    return str(tx.get(key) or "").strip().lower()


def aggregate_edges(
    transactions: Optional[Iterable[Dict[str, Any]]],
) -> Dict[Tuple[str, str], Dict[str, Any]]:
    """Collapse transfers into directed edges with time and ETH totals."""
    edges: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for tx in transactions or []:
        source = _address(tx, "from_address")
        target = _address(tx, "to_address")
        if not source or not target or source == target:
            continue
        timestamp = parse_timestamp(tx.get("timestamp"))
        if timestamp is None:
            continue
        amount = value_eth(tx)
        if amount <= 0:
            continue
        record = edges.setdefault(
            (source, target),
            {"first": timestamp, "last": timestamp, "total_eth": 0.0, "count": 0},
        )
        if timestamp < record["first"]:
            record["first"] = timestamp
        if timestamp > record["last"]:
            record["last"] = timestamp
        record["total_eth"] += amount
        record["count"] += 1
    for record in edges.values():
        record["avg_eth"] = record["total_eth"] / record["count"]
    return edges


def repeated_sends(
    outgoing: Optional[Iterable[Dict[str, Any]]],
    *,
    window_minutes: int = 60,
    min_count: int = 5,
    max_cv: float = 0.15,
    min_eth: float = 0.05,
) -> Dict[str, Dict[str, Any]]:
    """Repeated near-identical payments from one wallet to one recipient.

    This is the classic smurf *outbound* leg: the same sender breaking a sum into
    several similar payments to the same destination inside a short window.
    """
    by_recipient: Dict[str, List[Tuple[datetime, float]]] = defaultdict(list)
    for tx in outgoing or []:
        recipient = _address(tx, "to_address")
        timestamp = parse_timestamp(tx.get("timestamp"))
        amount = value_eth(tx)
        if not recipient or timestamp is None or amount <= 0:
            continue
        by_recipient[recipient].append((timestamp, amount))

    window = timedelta(minutes=window_minutes)
    results: Dict[str, Dict[str, Any]] = {}
    for recipient, payments in by_recipient.items():
        payments.sort(key=lambda item: item[0])
        for start in range(len(payments) - min_count + 1):
            in_window = [
                payment
                for payment in payments[start:]
                if payment[0] - payments[start][0] <= window
            ][:min_count]
            if len(in_window) < min_count:
                continue
            amounts = [amount for _, amount in in_window]
            if sum(amounts) < min_eth:
                continue
            mean = float(np.mean(amounts))
            if mean <= 0:
                continue
            cv = float(np.std(amounts)) / mean
            if cv <= max_cv:
                results[recipient] = {
                    "count": len(amounts),
                    "cv": round(cv, 4),
                    "total_eth": round(sum(amounts), 8),
                    "amounts": [round(amount, 8) for amount in amounts],
                }
                break
    return results


def fan_in_structuring(
    transactions: Optional[Iterable[Dict[str, Any]]],
    *,
    window_minutes: int = 60,
    min_senders: int = 4,
    max_cv: float = 0.15,
    min_eth: float = 0.05,
) -> Dict[str, Dict[str, Any]]:
    """Many distinct senders paying one recipient near-identical amounts.

    A payroll run fans *out* to different recipients with one payer, so it does
    not match: the filter needs several distinct senders into the same wallet.
    """
    incoming: Dict[str, List[Tuple[datetime, str, float]]] = defaultdict(list)
    for tx in transactions or []:
        source = _address(tx, "from_address")
        target = _address(tx, "to_address")
        timestamp = parse_timestamp(tx.get("timestamp"))
        amount = value_eth(tx)
        if not source or not target or source == target or timestamp is None:
            continue
        if amount <= 0:
            continue
        incoming[target].append((timestamp, source, amount))

    window = timedelta(minutes=window_minutes)
    results: Dict[str, Dict[str, Any]] = {}
    for recipient, payments in incoming.items():
        payments.sort(key=lambda item: item[0])
        for start in range(len(payments)):
            in_window = [
                payment
                for payment in payments[start:]
                if payment[0] - payments[start][0] <= window
            ]
            # One payment per sender: a single wallet paying repeatedly is the
            # repeated-send pattern, not a fan-in.
            per_sender: Dict[str, Tuple[float, datetime]] = {}
            for timestamp, sender, amount in in_window:
                current = per_sender.get(sender)
                if current is None or amount > current[0]:
                    per_sender[sender] = (amount, timestamp)
            if len(per_sender) < min_senders:
                continue
            amounts = [value[0] for value in per_sender.values()]
            if sum(amounts) < min_eth:
                continue
            mean = float(np.mean(amounts))
            if mean <= 0:
                continue
            cv = float(np.std(amounts)) / mean
            if cv <= max_cv:
                results[recipient] = {
                    "senders": sorted(per_sender),
                    "sender_count": len(per_sender),
                    "cv": round(cv, 4),
                    "total_eth": round(sum(amounts), 8),
                    "amounts": [round(amount, 8) for amount in amounts],
                    "start": min(value[1] for value in per_sender.values()).isoformat(),
                    "end": max(value[1] for value in per_sender.values()).isoformat(),
                }
                break
    return results


def pass_through(    transactions: Optional[Iterable[Dict[str, Any]]],
    *,
    window_minutes: int = 60,
    min_senders: int = 3,
    min_forward_ratio: float = 0.7,
    min_eth: float = 1.0,
) -> Dict[str, Dict[str, Any]]:
    """Fan-in followed by a concentrated outbound — a mixer / gateway.

    Distinct senders matter: a wallet that only receives from one counterparty
    and forwards is a normal operational wallet, not a gateway.
    """
    edges = aggregate_edges(transactions)
    incoming: Dict[str, List[Tuple[str, Dict[str, Any]]]] = defaultdict(list)
    outgoing: Dict[str, List[Tuple[str, Dict[str, Any]]]] = defaultdict(list)
    for (source, target), record in edges.items():
        incoming[target].append((source, record))
        outgoing[source].append((target, record))

    window = timedelta(minutes=window_minutes)
    results: Dict[str, Dict[str, Any]] = {}
    for wallet, inbound in incoming.items():
        senders = {source for source, _ in inbound}
        if len(senders) < min_senders:
            continue
        inflow = sum(record["total_eth"] for _, record in inbound)
        if inflow < min_eth:
            continue
        first_in = min(record["first"] for _, record in inbound)
        last_in = max(record["last"] for _, record in inbound)
        forwarded = sum(
            record["total_eth"]
            for _, record in outgoing.get(wallet, [])
            if record["first"] >= first_in - window and record["last"] <= last_in + window
        )
        if forwarded <= 0:
            continue
        ratio = forwarded / inflow
        if ratio >= min_forward_ratio:
            results[wallet] = {
                "sender_count": len(senders),
                "inflow_eth": round(inflow, 8),
                "forwarded_eth": round(forwarded, 8),
                "forward_ratio": round(min(ratio, 1.0), 4),
                "window_minutes": window_minutes,
            }
    return results


def smurf_participants(
    transactions: Optional[Iterable[Dict[str, Any]]],
    *,
    window_minutes: int = 60,
    min_senders: int = 4,
    max_cv: float = 0.15,
    min_eth: float = 0.05,
) -> Dict[str, Dict[str, Any]]:
    """Senders funding a wallet that fans many near-equal payments in.

    The *hub* is where the money is collected, but every sender in a structuring
    ring is a participant: the smurf is the wallet that breaks a sum into
    sub-threshold payments. Marking only the hub would leave the actual
    launderers at LOW.

    This is intentionally narrow — it requires the receiving wallet to already
    match the fan-in typology (>=4 distinct senders, near-equal amounts, short
    window). An ordinary user who happens to pay a mixing service once is not a
    smurf, and a payroll fan-out never matches.
    """
    fan_in = fan_in_structuring(
        transactions,
        window_minutes=window_minutes,
        min_senders=min_senders,
        max_cv=max_cv,
        min_eth=min_eth,
    )
    participants: Dict[str, Dict[str, Any]] = {}
    for hub, hit in fan_in.items():
        for sender in hit["senders"]:
            participants.setdefault(
                sender,
                {
                    "hub": hub,
                    "sender_count": hit["sender_count"],
                    "cv": hit["cv"],
                },
            )
    return participants


def layering_hops(
    transactions: Optional[Iterable[Dict[str, Any]]],
    hubs: Iterable[str],
    *,
    window_minutes: int = 60,
) -> Set[str]:
    """Wallets that receive from a flagged hub and forward soon after.

    This is the first hop after a mixer/structuring hub. Only one hop is taken:
    cascading the flag down an arbitrary chain would mark ordinary downstream
    counterparties.
    """
    hub_set = {str(hub or "").lower() for hub in hubs if hub}
    edges = aggregate_edges(transactions)
    outgoing: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for (source, _), record in edges.items():
        outgoing[source].append(record)
    window = timedelta(minutes=window_minutes)

    hops: Set[str] = set()
    for (source, target), record in edges.items():
        if source not in hub_set or target in hub_set:
            continue
        for out_record in outgoing.get(target, ()):
            delay = out_record["first"] - record["last"]
            if timedelta(0) <= delay <= window:
                hops.add(target)
                break
    return hops


def layering_chain(
    transactions: Optional[Iterable[Dict[str, Any]]],
    target_address: str,
    *,
    min_hops: int = 3,
    window_hours: int = 24,
    min_eth: float = 0.05,
    dust_eth: float = 0.01,
) -> List[Dict[str, Any]]:
    """The full funnel chain that ``target`` sits inside, if it is long enough.

    Peeling-chain layering moves funds A -> B -> C -> D through wallets that
    only forward. The subject of a scan is often a *middle* wallet, so counting
    legs from the subject alone misses most chains. This reconstructs the whole
    chain (back to the root, then forward) and reports it once the total leg
    count reaches ``min_hops``.

    Distinct from:

    * a pass-through gateway, which fans *in* from several senders then sends
      one large leg out;
    * a value-preserving cycle (wash trading), where the amount returns;
    * an ordinary two-hop payment, which is one chain leg too short.
    """
    target = str(target_address or "").lower()
    edges = aggregate_edges(transactions)
    outgoing: Dict[str, List[Tuple[str, Dict[str, Any]]]] = defaultdict(list)
    incoming: Dict[str, List[Tuple[str, Dict[str, Any]]]] = defaultdict(list)
    for (source, node), record in edges.items():
        outgoing[source].append((node, record))
        incoming[node].append((source, record))

    def best_leg(
        candidates: List[Tuple[str, Dict[str, Any]]],
        visited: Set[str],
        previous_eth: float | None = None,
    ):
        usable = []
        for node, record in candidates:
            if node in visited or record["avg_eth"] <= dust_eth:
                continue
            if previous_eth is not None:
                # A peeling hop keeps most of the value (a fee is skimmed) and
                # never grows. Growth means a fan-in gateway or a refund, whose
                # legs are not part of one layering chain.
                ratio = record["avg_eth"] / previous_eth if previous_eth else 0.0
                if not (0.5 <= ratio <= 1.05):
                    continue
            usable.append((node, record))
        if not usable:
            return None
        return max(usable, key=lambda item: item[1]["avg_eth"])

    # Walk back to the chain root, then forward to its end.
    root = target
    visited: Set[str] = {target}
    while True:
        step = best_leg(incoming.get(root, []), visited)
        if step is None:
            break
        root = step[0]
        visited.add(root)

    path = [root]
    legs: List[Dict[str, Any]] = []
    current = root
    seen: Set[str] = {root}
    while True:
        previous_eth = legs[-1]["avg_eth"] if legs else None
        step = best_leg(outgoing.get(current, []), seen, previous_eth)
        if step is None:
            break
        node, record = step
        legs.append(record)
        path.append(node)
        seen.add(node)
        current = node

    if target not in path or len(legs) < min_hops:
        return []
    # A ring that closes back onto the chain is a wash cycle, not a peeling
    # chain: the terminal wallet pays an earlier wallet, so the value returns
    # instead of being forwarded onward to a fresh counterparty.
    terminal = path[-1]
    path_set = set(path[:-1])
    if any(node in path_set for node, _ in outgoing.get(terminal, [])):
        return []
    total = sum(record["avg_eth"] for record in legs)
    if total < min_eth:
        return []
    timestamps = [record["first"] for record in legs] + [
        record["last"] for record in legs
    ]
    span = (max(timestamps) - min(timestamps)).total_seconds() / 3600.0
    if span > window_hours:
        return []

    return [
        {
            "hop_count": len(legs),
            "total_value_eth": round(total, 8),
            "window_hours": round(span, 4),
            "path": path,
            "subject_index": path.index(target),
        }
    ]


def value_preserving_cycles(
    transactions: Optional[Iterable[Dict[str, Any]]],
    target_address: str,
    *,
    max_hops: int = 5,
    # A wash ring can run over a day: the loop is a topology, not a burst. A 6h
    # window missed most multi-hop rings; a day is still bounded enough that
    # unrelated transfers months apart cannot chain.
    window_hours: int = 24,
    tolerance: float = 0.05,
    dust_eth: float = 0.01,
    limit: int = 20,
    step_budget: int = 200_000,
) -> List[Dict[str, Any]]:
    """Directed cycles through ``target`` whose legs preserve value.

    Wash trading moves roughly the same amount around a loop; layering and
    ordinary refunds change the amount at each hop. Requiring every leg to sit
    within ``tolerance`` of the cycle median keeps a 4-bot 10-ETH ring while
    ignoring a 1.2 → 0.25 → 7.8 refund loop.
    """
    target = str(target_address or "").lower()
    edges = aggregate_edges(transactions)
    adjacency: Dict[str, Set[str]] = defaultdict(set)
    for source, target_node in edges:
        adjacency[source].add(target_node)
    if target not in adjacency:
        return []

    cycles: List[Dict[str, Any]] = []
    steps = 0

    def record(path: Sequence[str]) -> None:
        legs = [edges[(path[index], path[index + 1])] for index in range(len(path) - 1)]
        values = [leg["avg_eth"] for leg in legs]
        if min(values) <= dust_eth:
            return
        median = float(np.median(values))
        if median <= 0:
            return
        if any(abs(value - median) / median > tolerance for value in values):
            return
        start = min(leg["first"] for leg in legs)
        end = max(leg["last"] for leg in legs)
        span_hours = (end - start).total_seconds() / 3600.0
        if span_hours > window_hours:
            return
        cycles.append(
            {
                "path": list(path),
                "hop_count": len(legs),
                "total_value_eth": round(sum(leg["total_eth"] for leg in legs), 8),
                "window_hours": round(span_hours, 4),
            }
        )

    def walk(current: str, path: List[str], visited: Set[str]) -> None:
        nonlocal steps
        steps += 1
        if steps > step_budget or len(cycles) >= limit:
            return
        for neighbour in sorted(adjacency.get(current, ())):
            if neighbour == target:
                if len(path) >= 3:
                    record(path + [target])
            elif neighbour not in visited and len(path) < max_hops:
                visited.add(neighbour)
                walk(neighbour, path + [neighbour], visited)
                visited.remove(neighbour)
            if steps > step_budget or len(cycles) >= limit:
                return

    for first in sorted(adjacency.get(target, ())):
        if first == target:
            continue
        walk(first, [target, first], {target, first})
    return cycles
