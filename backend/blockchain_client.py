"""Blockchain data client factory.

**NOTE**: Alchemy API integration has been REMOVED. All blockchain transaction
data now comes from the local Anvil node via the ingestion worker
(`backend/chain_ingestion_worker.py`) -> PostgreSQL.

This module is kept as a compatibility shim so existing imports
(`from blockchain_client import fetch_wallet_history`) do not break.
The function returns an empty list to signal "no live chain data available."
"""

import logging
from typing import List, Dict, Any

logger = logging.getLogger(__name__)


class BlockchainClient:
    """Stub — no-op blockchain client (Alchemy removed)."""

    def fetch_wallet_history(self, wallet_address: str, max_count: int = 100) -> List[Dict[str, Any]]:
        """Return empty list — all data sourced from DB."""
        logger.info(f"Alchemy disabled — using DB transactions for {wallet_address[:10]}")
        return []


class EthereumAlchemyClient(BlockchainClient):
    """Backward compatibility alias."""


class BSCAlchemyClient(BlockchainClient):
    """Backward compatibility alias."""


class BlockchainClientFactory:
    """Factory stub — always returns the no-op client."""

    _instance = None

    @classmethod
    def get_client(cls, chain: str = "ethereum") -> BlockchainClient:
        if cls._instance is None:
            cls._instance = BlockchainClient()
        return cls._instance


def fetch_wallet_history(wallet_address: str, chain: str = "ethereum", max_count: int = 100) -> List[Dict[str, Any]]:
    """Convenience function — returns empty list (Alchemy removed).

    All transaction data is sourced from the database via seed scripts.
    Callers should check the DB directly when this returns empty.
    """
    logger.info(f"fetch_wallet_history ({chain}): Alchemy disabled — returning empty")
    return []
