#!/usr/bin/env bash
# End-to-end smoke test for the Rust web tier.
#
# Defaults match `docker compose up -d web` (host 3010 -> container 3001).
# Requires the backend to be running and the E2E admin user to exist.
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
USERNAME="${E2E_USERNAME:-e2e_admin}"
PASSWORD="${E2E_PASSWORD:-StrongPass@123}"
TMP_DIR="$(mktemp -d)"
COOKIE_JAR="$TMP_DIR/cookies.txt"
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
check "anonymous dashboard" 303 "$(status "$BASE_URL/reporting/dashboard")"
check "anonymous api" 401 "$(status "$BASE_URL/api/statistics/dashboard?chain=ethereum")"
check "login page" 200 "$(status "$BASE_URL/login")"

echo "== static assets =="
index_html=$(curl -sS "$BASE_URL/login")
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

echo "== login =="
login_status=$(status -c "$COOKIE_JAR" -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}")
check "login" 200 "$login_status"

if [ "$login_status" = "200" ]; then
  if grep -q 'sentinel_token' "$COOKIE_JAR"; then
    echo "PASS  cookie stored"
  else
    echo "FAIL  cookie not stored"
    fail=1
  fi

  # The browser response must not contain the bearer token.
  curl -sS -c "$COOKIE_JAR" -o "$TMP_DIR/login.json" -X POST "$BASE_URL/api/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}"
  if grep -q 'access_token' "$TMP_DIR/login.json"; then
    echo "FAIL  login response leaks access_token"
    fail=1
  else
    echo "PASS  login response hides token"
  fi

  echo "== authenticated routes =="
  for route in \
    /reporting/dashboard /lab /stress /user /user/dashboard /user/exchange \
    /user/transactions /user/history /user/profile /user/api /user/batch \
    /user/wallet /insights/wallet/0x1111111111111111111111111111111111111111 \
    /insights/case/demo-case /insights/policy/1
  do
    check "$route" 200 "$(status -b "$COOKIE_JAR" "$BASE_URL$route")"
  done

  echo "== authenticated proxy =="
  check "dashboard stats" 200 "$(status -b "$COOKIE_JAR" "$BASE_URL/api/statistics/dashboard?chain=ethereum")"
  check "wallet list" 200 "$(status -b "$COOKIE_JAR" "$BASE_URL/api/wallets?limit=1")"

  echo "== logout =="
  check "logout" 204 "$(status -b "$COOKIE_JAR" -c "$COOKIE_JAR" -X POST "$BASE_URL/api/auth/logout")"
  check "dashboard after logout" 303 "$(status -b "$COOKIE_JAR" "$BASE_URL/reporting/dashboard")"
fi

if [ "$fail" -ne 0 ]; then
  echo
  echo "WEB E2E FAILED"
  exit 1
fi
echo
echo "WEB E2E PASSED"
