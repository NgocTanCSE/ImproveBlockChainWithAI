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

echo "=============================="
echo "STEP 2: Database seed"
echo "=============================="
export PYTHONPATH="/app/backend:/app"
export PYTHONUNBUFFERED="1"

cd /app/backend

if [ -z "$DATABASE_URL" ]; then
    export DATABASE_URL="sqlite:////data/blockchain_local.db"
fi
echo "DATABASE_URL=$DATABASE_URL"

# Check for corrupted database and repair
DB_FILE="/data/blockchain_local.db"
if [ -f "$DB_FILE" ]; then
    INTEGRITY=$(python -c "
import sqlite3
try:
    conn = sqlite3.connect('$DB_FILE')
    result = conn.execute('PRAGMA integrity_check').fetchone()
    conn.close()
    print(result[0])
except Exception as e:
    print(f'ERROR: {e}')
" 2>&1)
    echo "DB integrity: $INTEGRITY"
    
    if [ "$INTEGRITY" != "ok" ]; then
        echo "Database corrupted! Attempting repair..."
        python -c "
import sqlite3, shutil, os
db_path = '$DB_FILE'
backup_path = db_path + '.backup'
try:
    conn = sqlite3.connect(db_path)
    conn.backup(sqlite3.connect(backup_path))
    conn.close()
    os.remove(db_path)
    conn2 = sqlite3.connect(backup_path)
    conn2.execute('VACUUM')
    shutil.copy2(backup_path, db_path)
    conn2.close()
    os.remove(backup_path)
    print('Repair completed')
except Exception as e:
    print(f'Repair failed: {e}')
    print('Resetting database...')
    os.remove(db_path)
" 2>&1
    fi
fi

# Handle RESET_DB
if [ "$RESET_DB" = "1" ]; then
    echo "RESET_DB=1 detected. Removing database..."
    rm -f /data/blockchain_local.db /data/blockchain_local.db-wal /data/blockchain_local.db-shm
fi

# STEP 2: Database seed — 10K wallet universe ONLY.
# seed_10k_universe.py is idempotent: it session.merge's wallets + blacklisted
# entries and auto-skips once >=10,000 wallets already exist, so re-running on
# every startup is safe (0 duplicate-key errors). All legacy demo/pumping seeders
# (seed_wallets, seed_demo_*, seed_alerts, seed_model_registry,
# seed_feature_store, seed_*_data, seed_transfers) were removed — live data is
# now driven by the on-chain injector (STEP 8) + the AI scanner (STEP 7).
# Table schema (incl. model_registry / feature_store) is owned by
# app.core.database.ensure_schema -> Base.metadata.create_all (CREATE TABLE IF NOT EXISTS).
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
    if curl -sf http://127.0.0.1:8000/accounts > /dev/null 2>&1; then
        echo "Backend ready after ${i}s"
        READY=1
        break
    fi
    sleep 1
done

if [ "$READY" -eq 0 ]; then
    echo "BACKEND FAILED TO START after 40s"
    echo "Checking if process still alive..."
    kill -0 $BPID 2>/dev/null && echo "Process $BPID alive" || echo "Process $BPID DEAD"
    wait $BPID 2>/dev/null
    echo "Backend exit code: $?"
fi

echo "=============================="
echo "STEP 6: Start frontend"
echo "=============================="
cd /app/frontend
ls server.js 2>&1 || echo "server.js NOT FOUND"
ls node_modules 2>&1 | head -3 || echo "node_modules NOT FOUND"

# Frontend connects to the in-container backend (8000) and event-service (3007).
SOCKET_URL="${NEXT_PUBLIC_SOCKET_URL:-http://127.0.0.1:3007}"
HOSTNAME=0.0.0.0 PORT=3000 BACKEND_URL=http://127.0.0.1:8000 \
    NEXT_PUBLIC_SOCKET_URL="$SOCKET_URL" \
    NODE_ENV=production node server.js 2>&1 &
FPID=$!
echo "Frontend PID=$FPID (socket: $SOCKET_URL)"

echo "=============================="
echo "STEP 6.5: Start event-service (WebSocket)"
echo "=============================="
cd /app/event-service
if [ -d "node_modules" ]; then
    PORT=3007 JWT_SECRET_KEY="${JWT_SECRET_KEY:-default-demo-key}" \
        DEMO_MODE=1 node src/index.js 2>&1 &
    EPID=$!
    echo "Event-Service PID=$EPID (port 3007)"
else
    echo "event-service/node_modules not found — WebSocket alerts disabled"
    EPID=""
fi

echo "=============================="
echo "STEP 7: Start scanner"
echo "=============================="
cd /app/backend
python scanner.py 2>&1 &
SPID=$!
echo "Scanner PID=$SPID"

echo "=============================="
echo "STEP 7.5: Start chain ingester"
echo "=============================="
cd /app/backend
python chain_ingestion_worker.py 2>&1 &
CIPID=$!
echo "Chain Ingester PID=$CIPID"

echo "=============================="
echo "STEP 8: Start on-chain traffic injector"
echo "=============================="
cd /app/backend
# Startup (build) on-chain injection: a bounded 10,000 real TXs using the 5
# relationship pools (NORMAL/SMURF/WASH/PHISHING/MIXER). --count caps it so it
# stops after 10K instead of running forever; --rate controls throughput.
# Startup (build) on-chain injection: a bounded 10,000 real TXs using the 5
# relationship pools (NORMAL/SMURF/WASH/PHISHING/MIXER). --count caps it so it
# stops after 10K instead of running forever; --rate controls throughput.
python /app/scripts/onchain_traffic_injector.py --count 10000 --rate 20 2>&1 &
DTPID=$!
echo "On-Chain Injector (startup 10K) PID=$DTPID"

# The 20K stress run is executed SEPARATELY on demand:
#   docker exec blockchain-ai python /app/scripts/onchain_traffic_injector.py --count 20000 --rate 20

# NOTE: Demo threat injection now handled ON-CHAIN by onchain_traffic_injector.py
# (started above). Legacy sim_inject_threats.py removed — it called the deleted
# /auth/register + /auth/login flow and used a payload shape incompatible with the
# current /protected-transfer schema (requires from_wallet_id + to_wallet_id).
# Same threat categories (smurf/phishing/wash/mixer) are injected as real EVM txs.
echo "=============================="
echo "ALL STARTED: backend=$BPID frontend=$FPID event-service=$EPID scanner=$SPID ingester=$CIPID onchain-traffic=$DTPID"
echo "=============================="

trap "kill $BPID $FPID $EPID $SPID $CIPID $DTPID 2>/dev/null; exit 0" SIGTERM SIGINT
wait
