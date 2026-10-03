"""Demo traffic generator that triggers AI detection on Hugging Face Spaces.

Ket noi truc tiep toi FastAPI backend (port 8000). Su dung wallet dia chi
co san trong DB (duoc seed boi seed_demo_transactions.py) de dam bao AI engine
thuc su chay phan tich thay vi tra ve risk_score=0.
"""

import time
import random
from datetime import datetime
import requests
import os

API_URL = os.getenv("API_URL", "http://127.0.0.1:8000")

# 3 hub addresses — duoc seed boi seed_demo_wallets.py + seed_demo_transactions.py
# Chung voi seed_demo_transactions.py:0x4444... (hub) va 2 blacklist addresses
HUB_ADDRESSES = [
    "0x4444444444444444444444444444444444444444",  # Hub (money laundering pattern)
    "0x0000000000000000000000000000000000000000",  # Zero address (always flagged)
    "0x0000000000000000000000000000000000000001",  # Miner/Genesis (high risk pattern)
]

# Blacklist addresses — duoc seed trong init.sql / seed_wallets.py
BLACKLIST_ADDRESSES = [
    "0x4444444444444444444444444444444444444444",
]


def generate_ai_analysis_requests():
    """Trigger AI analysis on addresses with seeded DB data."""
    # 1. Analyze hub addresses (money laundering pattern → DB has transactions)
    for hub in HUB_ADDRESSES:
        try:
            resp = requests.get(f"{API_URL}/analyze/{hub}", timeout=10)
            print(f"  Analyze {hub[:10]}...: {resp.status_code}")
        except Exception as e:
            print(f"  Analyze {hub[:10]}...: ERROR {e}")

    # 2. Analyze random wallets from DB (via /analyze/{address})
    try:
        resp = requests.get(f"{API_URL}/wallets?limit=5", timeout=5)
        if resp.status_code == 200:
            wallets = resp.json().get("wallets", [])
            for w in wallets:
                addr = w.get("address", "")
                if addr:
                    requests.get(f"{API_URL}/analyze/{addr}", timeout=5)
    except Exception:
        pass


def main():
    print("=== Demo Traffic Generator (HF Mode) ===")
    print(f"Targeting AI detection via {API_URL}/analyze")

    while True:
        try:
            generate_ai_analysis_requests()
            print(f"[{datetime.now().strftime('%H:%M:%S')}] AI analysis requests sent")
        except Exception as e:
            print(f"Traffic generation error: {e}")
        time.sleep(3)


if __name__ == "__main__":
    main()