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

"""Generate the synthetic AI training dataset (43 features + FLAG).

The dataset is synthetic: labels and the 13 "leakage" feature columns are
derived from the same latent signal. It is a benchmark fixture, not mainnet
AML data. Generation is blocked unless ``ALLOW_SYNTHETIC_DATASET=1``.

Usage:
    ALLOW_SYNTHETIC_DATASET=1 python ai/make_dataset.py
    ALLOW_SYNTHETIC_DATASET=1 python ai/make_dataset.py --provenance-only
"""
import argparse
import csv
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUTPUT = os.path.join(BASE_DIR, "transaction_dataset.csv")
PROVENANCE_PATH = os.path.join(BASE_DIR, "DATASET_PROVENANCE.json")

GENERATOR_ID = "synthetic_logistic_v2"
SEED = 42
F_MULT_DEFAULT = 1.25
N = 16042
B = -2.5
LOGIT_NOISE = 0.55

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

# Columns whose values are generated from the same latent signal as FLAG.
LEAKAGE_COLUMNS = [
    "Sent tnx",
    "Received Tnx",
    "Number of Created Contracts",
    "Unique Received From Addresses",
    "total Ether sent",
    "total ether received",
    "total ether balance",
    " Total ERC20 tnxs",
    " ERC20 total ether sent",
    "avg token balance",
    "total Ether contract",
    "total transactions (including tnx to create contract",
    "total transfer count",
]


def _generator_sha256() -> str:
    """Return the SHA-256 of this generator file at run time."""
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def build_provenance(n_rows: int, n_pos: int, f_mult: float) -> dict:
    """Build the dataset provenance manifest."""
    return {
        "generator": GENERATOR_ID,
        "synthetic": True,
        "mainnet": False,
        "n_rows": int(n_rows),
        "n_pos": int(n_pos),
        "prevalence": round(n_pos / n_rows, 6) if n_rows else 0.0,
        "leakage_columns": list(LEAKAGE_COLUMNS),
        "feature_columns": list(FEATURES),
        "generator_sha256": _generator_sha256(),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "seed": SEED,
        "f_mult": float(f_mult),
        "intended_use": "synthetic benchmark / PoC only",
        "production_ready": False,
    }


def write_provenance(path: str, n_rows: int, n_pos: int, f_mult: float) -> dict:
    """Write the provenance manifest and return it."""
    provenance = build_provenance(n_rows, n_pos, f_mult)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(provenance, handle, indent=2)
        handle.write("\n")
    return provenance


def generate_rows(f_mult: float = F_MULT_DEFAULT):
    """Generate dataset rows with the fixed seed-42 RNG sequence.

    The sequence of RNG calls is kept identical to the historical generator so
    the distribution and row count do not change.
    """
    rng = np.random.default_rng(SEED)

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

    rows = []
    for i in range(N):
        is_f = flags[i] == 1
        n_out_ = int(rng.poisson(10 * (f_mult if is_f else 1.0)))
        n_in_ = int(rng.poisson(8 * (f_mult if is_f else 1.0)))
        n_contracts = int(rng.poisson(10 * (f_mult if is_f else 1.0)))
        uniq_recv = int(rng.poisson(10 * (f_mult if is_f else 1.0)))
        vol_out_ = float(rng.exponential(2.0 * (f_mult if is_f else 1.0), n_out_).sum()) + 0.0001
        vol_in_ = float(rng.exponential(1.5 * (f_mult if is_f else 1.0), n_in_).sum()) + 0.0001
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
    return rows


def write_dataset(path: str, rows) -> None:
    """Write rows to CSV in the canonical column order."""
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)


def generate_dataset(
    output_path: str = DEFAULT_OUTPUT,
    provenance_path: str = PROVENANCE_PATH,
    f_mult: float = F_MULT_DEFAULT,
) -> dict:
    """Generate the CSV plus its provenance manifest and return the manifest."""
    rows = generate_rows(f_mult)
    write_dataset(output_path, rows)
    n_pos = sum(int(row["FLAG"]) for row in rows)
    provenance = write_provenance(provenance_path, len(rows), n_pos, f_mult)
    print(
        f"wrote {output_path}: {len(rows)} rows, {len(COLUMNS)} cols, "
        f"fraud={n_pos} ({100 * n_pos / len(rows):.2f}%)"
    )
    return provenance


def require_synthetic_permission() -> None:
    """Exit with code 2 unless explicit permission to generate synthetic data."""
    if os.environ.get("ALLOW_SYNTHETIC_DATASET") != "1":
        print(
            "ERROR: ai/transaction_dataset.csv is SYNTHETIC and must not be "
            "regenerated or used as AML production data. "
            "Set ALLOW_SYNTHETIC_DATASET=1 to regenerate the benchmark fixture.",
            file=sys.stderr,
        )
        raise SystemExit(2)


def _write_provenance_from_existing(output_path: str, provenance_path: str) -> dict:
    """Write a manifest describing an existing CSV without rewriting it."""
    with open(output_path, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    n_pos = sum(1 for row in rows if str(row.get("FLAG")) == "1")
    f_mult = float(os.environ.get("F_MULT", str(F_MULT_DEFAULT)))
    provenance = write_provenance(provenance_path, len(rows), n_pos, f_mult)
    print(f"wrote {provenance_path} for {output_path} ({len(rows)} rows, {n_pos} positive)")
    return provenance


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=DEFAULT_OUTPUT)
    parser.add_argument("--provenance", default=PROVENANCE_PATH)
    parser.add_argument("--provenance-only", action="store_true")
    args = parser.parse_args(argv)

    require_synthetic_permission()
    print(
        "WARNING: generating a synthetic benchmark dataset; labels and 13 "
        "feature columns share the same latent signal. Not for AML production.",
        file=sys.stderr,
    )
    if args.provenance_only:
        _write_provenance_from_existing(args.output, args.provenance)
    else:
        generate_dataset(args.output, args.provenance)


if __name__ == "__main__":
    main()
