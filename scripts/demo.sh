#!/usr/bin/env bash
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

# One-command synthetic demo: reset -> seed scenario -> scan a wallet -> evidence.
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
SCENARIO="${SCENARIO:-structuring-ring}"
WALLET="${WALLET:-0x5100000000000000000000000000000000000001}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if [ "${SKIP_UP:-0}" != "1" ]; then
  docker compose up -d app >/dev/null
fi
for _ in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/healthz" || true)" = "200" ] && break
  sleep 1
done

curl -sS -X POST \
  "$BASE_URL/api/ops/lab/scenarios/$SCENARIO/reset" >/dev/null 2>&1 || true
load=$(curl -sS -X POST \
  "$BASE_URL/api/ops/lab/scenarios/$SCENARIO/load?reset=true")
scan=$(curl -sS -X POST \
  "$BASE_URL/api/scan/$WALLET" \
  -H 'Content-Type: application/json' \
  -d '{"force":true,"tx_limit":100,"window_days":365,"chain":"ethereum"}')

LOAD_JSON="$load" SCAN_JSON="$scan" python3 - "$SCENARIO" "$WALLET" <<'PY'
import json, os, sys
scenario, wallet = sys.argv[1], sys.argv[2]
loaded = json.loads(os.environ["LOAD_JSON"]).get("data", {})
result = json.loads(os.environ["SCAN_JSON"]).get("data", {})
print("SENTINEL DEMO // synthetic fixtures only")
print(f"scenario       : {scenario}")
print(f"wallets seeded : {loaded.get('created_wallets')}")
print(f"tx seeded      : {loaded.get('created_transactions')}")
print(f"wallet         : {wallet}")
print(f"risk score     : {result.get('risk_score')} ({result.get('risk_level')})")
print(f"model version  : {result.get('model_version')}")
print(f"policy version : {result.get('policy_version')}")
print(f"evidence id    : {result.get('evidence_id')}")
print(f"decision       : {result.get('recommended_action')}")
PY
