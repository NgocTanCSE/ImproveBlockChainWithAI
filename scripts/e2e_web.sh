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

# End-to-end smoke test for the Rust web tier.
#
# Defaults match `docker compose up -d app` (host 3000). No browser login: the
# axum tier authenticates to FastAPI with SERVICE_USERNAME / SERVICE_PASSWORD.
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

fail=0
check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    printf 'PASS  %-34s %s\n' "$label" "$actual"
  else
    printf 'FAIL  %-34s expected %s, got %s\n' "$label" "$expected" "$actual"
    fail=1
  fi
}

status() {
  curl -sS -o /dev/null -w '%{http_code}' "$@" || echo "000"
}

echo "== public surface =="
check "healthz" 200 "$(status "$BASE_URL/healthz")"
check "dashboard" 200 "$(status "$BASE_URL/reporting/dashboard")"
check "legacy login redirect" 303 "$(status "$BASE_URL/login")"
# The SPA shell answers with 200 and the client router redirects to Scan, so the
# old trade bookmarks still resolve even without a server-side redirect.
check "legacy trade redirect" 200 "$(status "$BASE_URL/user")"
check "legacy exchange redirect" 200 "$(status "$BASE_URL/user/exchange")"
check "workspace observe" 200 "$(status "$BASE_URL/reporting/dashboard?feature=0")"
check "workspace test" 200 "$(status "$BASE_URL/reporting/dashboard?feature=22")"

echo "== static assets =="
index_html=$(curl -sS "$BASE_URL/reporting/dashboard")
for asset in $(printf '%s' "$index_html" | grep -oE '/(styles|ui)[.-][^"]+\.(css|js|wasm)' | sort -u); do
  result=$(curl -sS -o /dev/null -w '%{http_code} %{content_type}' "$BASE_URL$asset")
  asset_code=${result%% *}
  asset_type=${result#* }
  case "$asset" in
    *.css) expected_type="text/css" ;;
    *.js) expected_type="text/javascript" ;;
    *.wasm) expected_type="application/wasm" ;;
  esac
  check "$asset" 200 "$asset_code"
  case "$asset_type" in
    "$expected_type"*) echo "PASS  $asset mime ($asset_type)" ;;
    *) echo "FAIL  $asset mime expected $expected_type, got $asset_type"; fail=1 ;;
  esac
done

echo "== authenticated (service identity) =="
for route in \
  /reporting/dashboard /lab /stress \
  /insights/wallet/0x1111111111111111111111111111111111111111 \
  /insights/case/demo-case /insights/policy/1
do
  check "$route" 200 "$(status "$BASE_URL$route")"
done

echo "== proxy =="
check "dashboard stats" 200 "$(status "$BASE_URL/api/statistics/dashboard?chain=ethereum")"
check "wallet list" 200 "$(status "$BASE_URL/api/wallets?limit=1")"

if [ "$fail" -ne 0 ]; then
  echo
  echo "WEB E2E FAILED"
  exit 1
fi
echo
echo "WEB E2E PASSED"
