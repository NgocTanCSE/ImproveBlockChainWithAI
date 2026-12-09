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

"""Chain Ingestion Worker: Listens to blocks on Anvil node and indexes them into database.

Decouples Blockchain execution from AI inference:
  1. Pulls new blocks from Anvil RPC (port 8545).
  2. Decodes transactions, gas, values, timestamps.
  3. Writes into relational Database (transactions, wallets, money_flow_snapshots, pipeline_metrics).
  4. Feeds live indexed data to the AI scanner and dashboard.
"""

import os
import time
import uuid
import json
import logging
import requests
from datetime import datetime, timezone
from decimal import Decimal

from app.core.database import SessionLocal
from app.models import models as m

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S"
)
logger = logging.getLogger("chain_ingester")

RPC_URL = os.getenv("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545")
LOCAL_RPC_URL = os.getenv("LOCAL_RPC_URL", "http://127.0.0.1:8545")
POLL_INTERVAL_SECONDS = float(os.getenv("INGESTION_POLL_INTERVAL", "1.0"))
SCENARIO_STATE_FILE = os.getenv("SCENARIO_STATE_FILE", "/data/scenario_state.json")


def read_scenario_state() -> tuple[str | None, bool]:
    """Return (scenario_id, reset_requested) from the shared injector state."""
    try:
        with open(SCENARIO_STATE_FILE, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except Exception:
        return None, False
    scenario_id = str(payload.get("scenario_id") or "").strip() or None
    try:
        expires_at = float(payload.get("expires_at") or 0)
    except (TypeError, ValueError):
        expires_at = 0
    if expires_at and time.time() > expires_at:
        return None, False
    return scenario_id, bool(payload.get("reset"))


def clear_scenario_reset() -> None:
    try:
        with open(SCENARIO_STATE_FILE, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
        payload["reset"] = False
        with open(SCENARIO_STATE_FILE, "w", encoding="utf-8") as handle:
            json.dump(payload, handle)
    except Exception:
        pass


def get_active_rpc() -> str:
    for url in [RPC_URL, LOCAL_RPC_URL]:
        try:
            r = requests.post(url, json={"jsonrpc": "2.0", "method": "eth_blockNumber", "params": [], "id": 1}, timeout=3)
            if r.status_code == 200:
                return url
        except Exception:
            pass
    return RPC_URL


def rpc_call(rpc_url: str, method: str, params: list) -> any:
    payload = {"jsonrpc": "2.0", "method": method, "params": params, "id": 1}
    try:
        resp = requests.post(rpc_url, json=payload, timeout=10)
        data = resp.json()
        if "error" in data:
            return None
        return data.get("result")
    except Exception:
        return None


def run_worker():
    logger.info("Starting Blockchain Ingestion Worker...")
    rpc_url = get_active_rpc()
    logger.info(f"Target Blockchain RPC: {rpc_url}")

   
    while True:
        block_hex = rpc_call(rpc_url, "eth_blockNumber", [])
        if block_hex is not None:
            break
        logger.warning(f"Waiting for blockchain node at {rpc_url}...")
        time.sleep(2)
        rpc_url = get_active_rpc()

    checkpoint_file = "/data/anvil_last_block.txt"
    last_processed_block = 0
    if os.path.exists(checkpoint_file):
        try:
            with open(checkpoint_file, "r") as f:
                last_processed_block = int(f.read().strip())
        except Exception:
            last_processed_block = 0
    logger.info(f"Initialized Ingestion Worker. Resuming from Anvil block #{last_processed_block}...")

    total_ingested_txs = 0

    while True:
        try:
            block_hex = rpc_call(rpc_url, "eth_blockNumber", [])
            if not block_hex:
                time.sleep(POLL_INTERVAL_SECONDS)
                continue

            current_chain_height = int(block_hex, 16)
            scenario_id, reset_requested = read_scenario_state()
            if reset_requested:
                last_processed_block = current_chain_height
                try:
                    with open(checkpoint_file, "w") as handle:
                        handle.write(str(last_processed_block))
                except Exception:
                    pass
                clear_scenario_reset()
                logger.info(
                    "Scenario reset: checkpoint moved to block #%s; next rows "
                    "will carry scenario_id=%s",
                    last_processed_block,
                    scenario_id,
                )

            if current_chain_height > last_processed_block:
                db = SessionLocal()
               
               
               
               
               
                seen_wallets = {}
                try:
                   
                    for b_num in range(last_processed_block + 1, current_chain_height + 1):
                        t_start = time.perf_counter()
                        block_data = rpc_call(rpc_url, "eth_getBlockByNumber", [hex(b_num), True])
                        t_ingest = time.perf_counter()

                        if not block_data:
                            continue

                        tx_list = block_data.get("transactions", [])
                        b_timestamp_int = int(block_data.get("timestamp", "0x0"), 16)
                        b_timestamp = datetime.fromtimestamp(b_timestamp_int, tz=timezone.utc)

                        total_block_eth = Decimal("0")
                        block_inflow = Decimal("0")
                        block_outflow = Decimal("0")

                        for tx in tx_list:
                            tx_hash = tx.get("hash", "").lower()
                            from_addr = tx.get("from", "").lower()
                            to_addr = tx.get("to", "").lower() if tx.get("to") else None
                            val_wei = int(tx.get("value", "0x0"), 16)
                            gas_limit = int(tx.get("gas", "0x0"), 16)
                            gas_price = int(tx.get("gasPrice", "0x0"), 16)

                            val_eth = Decimal(str(val_wei)) / Decimal("1000000000000000000")
                            total_block_eth += val_eth

                            # Only scenario-marked transactions carry scenario_id;
                            # random injector traffic must never be mislabeled while
                            # a scenario window is open.
                            tx_scenario_id = None
                            input_data = tx.get("input") or ""
                            if scenario_id and input_data.startswith("0x"):
                                try:
                                    marker = bytes.fromhex(input_data[2:]).decode("utf-8")
                                except (ValueError, UnicodeDecodeError):
                                    marker = ""
                                if marker == scenario_id:
                                    tx_scenario_id = scenario_id

                            existing_tx = db.query(m.Transaction).filter(m.Transaction.tx_hash == tx_hash).first()
                            if not existing_tx:
                               
                                from_w = db.query(m.Wallet).filter(m.Wallet.address == from_addr).first()
                                to_w = db.query(m.Wallet).filter(m.Wallet.address == to_addr).first() if to_addr else None
                                from_risk = float(from_w.risk_score or 0.0) if from_w else 0.0
                                to_risk = float(to_w.risk_score or 0.0) if to_w else 0.0
                                max_risk = max(from_risk, to_risk)

                                is_bl = db.query(m.Blacklist).filter(
                                    (m.Blacklist.address == from_addr) | (m.Blacklist.address == to_addr)
                                ).first() is not None

                                is_flagged = is_bl or max_risk >= 70.0
                                flag_reason = None
                                if is_bl:
                                    flag_reason = "blacklist_match"
                                elif max_risk >= 85.0:
                                    flag_reason = "high_risk_cluster"
                                elif max_risk >= 70.0:
                                    flag_reason = "suspicious_pattern"

                                normalized_risk = (max_risk / 100.0) if max_risk > 0 else (0.95 if is_bl else 0.05)

                                new_tx = m.Transaction(
                                    id=uuid.uuid4(),
                                    tx_hash=tx_hash,
                                    from_address=from_addr,
                                    to_address=to_addr,
                                    value=val_wei,
                                    block_number=b_num,
                                    timestamp=b_timestamp,
                                    gas_price=gas_price,
                                    gas_used=gas_limit,
                                    status=1,
                                    chain_id="ethereum",
                                    scenario_id=tx_scenario_id,
                                    case_status="PENDING",
                                    normalized_risk_score=normalized_risk,
                                    is_flagged=is_flagged,
                                    flag_reason=flag_reason,
                                )
                                db.add(new_tx)
                                total_ingested_txs += 1

                           
                            for addr, is_sender in [(from_addr, True), (to_addr, False)]:
                                if not addr:
                                    continue
                                if addr in seen_wallets:
                                    wallet = seen_wallets[addr]
                                else:
                                    wallet = db.query(m.Wallet).filter(m.Wallet.address == addr).first()
                                    seen_wallets[addr] = wallet
                                if not wallet:
                                    wallet = m.Wallet(
                                        id=uuid.uuid5(uuid.NAMESPACE_OID, addr),
                                        address=addr,
                                        label=f"Active Account ({addr[:8]}...)",
                                        entity_type="Trader",
                                        account_status="active",
                                        risk_score=10.0,
                                        chain_id="ethereum",
                                        scenario_id=tx_scenario_id,
                                        first_seen_at=b_timestamp,
                                        last_activity_at=b_timestamp,
                                        total_transactions=1,
                                        total_value_sent=val_wei if is_sender else 0,
                                        total_value_received=0 if is_sender else val_wei,
                                    )
                                    db.add(wallet)
                                   
                                   
                                   
                                    seen_wallets[addr] = wallet
                                else:
                                    if tx_scenario_id and not wallet.scenario_id:
                                        wallet.scenario_id = tx_scenario_id
                                    wallet.total_transactions = (wallet.total_transactions or 0) + 1
                                    wallet.last_activity_at = b_timestamp
                                    if is_sender:
                                        wallet.total_value_sent = (wallet.total_value_sent or 0) + val_wei
                                        block_outflow += val_eth
                                    else:
                                        wallet.total_value_received = (wallet.total_value_received or 0) + val_wei
                                        block_inflow += val_eth

                        t_decode = time.perf_counter()
                        ingest_latency_ms = int((t_ingest - t_start) * 1000)
                        decode_latency_ms = int((t_decode - t_ingest) * 1000)

                       
                        pipeline_metric = m.PipelineMetric(
                            chain="ethereum",
                            block_number=b_num,
                            throughput_tps=Decimal(str(len(tx_list))),
                            ingestion_latency_ms=ingest_latency_ms,
                            decode_latency_ms=decode_latency_ms,
                            inserted_at=datetime.now(timezone.utc),
                        )
                        db.add(pipeline_metric)

                       
                       
                       
                        if tx_list and total_block_eth > 0:
                            flow_snapshot = m.MoneyFlowSnapshot(
                                id=uuid.uuid4(),
                                timestamp=b_timestamp,
                                inflow_eth=float(block_inflow),
                                outflow_eth=float(block_outflow),
                                chain_id="ethereum",
                            )
                            db.add(flow_snapshot)

                        last_processed_block = b_num
                        logger.info(f"Ingested Block #{b_num} | Txs: {len(tx_list)} | Vol: {total_block_eth:.2f} ETH | Ingest: {ingest_latency_ms}ms | Decode: {decode_latency_ms}ms")

                    db.commit()
                    try:
                        with open(checkpoint_file, "w") as f:
                            f.write(str(last_processed_block))
                    except Exception:
                        pass

                except Exception as ex:
                    db.rollback()
                    logger.error(f"Error during block batch ingestion: {ex}")
                finally:
                    db.close()

            time.sleep(POLL_INTERVAL_SECONDS)

        except Exception as e:
            logger.error(f"Worker main loop error: {e}")
            time.sleep(2)


if __name__ == "__main__":
    run_worker()
