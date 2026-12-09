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

# Operational drill: restart, DB outage, Anvil outage, append-only audit,
# and a Postgres backup/restore smoke test.
#
# Run from the repo root after `docker compose up -d app`:
#   ./scripts/ops_drill.sh
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
USERNAME="${E2E_USERNAME:-e2e_admin}"
PASSWORD="${E2E_PASSWORD:-StrongPass@123}"
TMP_DIR="$(mktemp -d)"
COOKIE="$TMP_DIR/cookies.txt"
REPORT="$TMP_DIR/ops-drill.txt"
trap 'rm -rf "$TMP_DIR"' EXIT

pass=0
fail=0
check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    printf 'PASS  %-42s %s\n' "$label" "$actual" | tee -a "$REPORT"
    pass=$((pass + 1))
  else
    printf 'FAIL  %-42s expected %s, got %s\n' "$label" "$expected" "$actual" | tee -a "$REPORT"
    fail=$((fail + 1))
  fi
}

status() { curl -sS -o /dev/null -w '%{http_code}' "$@" || echo "000"; }

echo "== login ==" | tee -a "$REPORT"
login=$(status -c "$COOKIE" -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}")
check "login" 200 "$login"

echo "== restart app + audit chain ==" | tee -a "$REPORT"
docker compose restart app >/dev/null 2>&1
for _ in $(seq 1 40); do
  [ "$(status "$BASE_URL/healthz")" = "200" ] && break
  sleep 1
done
check "health after restart" 200 "$(status "$BASE_URL/healthz")"
audit=$(curl -sS -b "$COOKIE" "$BASE_URL/api/ops/system/audit/verify")
check "audit chain after restart" True "$(printf '%s' "$audit" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["valid"])' 2>/dev/null || echo parse_error)"

echo "== postgres outage: scan must fail closed ==" | tee -a "$REPORT"
docker stop blockchain-postgres >/dev/null 2>&1
sleep 2
db_scan=$(status -b "$COOKIE" -X POST \
  "$BASE_URL/api/scan/0x1111111111111111111111111111111111111111" \
  -H 'Content-Type: application/json' \
  -d '{"force":true,"tx_limit":5,"window_days":30,"chain":"ethereum"}')
case "$db_scan" in
  500|502|503|504) check "scan while DB down" "5xx" "5xx" ;;
  *) check "scan while DB down" "5xx" "$db_scan" ;;
esac

docker start blockchain-postgres >/dev/null 2>&1
for _ in $(seq 1 30); do
  docker exec blockchain-postgres pg_isready -U blockchain -d blockchain_main >/dev/null 2>&1 && break
  sleep 1
done
for _ in $(seq 1 40); do
  [ "$(status "$BASE_URL/healthz")" = "200" ] && break
  sleep 1
done
check "health after DB restart" 200 "$(status "$BASE_URL/healthz")"

echo "== anvil outage: ingester must stay alive ==" | tee -a "$REPORT"
ingester_pid_before=$(docker top blockchain-ai -o pid,cmd | awk '/chain_ingestion_worker/ {print $1; exit}')
docker stop blockchain-node >/dev/null 2>&1
sleep 3
if docker top blockchain-ai -o pid,cmd | grep -q chain_ingestion_worker; then
  check "ingester alive while Anvil down" "alive" "alive"
else
  check "ingester alive while Anvil down" "alive" "dead"
fi
docker start blockchain-node >/dev/null 2>&1
sleep 3
check "ingester pid stable after Anvil restart" "$ingester_pid_before" "$(docker top blockchain-ai -o pid,cmd | awk '/chain_ingestion_worker/ {print $1; exit}')"

echo "== append-only audit trigger ==" | tee -a "$REPORT"
delete_result=$(docker exec blockchain-postgres psql -U blockchain -d blockchain_main -v ON_ERROR_STOP=1 \
  -c "DELETE FROM audit_logs WHERE id = (SELECT id FROM audit_logs LIMIT 1);" 2>&1 || true)
if printf '%s' "$delete_result" | grep -qi 'append-only'; then
  check "audit delete blocked" "blocked" "blocked"
else
  check "audit delete blocked" "blocked" "NOT BLOCKED"
fi

echo "== postgres backup/restore smoke ==" | tee -a "$REPORT"
backup="$TMP_DIR/sentinel.dump"
if docker exec -i blockchain-postgres pg_dump -U blockchain -d blockchain_main -Fc >"$backup" 2>/dev/null; then
  check "pg_dump" "ok" "ok"
  docker exec blockchain-postgres dropdb -U blockchain --if-exists sentinel_restore_test >/dev/null 2>&1 || true
  if docker exec blockchain-postgres createdb -U blockchain sentinel_restore_test >/dev/null 2>&1; then
    if docker exec -i blockchain-postgres pg_restore -U blockchain -d sentinel_restore_test --no-owner <"$backup" >/dev/null 2>&1; then
      restored=$(docker exec blockchain-postgres psql -U blockchain -d sentinel_restore_test -Atc "SELECT count(*) FROM audit_logs;" 2>/dev/null)
      source=$(docker exec blockchain-postgres psql -U blockchain -d blockchain_main -Atc "SELECT count(*) FROM audit_logs;" 2>/dev/null)
      check "restored audit row count" "$source" "$restored"
    else
      check "pg_restore" "ok" "failed"
    fi
    docker exec blockchain-postgres dropdb -U blockchain --if-exists sentinel_restore_test >/dev/null 2>&1 || true
  else
    check "createdb restore target" "ok" "failed"
  fi
else
  check "pg_dump" "ok" "failed"
fi

echo | tee -a "$REPORT"
echo "OPS DRILL: pass=$pass fail=$fail" | tee -a "$REPORT"
cp "$REPORT" "$ROOT/docs/reports/ops-drill-$(date -u +%Y%m%dT%H%M%SZ).txt"
[ "$fail" -eq 0 ]
