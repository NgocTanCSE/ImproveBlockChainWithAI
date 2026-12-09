#!/bin/bash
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


echo "=============================="
echo "STEP 1: Environment"
echo "=============================="
echo "PWD=$(pwd)"
echo "python=$(which python 2>&1)"

export SERVICE_USERNAME="${SERVICE_USERNAME:-sentinel_service}"
if [ -z "${SERVICE_PASSWORD:-}" ]; then
    SERVICE_PASSWORD="$(python -c 'import secrets; print(secrets.token_urlsafe(24))')"
    export SERVICE_PASSWORD
    echo "SERVICE_PASSWORD generated for this boot (service user: $SERVICE_USERNAME)"
fi

export PYTHONPATH="/app/backend:/app"
export PYTHONUNBUFFERED="1"
export PORT="${PORT:-7860}"

DB_HOST="${POSTGRES_HOST:-postgres}"
DB_PORT="${POSTGRES_PORT:-5432}"
DB_USER="${POSTGRES_USER:-blockchain}"
DB_PASSWORD="${POSTGRES_PASSWORD:-blockchain_main}"
DB_NAME="${POSTGRES_DB:-blockchain_main}"

if [ -z "${DATABASE_URL:-}" ]; then
    DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
    export DATABASE_URL
fi
echo "DATABASE_URL=postgresql://${DB_USER}:***@${DB_HOST}:${DB_PORT}/${DB_NAME}"

rpc_available() {
    local url
    for url in "${BLOCKCHAIN_RPC_URL:-}" "http://127.0.0.1:8545"; do
        if [ -n "$url" ] && curl -sf --max-time 3 -X POST "$url" \
            -H "Content-Type: application/json" \
            -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' >/dev/null 2>&1; then
            return 0
        fi
    done
    return 1
}

echo "=============================="
echo "STEP 2: Database readiness"
echo "=============================="
DB_READY=0
for i in $(seq 1 120); do
    if python - <<'PY' >/dev/null 2>&1
import os, psycopg2
psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=3).close()
PY
    then
        echo "Database ready after ${i} attempt(s)"
        DB_READY=1
        break
    fi
    sleep 2
done

if [ "$DB_READY" -eq 0 ]; then
    echo "DATABASE NOT READY after 240s; backend keeps retrying schema creation"
fi

mkdir -p /data

echo "=============================="
echo "STEP 3: Chain node"
echo "=============================="
ANVIL_PID=""
if [ -z "${BLOCKCHAIN_RPC_URL:-}" ] && command -v anvil >/dev/null 2>&1; then
    if rpc_available; then
        echo "Local RPC already reachable"
    else
        echo "No RPC node reachable; starting local Anvil on 127.0.0.1:8545"
        anvil --host 0.0.0.0 -p 8545 --accounts 10000 --balance 10000 >/tmp/anvil.log 2>&1 &
        ANVIL_PID=$!
        export BLOCKCHAIN_RPC_URL="http://127.0.0.1:8545"
        for i in $(seq 1 120); do
            rpc_available && break
            sleep 1
        done
    fi
else
    echo "BLOCKCHAIN_RPC_URL set or anvil missing"
fi

echo "=============================="
echo "STEP 4: Start backend"
echo "=============================="
cd /app/backend
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 2>&1 &
BPID=$!
echo "Backend PID=$BPID"

echo "=============================="
echo "STEP 5: Wait for backend"
echo "=============================="
READY=0
for i in $(seq 1 600); do
    if curl -sf http://127.0.0.1:8000/ > /dev/null 2>&1; then
        echo "Backend ready after ${i}s"
        READY=1
        break
    fi
    sleep 1
done

if [ "$READY" -eq 0 ]; then
    echo "BACKEND FAILED TO START after 600s"
    curl -s -i --max-time 5 http://127.0.0.1:8000/ 2>&1 | head -20 || true
    kill -0 $BPID 2>/dev/null && echo "Process $BPID alive" || echo "Process $BPID DEAD"
    kill $BPID 2>/dev/null
    exit 1
fi

echo "=============================="
echo "STEP 6: Start web frontend (axum + Leptos, internal :3001)"
echo "=============================="
WEB_DIST_DIR=/app/web/dist BACKEND_URL=http://127.0.0.1:8000 APP_ENV="${ENVIRONMENT:-local}" PORT=3001 \
    SERVICE_USERNAME="${SERVICE_USERNAME:-}" SERVICE_PASSWORD="${SERVICE_PASSWORD:-}" \
    /app/web/server 2>&1 &
WPID=$!
echo "Web frontend PID=$WPID (internal :3001)"

echo "=============================="
echo "STEP 7: Start single-port gateway on :${PORT}"
echo "=============================="
if [ -x /app/gateway/gateway ]; then
    for i in $(seq 1 90); do
        curl -sf http://127.0.0.1:3001/ >/dev/null 2>&1 && break
        sleep 1
    done
    PORT="${PORT}" /app/gateway/gateway 2>&1 &
    GPID=$!
    echo "Gateway PID=$GPID (public :${PORT} -> web :3001)"
else
    echo "gateway/gateway not found"
    GPID=""
fi

echo "=============================="
echo "STEP 8: Start scanner"
echo "=============================="
cd /app/backend
python scanner.py 2>&1 &
SPID=$!
echo "Scanner PID=$SPID"

echo "=============================="
echo "STEP 9: Start chain ingester"
echo "=============================="
cd /app/backend
python chain_ingestion_worker.py 2>&1 &
CIPID=$!
echo "Chain Ingester PID=$CIPID"

echo "=============================="
echo "STEP 10: Start auto case-assignment worker"
echo "=============================="
cd /app/backend
python -m app.auto_assign_worker --interval 30 2>&1 &
AWPID=$!
echo "Auto-Assign Worker PID=$AWPID"

echo "=============================="
echo "STEP 11: Start on-chain traffic injector"
echo "=============================="
(
    for i in $(seq 1 120); do
        rpc_available && break
        sleep 1
    done
    if [ "${ONCHAIN_INJECTOR_STARTUP:-1}" = "1" ] && [ -f /app/scripts/onchain_traffic_injector.py ]; then
        exec python /app/scripts/onchain_traffic_injector.py
    fi
    echo "On-Chain Traffic Injector disabled or no RPC node."
) 2>&1 &
DTPID=$!
echo "On-Chain Injector PID=$DTPID"

echo "=============================="
echo "STEP 12: Start feedback->retrain auto worker"
echo "=============================="
cd /app/ai
PYTHONPATH="/app/backend:/app" python feedback_retrain_worker.py --interval 300 2>&1 &
FRWPID=$!
echo "Feedback-Retrain Worker PID=$FRWPID"

echo "=============================="
echo "ALL STARTED: gateway=$GPID backend=$BPID web=$WPID scanner=$SPID anvil=$ANVIL_PID ingester=$CIPID auto-assign=$AWPID onchain-traffic=$DTPID feedback-retrain=$FRWPID"
echo "=============================="

trap 'for p in $GPID $BPID $WPID $SPID $ANVIL_PID $CIPID $AWPID $DTPID $FRWPID; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; exit 0' SIGTERM SIGINT
wait
