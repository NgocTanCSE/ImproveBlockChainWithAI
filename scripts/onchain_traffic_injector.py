#!/usr/bin/env python3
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
On-chain traffic injector — tự sinh giao dịch THẬT trên Anvil.

Vai trò
--------
- Build kèm dự án (scripts/ được COPY trong Dockerfile) và chạy cùng
  container khi chain node sống (được entrypoint khởi động).
- Tạo N giao dịch ngẫu nhiên (số lượng, tốc độ, mix đều ngẫu nhiên trong
  một range) — có giao dịch bình thường lẫn giao dịch nghi ngờ.
- QUAN TRỌNG: transaction KHÔNG hoàn toàn random. Mỗi lần tạo đều đi theo
  một "case archetype" có logic riêng (structuring, tumbling, round-number,
  blacklisted, normal-flow…), số tiền và người nhận bị ràng buộc bởi logic
  của archetype đó.

Ground truth
------------
Mỗi case ghi lại {case, threat, txs[]} ra stdout (JSONL) để pipeline phát
hiện (scanner / stress) đo được độ chính xác.

Cấu hình (env)
---------------
  BLOCKCHAIN_RPC_URL          RPC của Anvil (default http://127.0.0.1:8545)
  INJECTOR_KEY                private key tài khoản #0 Anvil (default = anvil default)
  INJECTOR_SENDERS            số tài khoản funded dùng làm nguồn (default 5)
  INJECTOR_COUNT              tổng tx (default: ngẫu nhiên 200–500)
  INJECTOR_RATE_PER_MIN       tốc độ (default: ngẫu nhiên 30–80)
  INJECTOR_BLACKLIST_ADDR     địa chỉ đích "đáng ngờ" (default = sink address)
  INJECTOR_RUN_ONCE           "1" để chạy 1 lượt rồi thoát (dùng test)

Sử dụng
-------
  python scripts/onchain_traffic_injector.py [--count 300 --rate 50 --once]
"""
from __future__ import annotations

import argparse
import json
import os
import random
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

# Anvil default account #0 (được funding 10,000 ETH khi chạy --accounts 10000)
DEFAULT_RPC = os.environ.get("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545")
DEFAULT_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
DEFAULT_BLACKLIST = "0x000000000000000000000000000000000000dEaD"

REPORT_THRESHOLD_ETH = 1.0  # ngưỡng khai báo — structuring giữ dưới mức này

# Một planned tx: (sender, receiver, value_wei)
PlannedTx = Tuple[str, str, int]


class Rpc:
    """Minimal JSON-RPC over HTTP (stdlib only — không thêm dependency)."""

    def __init__(self, url: str):
        self.url = url

    def call(self, method: str, params: List[Any] | None = None) -> Any:
        body = json.dumps({"jsonrpc": "2.0", "method": method, "params": params or [], "id": 1}).encode()
        req = urllib.request.Request(self.url, data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            out = json.loads(resp.read().decode())
        if "error" in out and out["error"]:
            raise RuntimeError(f"{method} error: {out['error']}")
        return out.get("result")

    def accounts(self) -> List[str]:
        return self.call("eth_accounts")

    def unlock(self, address: str, key: str) -> None:
        # Anvil giữ key nội bộ; unlock cho nó sign server-side (không cần lib crypto)
        self.call("personal_unlockAccount", [address, "", 0])

    def nonce(self, address: str) -> int:
        return int(self.call("eth_getTransactionCount", [address, "latest"]), 16)

    def send_managed(
        self,
        sender: str,
        to: str,
        value_wei: int,
        nonce: int,
        *,
        data: str = "",
    ) -> str:
        """eth_sendTransaction cho account do Anvil quản lý (nó sign bằng key nội bộ,
        không cần unlock). Gửi với nonce đã tính toán bên ngoài để tránh 'nonce too low'
        khi burst nhiều tx cùng sender."""
        return self.send(sender, to, value_wei, nonce, data=data)

    def send(
        self, sender: str, to: str, value_wei: int, nonce: int, *, data: str = ""
    ) -> str:
        payload = {
            "from": sender,
            "to": to,
            "value": hex(value_wei),
            "nonce": hex(nonce),
            "gas": hex(50000 if data else 21000),
        }
        if data:
            payload["data"] = data
        return self.call("eth_sendTransaction", [payload])

    def set_balance(self, address: str, value_wei: int) -> None:
        self.call("anvil_setBalance", [address, hex(value_wei)])

    def impersonate(self, address: str) -> None:
        self.call("anvil_impersonateAccount", [address])


def wei(eth: float) -> int:
    return int(eth * 1e18)


# ---------------------------------------------------------------------------
# Case archetypes — mỗi case trả [(sender, receiver, wei)] và 1 bản ghi log.
# Logic: số tiền & đích bị ràng buộc bởi archetype (không phải random thuần).
# ---------------------------------------------------------------------------

def _pick(accounts: List[str], rng: random.Random, exclude: str | None = None) -> str:
    pool = [a for a in accounts if a != exclude] or accounts
    return rng.choice(pool)


def case_normal(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    to = _pick(accounts, rng)
    amt = round(rng.uniform(0.01, 5.0), 4)
    sender = _pick(accounts, rng, to)
    log = {"case": "normal", "threat": False, "sender": sender, "to": to, "amount_eth": amt}
    return [(sender, to, wei(amt))], log


def case_normal_flow(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    a, b, c = rng.sample(accounts, 3)
    amt = round(rng.uniform(0.05, 2.0), 4)
    log = {"case": "normal_flow", "threat": False, "hops": 2, "amount_eth": amt, "path": [a, b, c]}
    return [(a, b, wei(amt)), (b, c, wei(amt))], log


def case_structuring(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    """Smurfing: burst 4–8 tx từ 1 sender đến 1 receiver, mỗi cái dưới ngưỡng."""
    sender = _pick(accounts, rng)
    receiver = _pick(accounts, rng, sender)
    n = rng.randint(4, 8)
    amounts = [round(rng.uniform(0.85, 0.98) * REPORT_THRESHOLD_ETH, 4) for _ in range(n)]
    log = {"case": "structuring", "threat": True, "burst": n,
           "sender": sender, "receiver": receiver, "amounts_eth": amounts}
    return [(sender, receiver, wei(a)) for a in amounts], log


def case_tumbling(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    """Tumbling: 3–5 hop qua tài khoản trung gian để che nguồn gốc."""
    path = rng.sample(accounts, rng.randint(4, 6))
    amounts = [round(rng.uniform(0.05, 0.3), 4) for _ in range(len(path) - 1)]
    log = {"case": "tumbling", "threat": True, "hops": len(path) - 1,
           "amounts_eth": amounts, "path": path}
    return [(path[i], path[i + 1], wei(a)) for i, a in enumerate(amounts)], log


def case_round_number(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    """Round-number transfer: khoản lớn giá trị tròn (10/25/50/100 ETH) → tài khoản mới."""
    sender = _pick(accounts, rng)
    to = _pick(accounts, rng, sender)
    amt = float(rng.choice([10.0, 25.0, 50.0, 100.0]))
    log = {"case": "round_number", "threat": True, "sender": sender, "to": to, "amount_eth": amt}
    return [(sender, to, wei(amt))], log


def case_blacklisted(accounts: List[str], rng: random.Random, bad: str) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    sender = _pick(accounts, rng)
    amt = round(rng.uniform(0.5, 20.0), 4)
    log = {"case": "blacklisted", "threat": True, "sender": sender, "to": bad, "amount_eth": amt}
    return [(sender, bad, wei(amt))], log


def case_high_risk(accounts: List[str], rng: random.Random) -> Tuple[List[PlannedTx], Dict[str, Any]]:
    sender = _pick(accounts, rng)
    to = _pick(accounts, rng, sender)
    amt = round(rng.uniform(20.0, 80.0), 4)
    log = {"case": "high_risk", "threat": True, "sender": sender, "to": to, "amount_eth": amt}
    return [(sender, to, wei(amt))], log


# (tên case, weight) — mix có trọng số, không uniform ngẫu nhiên
CASE_WEIGHTS: List[Tuple[str, int]] = [
    ("normal", 35),
    ("normal_flow", 15),
    ("structuring", 15),
    ("tumbling", 12),
    ("round_number", 10),
    ("blacklisted", 8),
    ("high_risk", 5),
]


def build_plan(accounts: List[str], count: int, rng: random.Random, blacklist_addr: str) -> Tuple[List[PlannedTx], List[Dict[str, Any]]]:
    """Tạo kế hoạch giao dịch theo mix có trọng số; mỗi case có logic riêng."""
    producers = {
        "normal": lambda: case_normal(accounts, rng),
        "normal_flow": lambda: case_normal_flow(accounts, rng),
        "structuring": lambda: case_structuring(accounts, rng),
        "tumbling": lambda: case_tumbling(accounts, rng),
        "round_number": lambda: case_round_number(accounts, rng),
        "blacklisted": lambda: case_blacklisted(accounts, rng, blacklist_addr),
        "high_risk": lambda: case_high_risk(accounts, rng),
    }
    names = [c for c, _ in CASE_WEIGHTS]
    weights = [w for _, w in CASE_WEIGHTS]

    plan: List[PlannedTx] = []
    logs: List[Dict[str, Any]] = []
    while len(plan) < count:
        pick = rng.choices(names, weights=weights, k=1)[0]
        txs, log = producers[pick]()
        plan.extend(txs)
        logs.append(log)
    return plan[:count], logs


def emit(logs: List[Dict[str, Any]]) -> None:
    """Ghi ground-truth (JSONL) để đo độ chính xác phát hiện."""
    for log in logs:
        print(json.dumps({"ground_truth": log}))


DEFAULT_STATE_FILE = os.environ.get("SCENARIO_STATE_FILE", "/data/scenario_state.json")


def write_scenario_state(path: str, scenario_id: str, *, reset: bool, ttl: int) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "scenario_id": scenario_id,
        "reset": bool(reset),
        "expires_at": time.time() + max(10, ttl),
    }
    tmp = target.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload), encoding="utf-8")
    tmp.replace(target)


def run_scenario(args: argparse.Namespace) -> int:
    """Inject a scenario's exact from/to/value graph using Anvil impersonation."""
    from app.scenario_loader import get_scenario

    scenario = get_scenario(args.scenario_id)
    rpc = Rpc(args.rpc)
    write_scenario_state(
        args.state_file,
        scenario["id"],
        reset=args.reset,
        ttl=args.scenario_ttl,
    )
    emit(
        [
            {
                "scenario_id": scenario["id"],
                "expected": scenario["expected"],
            }
        ]
    )
    if args.reset:
        # Give the ingester a poll to move its checkpoint past old blocks.
        time.sleep(args.reset_delay)

    nonces: Dict[str, int] = {}
    funded: set[str] = set()

    def next_nonce(sender: str) -> int:
        if sender not in nonces:
            nonces[sender] = rpc.nonce(sender)
        nonce = nonces[sender]
        nonces[sender] = nonce + 1
        return nonce

    sent = 0
    for tx in scenario["transactions"]:
        sender = tx["from"]
        receiver = tx["to"]
        if sender not in funded:
            rpc.set_balance(sender, wei(100.0))
            rpc.impersonate(sender)
            funded.add(sender)
        value_wei = wei(float(tx["value_eth"]))
        marker = "0x" + scenario["id"].encode("utf-8").hex()
        try:
            tx_hash = rpc.send_managed(
                sender, receiver, value_wei, next_nonce(sender), data=marker
            )
            sent += 1
            print(
                json.dumps(
                    {
                        "event": "tx",
                        "scenario_id": scenario["id"],
                        "from": sender,
                        "to": receiver,
                        "amount_eth": float(tx["value_eth"]),
                        "tx_hash": tx_hash,
                    }
                )
            )
        except Exception as exc:  # noqa: BLE001
            print(
                f"[injector] scenario send failed ({sender}->{receiver}): {exc}",
                file=sys.stderr,
            )
    print(
        f"[injector] scenario={scenario['id']} sent={sent} "
        f"planned={len(scenario['transactions'])}",
        file=sys.stderr,
    )
    return 0 if sent == len(scenario["transactions"]) else 1


def run(args: argparse.Namespace) -> int:
    if args.scenario_id:
        return run_scenario(args)
    rpc = Rpc(args.rpc)
    accounts = rpc.accounts()
    if not accounts:
        print("ERROR: no accounts returned from node", file=sys.stderr)
        return 1

    rng = random.Random(args.seed if args.seed is not None else int(time.time()))
    plan, logs = build_plan(accounts, args.count, rng, args.blacklist_addr)
    emit(logs)

    # Anvil tự sign cho các account nó quản lý (không cần personal_unlockAccount).
    # Bộ đếm nonce nội bộ theo sender — tránh "nonce too low" khi burst nhiều tx.
    nonces: Dict[str, int] = {}

    def next_nonce(sender: str) -> int:
        if sender not in nonces:
            nonces[sender] = rpc.nonce(sender)
        n = nonces[sender]
        nonces[sender] = n + 1
        return n

    print(f"[injector] node={args.rpc} accounts={len(accounts)} plan={len(plan)} "
          f"rate={args.rate}/min threat_cases={sum(1 for l in logs if l.get('threat'))}", file=sys.stderr)

    sent = 0
    start = time.time()
    for sender, receiver, value in plan:
        try:
            rpc.send_managed(sender, receiver, value, next_nonce(sender))
            sent += 1
            print(json.dumps({"event": "tx", "from": sender, "to": receiver,
                             "amount_eth": round(value / 1e18, 4)}))
        except Exception as exc:  # noqa: BLE001
            print(f"[injector] send failed ({sender}->{receiver}): {exc}", file=sys.stderr)
        if sent and sent % max(1, args.rate) == 0:
            time.sleep(60.0)

    print(f"[injector] done sent={sent} elapsed={time.time() - start:.1f}s", file=sys.stderr)
    return 0


def parse_args(argv: List[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="On-chain traffic injector (Anvil)")
    p.add_argument("--rpc", default=DEFAULT_RPC)
    p.add_argument("--key", default=DEFAULT_KEY)
    p.add_argument("--count", type=int, default=int(os.environ.get("INJECTOR_COUNT", "0")) or None)
    p.add_argument("--rate", type=int, default=int(os.environ.get("INJECTOR_RATE_PER_MIN", "0")) or None)
    p.add_argument("--blacklist-addr", default=os.environ.get("INJECTOR_BLACKLIST_ADDR", DEFAULT_BLACKLIST))
    p.add_argument("--seed", type=int, default=None)
    p.add_argument(
        "--scenario-id",
        default=os.environ.get("INJECTOR_SCENARIO_ID"),
        help="inject a deterministic scenarios/<id>.json instead of random traffic",
    )
    p.add_argument(
        "--state-file",
        default=DEFAULT_STATE_FILE,
        help="shared scenario state file read by the chain ingester",
    )
    p.add_argument(
        "--scenario-ttl",
        type=int,
        default=int(os.environ.get("SCENARIO_TTL_SECONDS", "600")),
        help="seconds the ingester should stamp new rows with the scenario id",
    )
    p.add_argument(
        "--reset-delay",
        type=float,
        default=float(os.environ.get("SCENARIO_RESET_DELAY", "2.0")),
        help="seconds to wait after requesting an ingester reset",
    )
    p.add_argument(
        "--no-reset",
        dest="reset",
        action="store_false",
        default=True,
        help="do not reset the ingestion checkpoint before injecting",
    )
    args = p.parse_args(argv)
    if args.count is None:
        args.count = random.randint(200, 500)
    if args.rate is None:
        args.rate = random.randint(30, 80)
    return args


if __name__ == "__main__":
    sys.exit(run(parse_args()))