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

# ---------------------------------------------------------------------------
# Detect whether an EVM RPC node (Anvil) is reachable. The live on-chain
# ingestion + injection workers (STEP 7.5, STEP 8) require a node; on
# HuggingFace Spaces there is none (DB-only / seeded demo), so we skip them to
# avoid retrying a dead RPC endpoint and burning CPU. The backend, frontend,
# scanner, auto-assign and feedback-retrain workers run regardless.
# ---------------------------------------------------------------------------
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
echo "STEP 2: Database seed"
echo "=============================="
export PYTHONPATH="/app/backend:/app"
export PYTHONUNBUFFERED="1"

cd /app/backend

if [ -z "$DATABASE_URL" ]; then
    export DATABASE_URL="sqlite:////data/blockchain_local.db"
fi
echo "DATABASE_URL=$DATABASE_URL"

# Ensure the SQLite volume directory exists before seeding. HF Spaces may start
# from an empty (or absent) /data; seed_10k_universe.py opens the DB with raw
# sqlite3, which cannot create a missing parent directory, so mkdir first.
mkdir -p /data
DB_FILE="/data/blockchain_local.db"

# Handle RESET_DB — remove the database (and all sidecars) before any other logic.
if [ "$RESET_DB" = "1" ]; then
    echo "RESET_DB=1 detected. Removing database..."
    rm -f "$DB_FILE" "$DB_FILE-wal" "$DB_FILE-shm" "$DB_FILE-journal" "$DB_FILE.synchronous" 2>/dev/null || true
fi

# Pin SQLite to the rollback (DELETE) journal BEFORE any worker opens the DB.
# HF Spaces' overlay FS cannot create -wal/-shm sidecar files, so a DB header
# left in WAL mode (by a prior broken deploy) makes every connection raise
# "unable to open database file" -> 500 + stuck startup. Removing stale sidecars
# and forcing DELETE resets the header so uvicorn/scanner can open the file.
# (The per-connection connect handler in database.py also pins DELETE.)
#
# IMPORTANT: remove sidecars BEFORE the integrity_check below, otherwise stale
# -wal/-shm pages can make integrity_check report a false "ok" on a DB that is
# actually inconsistent (the real corruption then surfaces at first query).
rm -f "$DB_FILE-wal" "$DB_FILE-shm" "$DB_FILE-journal" "$DB_FILE-sync" "$DB_FILE-ckpt" 2>/dev/null || true
if [ -f "$DB_FILE" ]; then
    python -c "
import sqlite3
try:
    c = sqlite3.connect('$DB_FILE')
    c.execute('PRAGMA journal_mode=DELETE')
    c.execute('PRAGMA synchronous=NORMAL')
    c.close()
    print('SQLite journal_mode pinned to DELETE (rollback)')
except Exception as e:
    print(f'journal_mode reset skipped: {e}')
" 2>&1
fi

# ── Integrity check + repair ──────────────────────────────────────────
# If the /data volume persisted a corrupt DB from a previous container kill
# (scale-to-zero / OOM mid-write), the file will be "database disk image is
# malformed". We detect it here and recover BEFORE seed_10k_universe.py runs.
if [ -f "$DB_FILE" ]; then
    INTEGRITY=$(python -c "
import sqlite3
try:
    conn = sqlite3.connect('$DB_FILE')
    result = conn.execute('PRAGMA integrity_check').fetchone()
    conn.close()
    print(result[0] if result else 'ERROR')
except Exception as e:
    print(f'ERROR: {e}')
" 2>&1)
    echo "DB integrity: $INTEGRITY"

    if [ "$INTEGRITY" != "ok" ]; then
        echo "Database corrupted! Attempting repair..."
        python -c "
import sqlite3, os
db_path = '$DB_FILE'
backup_path = db_path + '.recover_backup'
conn = None
try:
    conn = sqlite3.connect(db_path)
    # Try to dump + rebuild from a fresh connection on the same file.
    # 'conn.backup' onto a new file can sometimes salvage pages even when
    # integrity_check fails.
    try:
        dest = sqlite3.connect(backup_path)
        conn.backup(dest)
        dest.close()
        conn.close()
        conn = None
        fd = os.open(db_path, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644); os.close(fd)
        # Re-open the backup and VACUUM into the original path to rebuild.
        conn2 = sqlite3.connect(backup_path)
        conn2.execute('VACUUM')
        conn2.close()
        os.replace(backup_path, db_path)
        print('Repair completed via backup+VACUUM')
    except Exception:
        # Fallback: just delete the corrupt file — ensure_schema()/seed will
        # recreate a fresh database with the full ORM schema.
        if conn is not None:
            conn.close()
        try:
            os.remove(backup_path)
        except Exception:
            pass
        fd = os.open(db_path, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644); os.close(fd)
        print('Corrupt DB file truncated in-place; schema will be recreated by seed + ensure_schema')
except Exception as e:
    print(f'Repair failed: {e}')
    print('Resetting database (truncating corrupt file)...')
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass
    try:
        os.remove(backup_path)
    except Exception:
        pass
    try:
        fd = os.open(db_path, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644); os.close(fd)
    except Exception as rm_err:
        print(f'Could not remove {db_path}: {rm_err}')
" 2>&1
    fi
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
    echo "Diagnostics - dump actual /accounts + / responses so the real error is visible (not a silent 500):"
    echo "-- GET /accounts (headers+body, first 60 lines) --"
    curl -s -i --max-time 5 http://127.0.0.1:8000/accounts 2>&1 | head -60 || true
    echo "-- GET / (health) --"
    curl -s -i --max-time 5 http://127.0.0.1:8000/ 2>&1 | head -20 || true
    echo "Checking if process still alive..."
    kill -0 $BPID 2>/dev/null && echo "Process $BPID alive" || echo "Process $BPID DEAD"
    wait $BPID 2>/dev/null
    echo "Backend exit code: $?"
fi

echo "=============================="
echo "STEP 6: Start frontend (Next.js, internal port 3001)"
echo "=============================="
cd /app/frontend
ls server.js 2>&1 || echo "server.js NOT FOUND"
ls node_modules 2>&1 | head -3 || echo "node_modules NOT FOUND"

# Next.js standalone serves HTTP on a FIXED internal port (3001). The public
# gateway (STEP 6.7) listens on $PORT and proxies HTTP here + WS to the
# event-service, because HuggingFace Spaces exposes only a single port.
# /api/* is rewritten to the backend (8000) by next.config.mjs.
# Nhung chú ý: trên HF browser chỉ thấy cổng $PORT (gateway), còn Next chạy
# nội bộ 3001 nên FE socket URL phải dùng origin của gateway -> done in code.
HOSTNAME=0.0.0.0 PORT=3001 BACKEND_URL=http://127.0.0.1:8000 \
    NODE_ENV=production node server.js 2>&1 &
FPID=$!
echo "Frontend (Next.js) PID=$FPID (internal :3001)"

echo "=============================="
echo "STEP 6.5: Start event-service (WebSocket, internal 3007)"
echo "=============================="
cd /app/event-service
if [ -d "node_modules" ]; then
    # NODE_PATH lets sibling /app-level modules (api/shared/*.js) require the
    # event-service deps (uuid, prom-client, ...) installed only under
    # /app/event-service/node_modules (also covered by the /app/node_modules
    # symlink created at Docker build time — fixes the previous
    # "Cannot find module 'uuid'" / 'helmet' crashes at runtime).
    PORT=3007 NODE_PATH=/app/event-service/node_modules \
        JWT_SECRET_KEY="${JWT_SECRET_KEY:-default-demo-key}" \
        DEMO_MODE=1 node src/index.js 2>&1 &
    EPID=$!
    echo "Event-Service PID=$EPID (internal :3007)"
else
    echo "event-service/node_modules not found — WebSocket alerts disabled"
    EPID=""
fi

echo "=============================="
echo "STEP 6.7: Start single-port gateway (HTTP + WS) on \$PORT"
echo "=============================="
# The gateway is the ONLY public port this container exposes (HF $PORT, default
# 7860; locally 3000). It forwards:
#   HTTP  /*       -> Next.js        (127.0.0.1:3001)
#   WS    /socket.io/* -> event-service (127.0.0.1:3007)
# so the browser reaches both the dashboard and real-time alerts on ONE port.
if [ -f /app/gateway/server.js ]; then
    # Wait briefly for Next.js (3001) to be ready so the gateway never returns 502.
    for i in $(seq 1 15); do
        curl -sf http://127.0.0.1:3001/ >/dev/null 2>&1 && break
        sleep 1
    done
    cd /app/gateway
    PORT="${PORT:-7860}" \
        NEXT_URL=http://127.0.0.1:3001 \
        EVENT_SERVICE_URL=http://127.0.0.1:3007 \
        NODE_ENV=production node server.js 2>&1 &
    GPID=$!
    echo "Gateway PID=$GPID (public :${PORT:-7860} -> Next :3001 / WS :3007)"
else
    # Fallback: no gateway available — expose Next directly on $PORT (no WS proxy).
    echo "gateway/server.js not found — WS alerts unavailable; frontend would need \$PORT"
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
echo "STEP 7.4: Local EVM node (Anvil) for on-chain [HF]"
echo "=============================="
# HuggingFace Spaces exposes NO external EVM node, so on-chain ingestion (STEP
# 7.5), the startup injector (STEP 8) and /trace would be disabled (502). If the
# image ships anvil (Dockerfile) and no RPC is reachable, start a LOCAL Anvil on
# 127.0.0.1:8545 and export BLOCKCHAIN_RPC_URL so the backend + workers use it.
# On local docker-compose the external `blockchain-node:8545` resolves first, so
# rpc_available() succeeds and this local node is NOT started.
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
    echo "No RPC node reachable — skipping chain ingester (HF Spaces / offline demo)."
    CIPID=""
fi

echo "=============================="
echo "STEP 7.6: Start auto case-assignment worker (assigns flagged pending cases)"
echo "=============================="
# Auto-assign worker: assigns HIGH-RISK PENDING cases (normalized_risk_score>=0.8,
# the FE "high_risk_unassigned" slice) to an analyst so the dangerous backlog
# shrinks. SAFETY: never changes case_status out of PENDING (analyst resolves via
# case_management apply_case_action). Each assign is logged to TransactionCase
# (action=ASSIGN, state=PENDING, note=confidence) for audit.
# NOTE: scanner (STEP 7) + ingester (STEP 7.5) + on-chain injector (STEP 8) run
# concurrently; transaction/wallet/alert/transaction_cases tables are guaranteed
# to exist by the time assignments are written.
cd /app/backend
python -m app.auto_assign_worker --interval 30 2>&1 &
AWPID=$!
echo "Auto-Assign Worker PID=$AWPID"

echo "=============================="
echo "STEP 8: Start on-chain traffic injector"
echo "=============================="
cd /app/backend
# Startup (build) on-chain injection: a bounded 10,000 real TXs using the 5
# relationship pools (NORMAL/SMURF/WASH/PHISHING/MIXER). --count caps it so it
# stops after 10K instead of running forever; --rate controls throughput.
# STEP 8 (RE-ENABLED per request): +10K startup on-chain TX injection via the 5
# relationship pools (NORMAL/SMURF/WASH/PHISHING/MIXER). --count caps at 10K/startup;
# --rate controls throughput. Re-enabled now: Hybrid-ML-v2.0 model trained + feedback
# loop (STEP 9) live. The 20K stress run is executed SEPARATELY on demand:
#   docker exec blockchain-ai python /app/scripts/onchain_traffic_injector.py --count 20000 --rate 20
# The startup 10K on-chain TX injector is CPU-heavy (it mines every TX on the
# node). It is ENABLED only when ONCHAIN_INJECTOR_STARTUP=1 so HuggingFace
# Spaces (throttled CPU, ephemeral) can keep the node available for /trace +
# ingestion WITHOUT pegging the CPU with 10K startup TXs. Local
# docker-compose sets ONCHAIN_INJECTOR_STARTUP=1; the stress orchestrator +
# /trace still work on HF regardless.
if [ "$CHAIN_NODE_UP" -eq 1 ] && [ "${ONCHAIN_INJECTOR_STARTUP:-0}" = "1" ]; then
    python /app/scripts/onchain_traffic_injector.py --count 10000 --rate 20 2>&1 &
    DTPID=$!
    echo "On-Chain Injector (startup 10K) PID=$DTPID"
else
    echo "ONCHAIN_INJECTOR_STARTUP not set (or no RPC node) — skipping startup 10K on-chain injector. /trace + chain ingester still run when a node is up."
    DTPID=""
fi

# NOTE: Demo threat injection now handled ON-CHAIN by onchain_traffic_injector.py
# (started above). Legacy sim_inject_threats.py removed — it called the deleted
# /auth/register + /auth/login flow and used a payload shape incompatible with the
# current /protected-transfer schema (requires from_wallet_id + to_wallet_id).
# Same threat categories (smurf/phishing/wash/mixer) are injected as real EVM txs.

echo "=============================="
echo "STEP 9: Start feedback->retrain auto worker"
echo "=============================="
# Auto-retrain: polls feedback_labels (admin_label IS NOT NULL); on growth ->
# retrain_from_feedback.py + sync v_{hash}/ -> flat ai/ + writes ai/model.reloaded.
# Backend zero-downtime reload: POST /admin/models/reload. Scanner (separate process):
# `docker restart blockchain-ai` once to apply (or it reloads on next restart).
cd /app/ai
PYTHONPATH="/app/backend:/app" python feedback_retrain_worker.py --interval 300 2>&1 &
FRWPID=$!
echo "Feedback-Retrain Worker PID=$FRWPID (retrains when new feedback labels appear)"

echo "=============================="
echo "ALL STARTED: gateway=$GPID backend=$BPID frontend=$FPID event-service=$EPID scanner=$SPID anvil=$ANVIL_PID ingester=$CIPID auto-assign=$AWPID onchain-traffic=$DTPID feedback-retrain=$FRWPID"
echo "=============================="

trap 'for p in $GPID $BPID $FPID $EPID $SPID $ANVIL_PID $CIPID $AWPID $DTPID $FRWPID; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; exit 0' SIGTERM SIGINT
wait
