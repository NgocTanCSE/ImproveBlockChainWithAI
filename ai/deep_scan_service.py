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

"""Deep scan: value-aware cycles and one-hop fund tracing for the wallet page.

Two bugs here were user-visible:

* ``trace_back_funds`` summed raw ``value`` and labelled the result ``ETH``.
  Database rows are wei, so a 0.25 ETH transfer displayed as
  ``250000000000000000.0000 ETH``.
* ``detect_cycles`` matched *any* A→B then B→A pair within an hour, including
  refunds where the return leg was 3% of the send. Cycles now reuse the
  value-preserving detector so "cycle" means what an analyst expects.
"""

import logging
from typing import Any, Dict, List, Sequence

from ai import graph_patterns as graph

logger = logging.getLogger(__name__)


class DeepScanService:
    """Advanced security scanning for the wallet drill-down view."""

    @staticmethod
    def detect_cycles(
        transactions: Sequence[Dict[str, Any]],
        target_address: str,
        time_window_seconds: int = 3600,
    ) -> List[Dict[str, Any]]:
        """Return value-preserving cycles through ``target_address``.

        ``time_window_seconds`` is kept for API compatibility; the shared
        detector uses an hour-scale window because a real wash ring spans
        minutes, not the whole history.
        """
        hours = max(time_window_seconds, 60) / 3600.0
        return graph.value_preserving_cycles(
            transactions,
            target_address,
            window_hours=hours,
        )

    @staticmethod
    def trace_back_funds(
        transactions: Sequence[Dict[str, Any]],
        target_address: str,
        depth: int = 3,
    ) -> Dict[str, Any]:
        """Aggregate incoming funds per direct sender, in ETH.

        This is deliberately one hop: "primary sources" means the wallets that
        actually paid this one, not a full historical trace, which the stored
        transaction window cannot support.
        """
        target_address = (target_address or "").lower()
        sources: Dict[str, float] = {}
        counts: Dict[str, int] = {}
        for tx in transactions or []:
            if (tx.get("to_address") or "").lower() != target_address:
                continue
            source = (tx.get("from_address") or "").lower()
            if not source or source == target_address:
                continue
            amount = graph.value_eth(tx)
            if amount <= 0:
                continue
            sources[source] = sources.get(source, 0.0) + amount
            counts[source] = counts.get(source, 0) + 1

        ordered = sorted(sources.items(), key=lambda item: item[1], reverse=True)
        return {
            "address": target_address,
            "primary_sources": [(address, round(value, 8)) for address, value in ordered[:depth]],
            "total_traced_value": round(sum(sources.values()), 8),
            "source_payment_counts": {address: counts[address] for address, _ in ordered[:depth]},
        }

    def perform_deep_scan(
        self,
        transactions: Sequence[Dict[str, Any]],
        target_address: str,
    ) -> Dict[str, Any]:
        """Run every deep-scan module and aggregate the findings."""
        from datetime import datetime, timezone

        cycles = self.detect_cycles(transactions, target_address)
        trace_back = self.trace_back_funds(transactions, target_address)

        source_counts = trace_back.get("source_payment_counts") or {}
        # "Centralized funding" is a honeypot/funnel signature: one wallet
        # funding the target *repeatedly*. A single paycheck from one employer
        # is normal inbound flow, not concentration, so a lone payment does not
        # trigger it.
        concentrated = (
            len(source_counts) == 1
            and next(iter(source_counts.values())) >= 2
            and trace_back["total_traced_value"] > 0
        )
        return {
            "wallet": target_address,
            "scan_timestamp": datetime.now(timezone.utc).isoformat(),
            "cycle_detected": len(cycles) > 0,
            "cycles": cycles,
            "trace_back": trace_back,
            "risk_indicators": {
                "high_frequency_cycles": len(cycles) > 5,
                "centralized_funding": concentrated,
            },
        }
