#!/bin/bash
set -x

echo "=============================="
echo "STEP 1: Environment"
echo "=============================="
echo "PWD=$(pwd)"
echo "DATABASE_URL=$DATABASE_URL"
echo "PATH=$PATH"
echo "node=$(which node 2>&1 || echo 'NOT FOUND')"
echo "python=$(which python 2>&1)"
echo "pip=$(pip list 2>/dev/null | head -5)"

# The console has no browser login. The web tier authenticates to FastAPI as a
# service identity. When no credentials are supplied, generate a per-boot
# password so nothing secret is committed and the API is never left open.
export SERVICE_USERNAME="${SERVICE_USERNAME:-sentinel_service}"
if [ -z "${SERVICE_PASSWORD:-}" ]; then
    SERVICE_PASSWORD="$(python -c 'import secrets; print(secrets.token_urlsafe(24))')"
    export SERVICE_PASSWORD
    echo "SERVICE_PASSWORD generated for this boot (service user: $SERVICE_USERNAME)"
fi

rpc_available() {
    local url
    for url in "${BLOCKCHAIN_RPC_URL:-http://blockchain-node:8545}" "http://127.0.0.1:8545"; do
        if curl -sf --max-time 3 -X POST "$url" \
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
export PYTHONPATH="/app/backend:/app"
export PYTHONUNBUFFERED="1"

cd /app/backend

if [ -z "$DATABASE_URL" ]; then
    export DATABASE_URL="postgresql://blockchain:blockchain_main@postgres:5432/blockchain_main"
fi
echo "DATABASE_URL=$DATABASE_URL"

mkdir -p /data

cd /app/backend
python seed_10k_universe.py 2>&1 || echo "10K UNIVERSE SEED FAILED (continuing anyway)"

echo "=============================="
echo "STEP 3: Test backend import"
echo "=============================="
python -c "
import traceback
try:
    from app.main import app
    print('IMPORT SUCCESS')
except Exception as e:
    print('IMPORT FAILED:')
    traceback.print_exc()
" 2>&1

echo "=============================="
echo "STEP 4: Start backend"
echo "=============================="
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 2>&1 &
BPID=$!
echo "Backend PID=$BPID"

echo "=============================="
echo "STEP 5: Wait for backend"
echo "=============================="
READY=0
for i in $(seq 1 40); do
    if curl -sf http://127.0.0.1:8000/ > /dev/null 2>&1; then
        echo "Backend ready after ${i}s"
        READY=1
        break
    fi
    sleep 1
done

if [ "$READY" -eq 0 ]; then
    echo "BACKEND FAILED TO START after 40s"
    echo "Diagnostics - dump actual / response so the real error is visible (not a silent 500):"
    echo "-- GET / (health) --"
    curl -s -i --max-time 5 http://127.0.0.1:8000/ 2>&1 | head -20 || true
    echo "Checking if process still alive..."
    kill -0 $BPID 2>/dev/null && echo "Process $BPID alive" || echo "Process $BPID DEAD"
    wait $BPID 2>/dev/null
    echo "Backend exit code: $?"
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
echo "STEP 6.5: Start event-service (socket.io, internal 3007)"
echo "=============================="
if [ -x /app/event-service/event-service ]; then
    PORT=3007 JWT_SECRET_KEY="${JWT_SECRET_KEY:-default-demo-key}" \
        DEMO_MODE=1 /app/event-service/event-service 2>&1 &
    EPID=$!
    echo "Event-Service PID=$EPID (internal :3007; Rust socketioxide+axum)"
else
    echo "event-service/event-service not found — WebSocket alerts disabled"
    EPID=""
fi

echo "=============================="
echo "STEP 6.7: Start single-port gateway (HTTP + WS) on \$PORT"
echo "=============================="
if [ -x /app/gateway/gateway ]; then
    for i in $(seq 1 15); do
        curl -sf http://127.0.0.1:3001/ >/dev/null 2>&1 && break
        sleep 1
    done
    PORT="${PORT:-7860}" \
        /app/gateway/gateway 2>&1 &
    GPID=$!
    echo "Gateway PID=$GPID (public :${PORT:-7860} -> web :3001 / WS :3007; Rust tokio)"
else
    echo "gateway/gateway not found — WS alerts unavailable; web would need \$PORT"
    GPID=""
fi

echo "=============================="
echo "STEP 7: Start scanner"
echo "=============================="
cd /app/backend
python scanner.py 2>&1 &
SPID=$!
echo "Scanner PID=$SPID"

echo "=============================="
echo "STEP 7.4: Local EVM node (Anvil) for on-chain simulation"
echo "=============================="
ANVIL_PID=""
if [ -z "${BLOCKCHAIN_RPC_URL:-}" ] && command -v anvil >/dev/null 2>&1; then
    if rpc_available; then
        echo "External RPC node already reachable — keeping it (no local Anvil)."
    else
        echo "No RPC node reachable; starting local Anvil on 127.0.0.1:8545..."
        anvil -p 8545 --accounts 10 --balance 10000 >/tmp/anvil.log 2>&1 &
        ANVIL_PID=$!
        echo "Local Anvil PID=$ANVIL_PID"
        for i in $(seq 1 15); do
            if rpc_available; then
                export BLOCKCHAIN_RPC_URL="http://127.0.0.1:8545"
                echo "Local Anvil ready; BLOCKCHAIN_RPC_URL=$BLOCKCHAIN_RPC_URL"
                break
            fi
            sleep 1
        done
        if [ -z "${BLOCKCHAIN_RPC_URL:-}" ]; then
            echo "Local Anvil did not become ready in 15s — on-chain stays disabled (DB-only/seeded mode)."
            ANVIL_PID=""
        fi
    fi
else
    echo "BLOCKCHAIN_RPC_URL already set or anvil not installed — on-chain uses RPC as configured."
fi

echo "=============================="
echo "STEP 7.5: Start chain ingester"
echo "=============================="
cd /app/backend
CHAIN_NODE_UP=0; rpc_available && CHAIN_NODE_UP=1
if [ "$CHAIN_NODE_UP" -eq 1 ]; then
    python chain_ingestion_worker.py 2>&1 &
    CIPID=$!
    echo "Chain Ingester PID=$CIPID"
else
    echo "No RPC node reachable — skipping chain ingester (DB-only / seeded mode)."
    CIPID=""
fi

echo "=============================="
echo "STEP 7.6: Start auto case-assignment worker (assigns flagged pending cases)"
echo "=============================="
cd /app/backend
python -m app.auto_assign_worker --interval 30 2>&1 &
AWPID=$!
echo "Auto-Assign Worker PID=$AWPID"

echo "=============================="
echo "STEP 8: Start on-chain traffic injector"
echo "=============================="
cd /app/backend
if [ "$CHAIN_NODE_UP" -eq 1 ] && [ "${ONCHAIN_INJECTOR_STARTUP:-1}" = "1" ] && [ -f /app/scripts/onchain_traffic_injector.py ]; then
    # Tự sinh tx trên chain: số lượng/rate/mix ngẫu nhiên (có logic), đọc env INJECTOR_*
    python /app/scripts/onchain_traffic_injector.py 2>&1 &
    DTPID=$!
    echo "On-Chain Traffic Injector PID=$DTPID"
else
    echo "On-Chain Traffic Injector disabled (ONCHAIN_INJECTOR_STARTUP=0) or no RPC node. /trace + chain ingester still run when a node is up."
    DTPID=""
fi


echo "=============================="
echo "STEP 9: Start feedback->retrain auto worker"
echo "=============================="
cd /app/ai
PYTHONPATH="/app/backend:/app" python feedback_retrain_worker.py --interval 300 2>&1 &
FRWPID=$!
echo "Feedback-Retrain Worker PID=$FRWPID (retrains when new feedback labels appear)"

echo "=============================="
echo "ALL STARTED: gateway=$GPID backend=$BPID web=$WPID event-service=$EPID scanner=$SPID anvil=$ANVIL_PID ingester=$CIPID auto-assign=$AWPID onchain-traffic=$DTPID feedback-retrain=$FRWPID"
echo "=============================="

trap 'for p in $GPID $BPID $WPID $EPID $SPID $ANVIL_PID $CIPID $AWPID $DTPID $FRWPID; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; exit 0' SIGTERM SIGINT
wait
