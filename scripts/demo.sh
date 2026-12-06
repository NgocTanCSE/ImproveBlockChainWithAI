#!/usr/bin/env bash
# One-command synthetic demo: reset -> seed scenario -> scan a wallet -> evidence.
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
SCENARIO="${SCENARIO:-structuring-ring}"
WALLET="${WALLET:-0x5100000000000000000000000000000000000001}"
USERNAME="${E2E_USERNAME:-e2e_admin}"
PASSWORD="${E2E_PASSWORD:-StrongPass@123}"
TMP_DIR="$(mktemp -d)"
COOKIE="$TMP_DIR/cookies.txt"
trap 'rm -rf "$TMP_DIR"' EXIT

if [ "${SKIP_UP:-0}" != "1" ]; then
  docker compose up -d app >/dev/null
fi
for _ in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/healthz" || true)" = "200" ] && break
  sleep 1
done

login() {
  curl -sS -c "$COOKIE" -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}"
}

status=$(login)
if [ "$status" != "200" ]; then
  # Fresh volume: no users yet, so bootstrap the demo admin once. The endpoint
  # only exists when ENABLE_BOOTSTRAP_ADMIN=1 and refuses on a populated table.
  boot=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/auth/bootstrap-admin" \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$USERNAME\",\"email\":\"$USERNAME@example.com\",\"password\":\"$PASSWORD\"}")
  if [ "$boot" = "201" ]; then
    echo "bootstrapped admin: $USERNAME"
  fi
  status=$(login)
fi
if [ "$status" != "200" ]; then
  echo "login failed for $USERNAME (HTTP $status); set E2E_USERNAME/E2E_PASSWORD or seed an admin" >&2
  exit 1
fi

curl -sS -b "$COOKIE" -X POST \
  "$BASE_URL/api/ops/lab/scenarios/$SCENARIO/reset" >/dev/null 2>&1 || true
load=$(curl -sS -b "$COOKIE" -X POST \
  "$BASE_URL/api/ops/lab/scenarios/$SCENARIO/load?reset=true")
scan=$(curl -sS -b "$COOKIE" -X POST \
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
