"""Continuous real on-chain transaction injector for Anvil blockchain node.

Broadcasts real EVM transactions to the local blockchain node (port 8545).
Simulates realistic streaming traffic:
  - Normal transfers (~70%)
  - Money laundering structuring / smurfing (~15%)
  - Wash trading circular flow (~5%)
  - Phishing scam drainer (~5%)
  - Mixer interaction (~5%)

Each transaction is submitted via JSON-RPC `eth_sendTransaction`, mined into a
real block on-chain, and assigned a real cryptographic tx hash.
"""

import argparse
import os
import sys
import time
import random
import logging
import requests
from datetime import datetime

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S"
)
logger = logging.getLogger("onchain_injector")

RPC_URL = os.getenv("BLOCKCHAIN_RPC_URL", "http://blockchain-node:8545")
LOCAL_RPC_URL = os.getenv("LOCAL_RPC_URL", "http://127.0.0.1:8545")


def get_active_rpc() -> str:
    """Find active RPC endpoint (Docker internal or localhost)."""
    for url in [RPC_URL, LOCAL_RPC_URL]:
        try:
            r = requests.post(url, json={"jsonrpc": "2.0", "method": "eth_blockNumber", "params": [], "id": 1}, timeout=3)
            if r.status_code == 200:
                return url
        except Exception:
            pass
    return RPC_URL


def rpc_call(rpc_url: str, method: str, params: list) -> any:
    """Send JSON-RPC request to Anvil node."""
    payload = {"jsonrpc": "2.0", "method": method, "params": params, "id": 1}
    try:
        resp = requests.post(rpc_url, json=payload, timeout=10)
        data = resp.json()
        if "error" in data:
            logger.error(f"RPC Error [{method}]: {data['error']}")
            return None
        return data.get("result")
    except Exception as e:
        logger.error(f"RPC Connection Error [{method}]: {e}")
        return None


def send_tx(rpc_url: str, from_addr: str, to_addr: str, value_eth: float, tag: str = "TX") -> str:
    """Send on-chain transaction and return real transaction hash."""
    value_wei = int(value_eth * 1e18)
    tx_params = {
        "from": from_addr,
        "to": to_addr,
        "value": hex(value_wei),
        "gas": hex(100000),
    }
    tx_hash = rpc_call(rpc_url, "eth_sendTransaction", [tx_params])
    if tx_hash:
        logger.info(f"[{tag}] {from_addr[:8]}.. -> {to_addr[:8]}.. | {value_eth:.4f} ETH | Hash: {tx_hash[:18]}...")
    return tx_hash


def main():
    parser = argparse.ArgumentParser(
        description="Real on-chain transaction injector for the local Anvil node.")
    parser.add_argument("--count", type=int, default=0,
                        help="Total transactions to inject then exit (0 = run forever).")
    parser.add_argument("--rate", type=float, default=0.0,
                        help="Target transactions/second (0 = built-in random 0.3-1.2s pacing).")
    args = parser.parse_args()

    logger.info("Initializing Real On-Chain Traffic Injector...")
    if args.count:
        logger.info(f"Run mode: BOUNDED — will inject exactly {args.count} on-chain TXs then exit.")
    else:
        logger.info("Run mode: CONTINUOUS — injecting until killed.")
    if args.rate and args.rate > 0:
        logger.info(f"Target rate: {args.rate} TX/s (5 relationship pools unchanged).")

    rpc_url = get_active_rpc()
    logger.info(f"Connecting to Blockchain Node: {rpc_url}")

    # Wait for node to be available
    accounts = None
    for attempt in range(30):
        accounts = rpc_call(rpc_url, "eth_accounts", [])
        if accounts and len(accounts) >= 100:
            break
        logger.warning(f"Waiting for blockchain node accounts (attempt {attempt+1}/30)...")
        time.sleep(2)

    if not accounts:
        logger.error("Failed to connect to blockchain node or no accounts available.")
        sys.exit(1)

    total_acc = len(accounts)
    logger.info(f"Connected to node! Total accounts available: {total_acc}")

    # Segment accounts based on universe indices
    # 0 .. 7499: Normal Traders
    # 7500 .. 8999: Smurfs
    # 9000 .. 9009: Hubs
    # 9010 .. 9509: Wash Traders
    # 9510 .. 9809: Scams
    # 9810 .. 9999: Mixers
    norm_end = min(7500, int(total_acc * 0.75))
    smurf_end = min(9000, int(total_acc * 0.90))
    hub_end = min(9010, smurf_end + 10)
    wt_end = min(9510, int(total_acc * 0.95))
    scam_end = min(9810, int(total_acc * 0.98))

    normal_pool = accounts[:norm_end]
    smurf_pool = accounts[norm_end:smurf_end] if smurf_end > norm_end else accounts[:10]
    hub_pool = accounts[smurf_end:hub_end] if hub_end > smurf_end else [accounts[0]]
    wash_pool = accounts[hub_end:wt_end] if wt_end > hub_end else accounts[:5]
    scam_pool = accounts[wt_end:scam_end] if scam_end > wt_end else accounts[:3]
    mixer_pool = accounts[scam_end:] if total_acc > scam_end else accounts[:2]

    logger.info(f"Segmented Pools: Normal={len(normal_pool)}, Smurf={len(smurf_pool)}, Hubs={len(hub_pool)}, Wash={len(wash_pool)}, Scam={len(scam_pool)}, Mixer={len(mixer_pool)}")
    logger.info("Starting On-Chain Streaming Loop (Ctrl+C to stop)...")

    total_tx = 0
    window_tx = 0
    window_start = time.time()
    loop_iter = 0

    while True:
        try:
            roll = random.random()
            t_iter_start = time.perf_counter()
            tx_this_iter = 0

            if roll < 0.65:
                # 1. Normal Transfers (65% of volume)
                sender = random.choice(normal_pool)
                receiver = random.choice(normal_pool)
                if sender != receiver:
                    val = round(random.uniform(0.01, 1.8), 4)
                    if send_tx(rpc_url, sender, receiver, val, tag="NORMAL"):
                        tx_this_iter += 1

            elif roll < 0.80:
                # 2. Structuring / Smurfing (15% of volume)
                # Smurfs sending amounts just below 10 ETH to Hub
                hub = random.choice(hub_pool)
                smurfs_batch = random.sample(smurf_pool, min(3, len(smurf_pool)))
                for smurf in smurfs_batch:
                    val = round(random.uniform(8.5, 9.8), 2)
                    if send_tx(rpc_url, smurf, hub, val, tag="SMURF_AML"):
                        tx_this_iter += 1

            elif roll < 0.90:
                # 3. Wash Trading Cycle (10% of volume)
                # A -> B -> C -> A ring in rapid succession
                if len(wash_pool) >= 3:
                    ring = random.sample(wash_pool, 3)
                    wash_amount = round(random.uniform(15.0, 50.0), 2)
                    ok1 = send_tx(rpc_url, ring[0], ring[1], wash_amount, tag="WASH_CYCLE")
                    ok2 = send_tx(rpc_url, ring[1], ring[2], wash_amount, tag="WASH_CYCLE")
                    ok3 = send_tx(rpc_url, ring[2], ring[0], wash_amount, tag="WASH_CYCLE")
                    # send_tx returns a hex hash (truthy) on success, None on failure.
                    # Count *successful* txns — do NOT int() a hex string.
                    tx_this_iter += (1 if ok1 else 0) + (1 if ok2 else 0) + (1 if ok3 else 0)

            elif roll < 0.95:
                # 4. Phishing Drainer Scam (5% of volume)
                victim = random.choice(normal_pool)
                drainer = random.choice(scam_pool)
                drain_val = round(random.uniform(5.0, 20.0), 2)
                if send_tx(rpc_url, victim, drainer, drain_val, tag="PHISHING_SCAM"):
                    tx_this_iter += 1

            else:
                # 5. Mixer Interaction (5% of volume)
                client = random.choice(normal_pool)
                mixer = random.choice(mixer_pool)
                mix_val = round(random.choice([1.0, 10.0, 50.0, 100.0]), 2)
                if send_tx(rpc_url, client, mixer, mix_val, tag="MIXER_DEPOSIT"):
                    tx_this_iter += 1

            total_tx += tx_this_iter
            window_tx += tx_this_iter
            loop_iter += 1

            # Log periodic throughput stats (every ~30s of wall time)
            elapsed = time.time() - window_start
            if elapsed >= 30:
                current_block = rpc_call(rpc_url, "eth_blockNumber", [])
                block_int = int(current_block, 16) if current_block else 0
                tps = window_tx / elapsed if elapsed else 0
                logger.info(
                    f"=== ON-CHAIN METRICS: Block Height={block_int} | Total Mined Txs={total_tx} "
                    f"| Window TPS={tps:.2f} | Iterations={loop_iter} ==="
                )
                window_start = time.time()
                window_tx = 0

            # Rate control (optional). Falls back to built-in random pacing when
            # --rate is not set, preserving the original streaming behaviour.
            if args.rate and args.rate > 0:
                iter_elapsed = time.perf_counter() - t_iter_start
                target_interval = (tx_this_iter / args.rate) if tx_this_iter else (1.0 / args.rate)
                sleep_for = max(0.0, target_interval - iter_elapsed)
                if sleep_for > 0:
                    time.sleep(sleep_for)
            else:
                time.sleep(random.uniform(0.3, 1.2))

            # Stop when the requested transaction count has been reached.
            if args.count and total_tx >= args.count:
                logger.info(
                    f"Reached --count cap ({args.count}). Injected {total_tx} on-chain TXs "
                    f"in {loop_iter} iterations. Stopping injector.")
                current_block = rpc_call(rpc_url, "eth_blockNumber", [])
                block_int = int(current_block, 16) if current_block else 0
                logger.info(f"FINAL: Block Height={block_int} | Total TX={total_tx}")
                break

        except Exception as e:
            logger.error(f"Injector loop error: {e}")
            time.sleep(2)


if __name__ == "__main__":
    main()
