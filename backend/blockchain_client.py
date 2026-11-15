"""Blockchain data client factory.

**NOTE**: No external chain-side service is configured in
this project. All blockchain transaction data now comes from the local Anvil
node via the ingestion worker (`backend/chain_ingestion_worker.py`) ->
PostgreSQL.

This module is kept as a compatibility shim so existing imports
(`from blockchain_client import fetch_wallet_history`) do not break.
The function returns an empty list to signal "no live chain data available."
"""

import logging
from typing import List, Dict, Any

logger = logging.getLogger(__name__)


class BlockchainClient:
    """Stub â no-op blockchain client (external chain API removed)."""

    def fetch_wallet_history(self, wallet_address: str, max_count: int = 100) -> List[Dict[str, Any]]:
        """Return empty list - all data sourced from DB."""
        logger.info(f"FWH stub: no live chain data for {wallet_address[:10]}")
        return []


class EthereumClient(BlockchainClient):
    """Backward compatibility alias."""


class BSCClient(BlockchainClient):
    """Backward compatibility alias."""


def create_client(chain: str = "ethereum") -> BlockchainClient:
    """Returns the default (stub) client."""
    return BlockchainClient()


def fetch_wallet_history(wallet_address: str, chain: str = "ethereum") -> List[Dict[str, Any]]:
    """Convenience function - returns empty list (no live chain API)."""
    logger.info(f"fetch_wallet_history ({chain}): no live chain API data")
    return []
