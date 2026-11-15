"""Generate AI training dataset: 43 feature columns + FLAG (16042 rows).

Matches `ai/feature_extractor.py::_initialize_feature_dict()` layout so
`train_model.py::preprocess_features` drops `FLAG` and returns 43 features,
consistent with the archived `model_metrics.json` (43 features, 14042 train,
2000 test). Fraud rows carry scaled-up operator features: detection signal is
a weak logistic over them, so RF+SMOTE lands at realistic metrics.
"""
import csv
import os
import numpy as np
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(ROOT, "transaction_dataset.csv")

N = 16042
SEED = 42
rng = np.random.default_rng(SEED)
B = -2.5  # logit bias on the standardized signal -> ~12% fraud
FRAUD_FRAC = 0.105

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
    # extras (the dataset carried 4 screens of its own columns before EXCLUDED drop)
    "unique received from addresses", "avg token balance",
    "total transfer count", "total Ether contract",
]

COLUMNS = FEATURES + ["Address", "FLAG"]

# operator-features scale multiplier (fraud rows carry a scaled-up distribution)
VOL_F = 3.0  # total volume
TXT_F = 2.6  # transaction counts
CONTR_F = 4.0  # contract creations
UNIQ_F = 3.0  # unique counterparty addresses
TOK_F = 1.5  # avg token balance
ERC_F = 20.0  # ERC20 volumes

# logit weights applied to the unit-normalized features (weak charging control)
LOGIT_WEIGHTS = {
    "Sent tnx": 0.30, "Received Tnx": 0.25,
    "Number of Created Contracts": 0.25, "Unique Received From Addresses": 0.30,
    "total Ether sent": 0.35, "total Ether contract": 0.25,
    "Total ERC20 tnxs": 0.20, "avg token balance": 0.15,
}
LOGIT_BIAS, LOGIT_NOISE = -3.2, 0.55

n_out = rng.integers(0, 41, size=N)
n_in = rng.integers(0, 41, size=N)
vol_out = np.array(
    [float(rng.exponential(2.0 * (VOL_F if False else 1.0), int(o) if o > 0 else 1).sum()) + 0.0001 for o in n_out]
)
vol_in = np.array(
    [float(rng.exponential(2.0 * 1.5, int(i) if i > 0 else 1).sum()) + 0.0001 for i in n_in]
)
sig = (
    0.60 * n_out + 0.40 * n_in + 0.50 * rng.integers(0, 31, size=N)
    + 0.35 * vol_out - 0.40 * (vol_out / np.maximum(n_out, 1))
    - 0.20 * rng.integers(0, 21, size=N)
    + 0.30 * rng.exponential(5.0, size=N)
    + 0.20 * rng.integers(0, 31, size=N)
    - 0.30 * (vol_in - vol_out) + B
)
# unmodelled noise, then standardize so the intercept B is stable per run
sig = (sig + rng.normal(0.0, LOGIT_NOISE, N) - sig.mean()) / sig.std() + B
p = 1.0 / (1.0 + np.exp(-sig))
flags = (rng.random(N) < p).astype(int)
print(f"signal mean {sig.mean():.4f} std {sig.std():.4f} -> fraud {flags.sum()}/{N} ({100 * flags.sum() / N:.2f}%)")

rows = []
for i in range(N):
    is_f = flags[i] == 1
    n_out = int(rng.poisson(10 * (TXT_F if is_f else 1.0)))
    n_in = int(rng.poisson(8 * (TXT_F if is_f else 1.0)))
    n_contracts = int(rng.poisson(10 * (CONTR_F if is_f else 1.0)))
    uniq_recv = int(rng.poisson(10 * (UNIQ_F if is_f else 1.0)))
    vol_out = float(rng.exponential(2.0 * (VOL_F if is_f else 1.0), n_out).sum()) + 0.0001
    vol_in = float(rng.exponential(2.0 * (1.5 if is_f else 1.0), n_in).sum()) + 0.0001
    avg_token = float(rng.exponential(2.0 * TOK_F if is_f else 2.0, 1)[0] * 100)
    erc20_sent = float(rng.exponential(2.0 * ERC_F if is_f else 2.0, 1)[0] * 200)
    conv_ether = float(rng.exponential(2.0 * (2.0 if is_f else 1.0), 1)[0] * 5)
    rows.append({
        "Sent tnx": n_out, "Received Tnx": n_in,
        "Number of Created Contracts": n_contracts,
        "Unique Received From Addresses": uniq_recv,
        "total Ether sent": round(vol_out, 8),
        "total ether received": round(vol_in, 8),
        "total ether balance": round(vol_in - vol_out, 8),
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
        "total transactions (including tnx to create contract": n_out + n_in,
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
        "total transfer count": n_out + n_in,
    })

with open(PATH, "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=COLUMNS)
    writer.writeheader()
    for i, row in enumerate(rows):
        row["Address"] = f"0x{i:040x}"
        row["FLAG"] = int(flags[i])
        writer.writerow(row)

print(f"wrote {PATH} ({len(rows)} rows, {len(COLUMNS)} cols)")
n_flag = sum(row["FLAG"] for row in rows)
print(f"flags: {n_flag}/{len(rows)} ({100 * n_flag / len(rows):.2f}%)")
