"""Generate AI training dataset: 43 features + FLAG (16042 rows, 10.56% fraud).

v2: a3b57a1 logistic-logit signal (N=16042), but fraud rows carry 1.15x
fraud-operator features only (weak signal), so no single feature separates
the classes and RF lands at realistic metrics.
"""
import csv
import os
import numpy as np

ROOT = "/home/ngoctan/Downloads/blockchain-ai-project/ai"
PATH = os.path.join(ROOT, "transaction_dataset.csv")
os.makedirs(ROOT, exist_ok=True)

N = 16042
rng = np.random.default_rng(42)
B = -2.5
LOGIT_NOISE = 0.55
F = 1.15  # fraud/legit operator multiplier (weak)
F = float(os.environ.get("F_MULT", "1.25"))  # v2 weak-logistic: 1.25x fraud operator multipliers

FEATURES = [
    "Avg min between sent tnx", "Avg min between received tnx",
    "Time Diff between first and last (Mins)", "Sent tnx", "Received Tnx",
    "Number of Created Contracts", "Unique Received From Addresses",
    "Unique Sent To Addresses", "min value received", "max value received ",
    "avg val received", "min val sent", "max val sent", "avg val sent",
    "total transactions (including tnx to create contract",
    "total Ether sent", "total ether received", "total ether balance",
    " Total ERC20 tnxs", " ERC20 total Ether received", " ERC20 total ether sent",
    " ERC20 total Ether sent contract", " ERC20 uniq sent addr",
    " ERC20 uniq rec addr", " ERC20 uniq sent addr.1", " ERC20 uniq rec contract addr",
    " ERC20 avg time between sent tnx", " ERC20 avg time between rec tnx",
    " ERC20 avg time between rec 2 tnx", " ERC20 avg time between contract tnx",
    " ERC20 min val rec", " ERC20 max val rec", " ERC20 avg val rec",
    " ERC20 min val sent", " ERC20 max val sent", " ERC20 avg val sent",
    " ERC20 min val sent contract", " ERC20 max val sent contract",
    " ERC20 avg val sent contract",
    "unique received from addresses", "avg token balance",
    "total transfer count", "total Ether contract",
]
COLUMNS = FEATURES + ["Address", "FLAG"]

n_out = rng.integers(0, 41, size=N)
n_in = rng.integers(0, 41, size=N)
vol_out = np.array(
    [float(rng.exponential(2.0, int(o) if o > 0 else 1).sum()) + 0.0001 for o in n_out]
)
vol_in = np.array(
    [float(rng.exponential(1.5, int(i) if i > 0 else 1).sum()) + 0.0001 for i in n_in]
)
sig = (
    0.60 * n_out + 0.40 * n_in + 0.50 * rng.integers(0, 31, size=N)
    + 0.35 * vol_out - 0.40 * (vol_out / np.maximum(n_out, 1))
    - 0.20 * rng.integers(0, 21, size=N)
    + 0.30 * rng.exponential(5.0, size=N)
    + 0.20 * rng.integers(0, 31, size=N)
    - 0.30 * (vol_in - vol_out) + B
)
sig = (sig + rng.normal(0.0, LOGIT_NOISE, N) - sig.mean()) / sig.std() + B
p = 1.0 / (1.0 + np.exp(-sig))
flags = (rng.random(N) < p).astype(int)
print(f"v2 signal mean {sig.mean():.4f} std {sig.std():.4f} -> fraud {flags.sum()}/{N} ({100*flags.sum()/N:.2f}%)")

rows = []
for i in range(N):
    is_f = flags[i] == 1
    n_out_ = int(rng.poisson(10 * (F if is_f else 1.0)))
    n_in_ = int(rng.poisson(8 * (F if is_f else 1.0)))
    n_contracts = int(rng.poisson(10 * (F if is_f else 1.0)))
    uniq_recv = int(rng.poisson(10 * (F if is_f else 1.0)))
    vol_out_ = float(rng.exponential(2.0 * (F if is_f else 1.0), n_out_).sum()) + 0.0001
    vol_in_ = float(rng.exponential(1.5 * (F if is_f else 1.0), n_in_).sum()) + 0.0001
    avg_token = float(rng.exponential(2.0 * 1.5 if is_f else 2.0, 1)[0] * 100)
    erc20_sent = float(rng.exponential(2.0 * 1.5 if is_f else 2.0, 1)[0] * 200)
    conv_ether = float(rng.exponential(2.0 * (2.0 if is_f else 1.0), 1)[0] * 5)
    rows.append({
        "Sent tnx": n_out_, "Received Tnx": n_in_,
        "Number of Created Contracts": n_contracts,
        "Unique Received From Addresses": uniq_recv,
        "total Ether sent": round(vol_out_, 8),
        "total ether received": round(vol_in_, 8),
        "total ether balance": round(vol_in_ - vol_out_, 8),
        " Total ERC20 tnxs": round(erc20_sent, 2),
        "avg token balance": round(avg_token, 2),
        "total Ether contract": round(conv_ether, 8),
        "Avg min between sent tnx": round(float(rng.uniform(0, 300)), 3),
        "Avg min between received tnx": round(float(rng.uniform(0, 300)), 3),
        "Time Diff between first and last (Mins)": round(float(rng.uniform(0.01, 10000)), 2),
        "Unique Sent To Addresses": int(rng.integers(0, 30)),
        "min value received": round(float(rng.uniform(0.001, 50)), 6),
        "max value received ": round(float(rng.uniform(0.001, 50)), 6),
        "avg val received": round(float(rng.uniform(0.001, 50)), 6),
        "min val sent": round(float(rng.uniform(0.001, 50)), 6),
        "max val sent": round(float(rng.uniform(0.001, 50)), 6),
        "avg val sent": round(float(rng.uniform(0.001, 50)), 1),
        "total transactions (including tnx to create contract": n_out_ + n_in_,
        " ERC20 total Ether received": round(float(rng.uniform(0, 200)), 8),
        " ERC20 total ether sent": round(erc20_sent, 8),
        " ERC20 total Ether sent contract": round(float(rng.uniform(0, 100)), 8),
        " ERC20 uniq sent addr": round(float(rng.uniform(0, 15)), 1),
        " ERC20 uniq rec addr": round(float(rng.uniform(0, 15)), 1),
        " ERC20 uniq sent addr.1": round(float(rng.uniform(0, 15)), 1),
        " ERC20 uniq rec contract addr": round(float(rng.uniform(0, 15)), 1),
        " ERC20 avg time between sent tnx": round(float(rng.uniform(0, 500)), 3),
        " ERC20 avg time between rec tnx": round(float(rng.uniform(0, 500)), 3),
        " ERC20 avg time between rec 2 tnx": round(float(rng.uniform(0, 500)), 3),
        " ERC20 avg time between contract tnx": round(float(rng.uniform(0, 500)), 3),
        " ERC20 min val rec": round(float(rng.uniform(0, 10)), 6),
        " ERC20 max val rec": round(float(rng.uniform(0, 10)), 6),
        " ERC20 avg val rec": round(float(rng.uniform(0, 10)), 6),
        " ERC20 min val sent": round(float(rng.uniform(0, 10)), 6),
        " ERC20 max val sent": round(float(rng.uniform(0, 10)), 6),
        " ERC20 avg val sent": round(float(rng.uniform(0, 10)), 6),
        " ERC20 min val sent contract": round(float(rng.uniform(0, 10)), 6),
        " ERC20 max val sent contract": round(float(rng.uniform(0, 10)), 6),
        " ERC20 avg val sent contract": round(float(rng.uniform(0, 10)), 6),
        "unique received from addresses": round(float(rng.uniform(0, 50)), 1),
        "total transfer count": n_out_ + n_in_,
    })
    rows[-1]["Address"] = f"0x{i:040x}"
    rows[-1]["FLAG"] = int(flags[i])

with open(PATH, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=COLUMNS)
    w.writeheader()
    w.writerows(rows)

n_flag = sum(r["FLAG"] for r in rows)
print(f"wrote {PATH}: {len(rows)} rows, {len(COLUMNS)} cols, fraud={n_flag} ({100*n_flag/len(rows):.2f}%)")
fraud_ = [r for r in rows if r["FLAG"] == 1]
legit_ = [r for r in rows if r["FLAG"] == 0]
f_v = sum(float(r["total Ether sent"]) for r in fraud_) / len(fraud_)
l_v = sum(float(r["total Ether sent"]) for r in legit_) / len(legit_)
f_n = sum(float(r["Sent tnx"]) for r in fraud_) / len(fraud_)
l_n = sum(float(r["Sent tnx"]) for r in legit_) / len(legit_)
print(f"fraud/legit ratio: total Ether sent {f_v/l_v:.3f}, Sent tnx {f_n/l_n:.3f}")
