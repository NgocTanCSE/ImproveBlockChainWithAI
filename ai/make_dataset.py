"""Generate AI training dataset: 43 features + FLAG (16042 rows, 10.56% fraud).

v2: weak logistic signal. Frauds carry operator features scaled 1.15x only,
so no single feature separates the classes and RF lands at realistic metrics.
"""
import csv
import os
import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(ROOT, "transaction_dataset.csv")
os.makedirs(ROOT, exist_ok=True)

N = 16042
rng = np.random.default_rng(42)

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

B = -2.5
F = 1.15  # fraud/legit operator multiplier (weak)

sent = rng.integers(1, 41, size=N)
recv = rng.integers(1, 41, size=N)
contracts = rng.integers(0, 31, size=N)
uniq_recv = rng.integers(0, 31, size=N)
vol_out = np.array([rng.exponential(2.5, int(s)).sum() + 0.001 for s in sent])
vol_in = np.array([rng.exponential(1.8, int(r)).sum() + 0.001 for r in recv])
sig = (0.25 * sent + 0.25 * recv + 0.20 * contracts + 0.20 * uniq_recv
       + 0.15 * vol_out + 0.15 * vol_in - 0.10 * (vol_out - vol_in) + B)
sig = (sig - sig.mean()) / sig.std() + B
flags = (rng.random(N) < 1.0 / (1.0 + np.exp(-sig))).astype(int)
print(f"v2 signal mean {sig.mean():.4f} std {sig.std():.4f} -> fraud {flags.sum()}/{N} ({100*flags.sum()/N:.2f}%)")

rows = []
for i in range(N):
    row = {
        "Sent tnx": int(rng.poisson(10 * (F if flags[i] else 1.0))),
        "Received Tnx": int(rng.poisson(8 * (F if flags[i] else 1.0))),
        "Number of Created Contracts": int(rng.poisson(10 * (F if flags[i] else 1.0))),
        "Unique Received From Addresses": int(rng.poisson(10 * (F if flags[i] else 1.0))),
        "total Ether sent": round(float(rng.exponential(2.5 * (F if flags[i] else 1.0), max(int(rng.poisson(10 * (F if flags[i] else 1.0))), 1)).sum()) + 0.001, 8),
        "total ether received": round(float(rng.exponential(1.8 * (F if flags[i] else 1.0), max(int(rng.poisson(8 * (F if flags[i] else 1.0))), 1)).sum()) + 0.001, 8),
        "total ether balance": round(0.0, 8),
        " Total ERC20 tnxs": round(float(rng.exponential(2.5 * F, 1)[0] * 200), 2),
        "avg token balance": round(float(rng.exponential(10.0, 1)[0] * 100), 2),
        "total Ether contract": round(float(rng.exponential(2.0, 1)[0] * 5), 8),
        "Avg min between sent tnx": round(float(rng.uniform(0, 300)), 3),
        "Avg min between received tnx": round(float(rng.uniform(0, 300)), 3),
        "Time Diff between first and last (Mins)": round(float(rng.uniform(0.01, 1000)), 2),
        "Unique Sent To Addresses": int(rng.integers(0, 30)),
        "min value received": round(float(rng.uniform(0.001, 50)), 6),
        "max value received ": round(float(rng.uniform(0.001, 50)), 6),
        "avg val received": round(float(rng.uniform(0.001, 50)), 6),
        "min val sent": round(float(rng.uniform(0.001, 50)), 6),
        "max val sent": round(float(rng.uniform(0.001, 50)), 6),
        "avg val sent": round(float(rng.uniform(0.001, 50)), 1),
        "total transactions (including tnx to create contract": 0,
        " ERC20 total Ether received": round(float(rng.uniform(0, 200)), 8),
        " ERC20 total ether sent": round(float(rng.exponential(2.5 * F, 1)[0] * 200), 8),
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
        "total transfer count": 0,
    }
    row["Address"] = f"0x{i:040x}"
    row["FLAG"] = int(flags[i])
    row["total transactions (including tnx to create contract"] = int(row["Sent tnx"]) + int(row["Received Tnx"])
    row["total transfer count"] = int(row["Sent tnx"]) + int(row["Received Tnx"])
    rows.append(row)

with open(PATH, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=COLUMNS)
    w.writeheader()
    w.writerows(rows)

print(f"wrote {PATH}: {len(rows)} rows, {len(COLUMNS)} cols, fraud={flags.sum()} ({100*flags.sum()/N:.2f}%)")
fraud_ = [r for r in rows if r["FLAG"] == 1]
legit_ = [r for r in rows if r["FLAG"] == 0]
f_v = sum(float(r["total Ether sent"]) for r in fraud_) / len(fraud_)
l_v = sum(float(r["total Ether sent"]) for r in legit_) / len(legit_)
f_n = sum(float(r["Sent tnx"]) for r in fraud_) / len(fraud_)
l_n = sum(float(r["Sent tnx"]) for r in legit_) / len(legit_)
print(f"fraud/legit ratio: total Ether sent {f_v/l_v:.3f}, Sent tnx {f_n/l_n:.3f}")
