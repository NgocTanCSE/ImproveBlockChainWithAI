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

"""
On-chain transaction tracer for the TRESS stress site.

Replaces the standalone ``scripts/onchain_traffic_injector.py`` CLI for the
*injection* phase: instead of only writing synthetic rows to the DB ledger,
the TRESS site can push a **real** EVM transaction into the local Anvil node so
the AI engine (analyze_wallet) inspects genuinely-mined on-chain activity.

Design notes (lab / no-auth deployment):
  * No auth dependency — the whole app runs in no-auth mode (AUTH_DISABLED).
  * RPC discovery tries BLOCKCHAIN_RPC_URL then 127.0.0.1:8545 (Anvil local).
  * Uses ``requests`` (already a project dependency via ai_router diagnostics).
"""
from __future__ import annotations
import time

import os
from typing import Any, Dict, List

import requests
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(tags=["Trace On-Chain"])



_FALLBACK_SENDERS = [
    "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    "0x3C44CdDdB6a900fa2b58d9857a7Ae3A3D7d4e2dA",
    "0x90F70Be59Ff7c3D8eE0e3C1D2a9b2c3D4e5f6a7B",
]


def _rpc_url() -> str:
    """Find an active Anvil RPC endpoint."""
    candidates = [
        os.getenv("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545"),
        "http://127.0.0.1:8545",
        "http://localhost:8545",
    ]
    for url in candidates:
        try:
            r = requests.post(
                url,
                json={"jsonrpc": "2.0", "method": "eth_blockNumber", "params": [], "id": 1},
                timeout=3,
            )
            if r.status_code == 200 and "result" in r.json():
                return url
        except Exception:
            continue
   
    return os.getenv("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545")


def _rpc(method: str, params: List[Any], timeout: int = 12) -> Any:
    url = _rpc_url()
    payload = {"jsonrpc": "2.0", "method": method, "params": params, "id": 1}
    try:
        r = requests.post(url, json=payload, timeout=timeout)
        data = r.json()
    except (requests.ConnectionError, requests.Timeout, ValueError) as e:
        raise HTTPException(
            status_code=502,
            detail=f"Blockchain node unreachable ({url}): {type(e).__name__}",
        )
    if "error" in data:
        raise HTTPException(
            status_code=502,
            detail=f"Anvil RPC error [{method}]: {data['error']}",
        )
    return data.get("result")


class TraceTxRequest(BaseModel):
    sender: str = ""     
    receiver: str = ""   
    amount: float = 0.01 


class TraceTxResponse(BaseModel):
    status: str
    tx_hash: str
    sender: str
    receiver: str
    amount_eth: float
    block_number: int
    gas_used: int
    chain: str
    rpc_url: str


@router.get("/trace/accounts", response_model=List[Dict[str, str]], tags=["Trace On-Chain"])
def trace_accounts(limit: int = 20) -> List[Dict[str, str]]:
    """Return funded accounts from the local Anvil node (first `limit`)."""
    try:
        accounts = _rpc("eth_accounts", [])
    except Exception:
        accounts = []
    if not accounts:
        accounts = _FALLBACK_SENDERS
    return [{"address": a} for a in accounts[:limit]]


@router.post("/trace", response_model=TraceTxResponse, tags=["Trace On-Chain"])
def trace_tx(req: TraceTxRequest) -> TraceTxResponse:
    """Push a REAL on-chain transaction to the local Anvil node via eth_sendTransaction."""
    try:
        accounts = _rpc("eth_accounts", [])
    except HTTPException:
        accounts = []

    sender = (req.sender or "").lower().strip() or (accounts[0] if accounts else _FALLBACK_SENDERS[0])
    receiver = (req.receiver or "").lower().strip() or (accounts[1] if len(accounts) > 1 else _FALLBACK_SENDERS[1])

    if not sender or not receiver:
        raise HTTPException(status_code=400, detail="Could not determine sender/receiver")

    amount = float(req.amount) if req.amount and req.amount > 0 else 0.01
    value_wei = int(amount * 1e18)
    tx_params: Dict[str, Any] = {
        "from": sender,
        "to": receiver,
        "value": hex(value_wei),
        "gas": hex(21000),
    }

    tx_hash = _rpc("eth_sendTransaction", [tx_params])
    if not tx_hash:
        raise HTTPException(status_code=502, detail="Anvil did not return a transaction hash")

   
   
   
    receipt: Dict[str, Any] = {}
    for _ in range(25): 
        if not isinstance(receipt := _rpc("eth_getTransactionReceipt", [tx_hash]), dict):
            time.sleep(0.1)
            continue
        if receipt.get("blockNumber"):
            break
        time.sleep(0.1)
    receipt = receipt or {}
    block_num = int(receipt.get("blockNumber", "0x0"), 16) if receipt.get("blockNumber") else 0
    gas_used = int(receipt.get("gasUsed", "0x0"), 16) if receipt.get("gasUsed") else 21000

    return TraceTxResponse(
        status="success",
        tx_hash=tx_hash,
        sender=sender,
        receiver=receiver,
        amount_eth=amount,
        block_number=block_num,
        gas_used=gas_used,
        chain="ethereum",
        rpc_url=_rpc_url(),
    )


@router.get("/trace/{tx_hash}", tags=["Trace On-Chain"])
def trace_status(tx_hash: str) -> Dict[str, Any]:
    """Confirm a mined on-chain transaction (read receipt back from Anvil)."""
    normalized = tx_hash.lower().strip()
    if not normalized.startswith("0x"):
        raise HTTPException(status_code=400, detail="Invalid transaction hash")
    try:
        tx = _rpc("eth_getTransactionByHash", [normalized])
        receipt = _rpc("eth_getTransactionReceipt", [normalized]) or {}
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found on chain")
        block = int(tx.get("blockNumber", "0x0"), 16) if tx.get("blockNumber") else 0
        receipt_status = "0x1" == receipt.get("status") if receipt else "pending"
        return {
            "status": "mined" if receipt else "pending",
            "tx_hash": normalized,
            "block_number": block,
            "from": tx.get("from"),
            "to": tx.get("to"),
            "gas_used": int(receipt.get("gasUsed", "0x0"), 16) if receipt.get("gasUsed") else 0,
            "receipt_status": receipt_status,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"RPC lookup failed: {e}")
