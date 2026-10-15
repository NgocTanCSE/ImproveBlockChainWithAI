"""Seed 10,000 diverse blockchain wallets into database from Anvil node or deterministic derivation.

Generates:
  - 7,500 Normal Retail Traders (clean profile)
  - 1,500 Smurf Mules (money laundering structuring network)
  - 10 Consolidation Hubs (central laundering targets)
  - 500 Wash Trading Bots (circular volume manipulation)
  - 300 Phishing Drainers (scam, honeypot)
  - 190 Mixer Gateways (sanctioned / mixer interaction)
Total: 10,000 unique wallets.
"""

import os
import sys
import uuid
import random
import logging
import requests
from datetime import datetime, timezone

from sqlalchemy.orm import Session
from app.core.database import engine, Base, SessionLocal
from app.models import models as m

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-7s | %(message)s")
logger = logging.getLogger("seed_10k")

RPC_URL = os.getenv("BLOCKCHAIN_RPC_URL", "http://blockchain-node:8545")
# Local fallback when running directly on host
LOCAL_RPC_URL = os.getenv("LOCAL_RPC_URL", "http://127.0.0.1:8545")


def get_anvil_accounts(limit: int = 10000) -> list[str]:
    """Fetch account addresses from the running Anvil node (or synthesize).

    These are real Anvil genesis accounts. Their private keys are generated
    and held internally by the Anvil node (default mnemonic) and are NOT
    exported or stored by the application (secure-by-default); the app only
    ever handles the public addresses.
    """
    urls = [RPC_URL, LOCAL_RPC_URL]
    for url in urls:
        try:
            resp = requests.post(
                url,
                json={"jsonrpc": "2.0", "method": "eth_accounts", "params": [], "id": 1},
                timeout=5,
            )
            if resp.status_code == 200:
                accounts = resp.json().get("result", [])
                if len(accounts) >= limit:
                    logger.info(f"Retrieved {len(accounts)} accounts directly from Anvil node ({url})")
                    return accounts[:limit]
                elif accounts:
                    logger.info(f"Retrieved {len(accounts)} accounts from Anvil ({url}), padding remainder...")
                    # Pad remaining with deterministic addresses
                    needed = limit - len(accounts)
                    padding = [
                        f"0x{uuid.uuid5(uuid.NAMESPACE_DNS, f'anvil-extra-{i}').hex[:40]}"
                        for i in range(needed)
                    ]
                    return accounts + padding
        except Exception:
            pass

    logger.warning(f"Could not connect to Anvil RPC. Generating {limit} deterministic test addresses.")
    return [
        f"0x{uuid.uuid5(uuid.NAMESPACE_DNS, f'anvil-synth-acc-{i}').hex[:40]}"
        for i in range(limit)
    ]


def seed_universe():
    Base.metadata.create_all(bind=engine)
    session: Session = SessionLocal()

    try:
        existing_count = session.query(m.Wallet).count()
        if existing_count >= 10000:
            logger.info(f"Database already has {existing_count} wallets (>= 10,000). Skipping seed.")
            return

        logger.info(f"Current wallet count: {existing_count}. Seeding 10,000 wallet universe...")
        addresses = get_anvil_accounts(10000)
        random.seed(42)  # Deterministic seed for reproducible categories

        wallets_to_insert = []
        blacklist_to_insert = []

        # Distribution plan:
        # 0 .. 7499: Normal Retail Traders (7,500)
        # 7500 .. 8999: Smurf Mules (1,500)
        # 9000 .. 9009: Hub Wallets (10)
        # 9010 .. 9509: Wash Traders (500)
        # 9510 .. 9809: Phishing Drainers / Scams (300)
        # 9810 .. 9999: Mixer Gateways / Sanctioned (190)

        for idx, addr in enumerate(addresses):
            addr_lower = addr.lower()
            uid = uuid.uuid5(uuid.NAMESPACE_OID, addr_lower)

            if idx < 7500:
                # 1. Normal Retail Traders
                label = f"Retail Trader #{idx + 1}"
                entity_type = "Retail Trader"
                account_status = "active"
                risk_score = round(random.uniform(2.0, 24.0), 1)
                risk_category = None
                is_blacklisted = False
            elif idx < 9000:
                # 2. Smurf Mules
                smurf_idx = idx - 7500 + 1
                label = f"Smurf Mule #{smurf_idx}"
                entity_type = "Smurf Mule"
                account_status = "active"
                risk_score = round(random.uniform(50.0, 75.0), 1)
                risk_category = "money_laundering"
                is_blacklisted = False
            elif idx < 9010:
                # 3. Hub Wallets
                hub_idx = idx - 9000 + 1
                label = f"Laundering Hub #{hub_idx}"
                entity_type = "Laundering Hub"
                account_status = "under_review"
                risk_score = round(random.uniform(85.0, 96.0), 1)
                risk_category = "money_laundering"
                is_blacklisted = False
            elif idx < 9510:
                # 4. Wash Trading Rings
                wt_idx = idx - 9010 + 1
                label = f"Wash Trading Bot #{wt_idx}"
                entity_type = "Wash Trading Ring"
                account_status = "under_review"
                risk_score = round(random.uniform(68.0, 88.0), 1)
                risk_category = "manipulation"
                is_blacklisted = False
            elif idx < 9810:
                # 5. Phishing Drainers / Scams
                scam_idx = idx - 9510 + 1
                label = f"Phishing Drainer #{scam_idx}"
                entity_type = "Phishing Drainer"
                account_status = "frozen"
                risk_score = round(random.uniform(88.0, 98.0), 1)
                risk_category = "scam"
                is_blacklisted = True
                blacklist_to_insert.append(
                    m.Blacklist(
                        id=uuid.uuid4(),
                        address=addr_lower,
                        category="Phishing / Scam Drainer",
                        source="Anti-Phishing Feed",
                        description=f"Automated wallet drainer #{scam_idx} targeting user approvals",
                        severity="HIGH",
                        is_active=True,
                    )
                )
            else:
                # 6. Mixer Gateways / Sanctioned
                mix_idx = idx - 9810 + 1
                label = f"Mixer Gateway #{mix_idx}"
                entity_type = "Mixer Gateway"
                account_status = "frozen"
                risk_score = round(random.uniform(94.0, 100.0), 1)
                risk_category = "sanctioned"
                is_blacklisted = True
                blacklist_to_insert.append(
                    m.Blacklist(
                        id=uuid.uuid4(),
                        address=addr_lower,
                        category="Tornado Cash / Mixer",
                        source="OFAC / Chain Sentinel Intelligence",
                        description=f"Cryptographic mixing contract or relayer #{mix_idx}",
                        severity="CRITICAL",
                        is_active=True,
                    )
                )

            wallets_to_insert.append(
                m.Wallet(
                    id=uid,
                    address=addr_lower,
                    label=label,
                    entity_type=entity_type,
                    account_status=account_status,
                    risk_score=risk_score,
                    risk_category=risk_category,
                    is_blacklisted=is_blacklisted,
                    chain_id="ethereum",
                    total_transactions=0,
                    total_value_sent=0,
                    total_value_received=0,
                )
            )

        # Batch insert wallets in chunks of 1000
        logger.info(f"Bulk inserting {len(wallets_to_insert)} wallets...")
        chunk_size = 1000
        for i in range(0, len(wallets_to_insert), chunk_size):
            chunk = wallets_to_insert[i:i + chunk_size]
            for w in chunk:
                session.merge(w)
            session.commit()
            logger.info(f"  Inserted wallets {i + 1} to {min(i + chunk_size, len(wallets_to_insert))}")

        # Insert blacklists
        logger.info(f"Bulk inserting {len(blacklist_to_insert)} blacklisted addresses...")
        for b in blacklist_to_insert:
            session.merge(b)
        session.commit()

        # Seed Anvil local node endpoint in node_endpoints
        anvil_endpoint = session.query(m.NodeEndpoint).filter(m.NodeEndpoint.provider_name == "anvil_local").first()
        if not anvil_endpoint:
            anvil_endpoint = m.NodeEndpoint(
                id=uuid.uuid4(),
                provider_name="anvil_local",
                chain="ethereum",
                endpoint_url=RPC_URL,
                protocol="http",
                priority=1,
                is_active=True,
                health_status="healthy",
                last_checked_at=datetime.now(timezone.utc),
            )
            session.add(anvil_endpoint)
            session.commit()
            logger.info(f"Registered Anvil local node endpoint ({RPC_URL}) in node_endpoints table.")

        # Seed AI Model Registry entries
        if session.query(m.ModelRegistry).count() == 0:
            default_models = [
                m.ModelRegistry(
                    id=uuid.uuid4(),
                    model_name="Hybrid-ML-v2.0",
                    version="v2.0.0",
                    artifact_uri="/app/ai/risk_model.pkl",
                    framework="pkl",
                    is_active=True,
                    promoted_at=datetime.now(timezone.utc),
                ),
                m.ModelRegistry(
                    id=uuid.uuid4(),
                    model_name="Multi-Agent-v1.0",
                    version="v1.0.0",
                    artifact_uri="/app/ai/v_20261009_024027/risk_model.pkl",
                    framework="pkl",
                    is_active=False,
                    promoted_at=None,
                ),
                m.ModelRegistry(
                    id=uuid.uuid4(),
                    model_name="RandomForest-AML",
                    version="v1.5.0",
                    artifact_uri="/app/ai/v_20261009_025204/risk_model.pkl",
                    framework="pkl",
                    is_active=False,
                    promoted_at=None,
                ),
            ]
            for dm in default_models:
                session.add(dm)
            session.commit()
            logger.info("Seeded default ModelRegistry entries.")

        # Seed Feature Store configs
        if session.query(m.FeatureStoreConfig).count() == 0:
            default_features = [
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="inflow_outflow_ratio", enabled=True, expression="sum(outflow) / (sum(inflow) + 1e-6)"),
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="rapid_drain_velocity", enabled=True, expression="tx_count_1h / (avg_daily_tx + 1)"),
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="circular_wash_depth", enabled=True, expression="count_directed_cycles(k=4)"),
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="smurfing_structuring_count", enabled=True, expression="count_tx_in_range(8.5, 9.99)"),
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="mixer_direct_hop", enabled=True, expression="distance_to_known_mixer <= 1"),
                m.FeatureStoreConfig(id=uuid.uuid4(), feature_key="first_time_counterparty", enabled=False, expression="historical_counterparties_count == 0"),
            ]
            for df in default_features:
                session.add(df)
            session.commit()
            logger.info("Seeded default FeatureStoreConfig entries.")

        total_final = session.query(m.Wallet).count()
        logger.info(f"SUCCESS: 10,000 wallet universe seeded! Total wallets in DB: {total_final}")

    except Exception as e:
        session.rollback()
        logger.exception(f"Seed failed: {e}")
        raise
    finally:
        session.close()


if __name__ == "__main__":
    seed_universe()
