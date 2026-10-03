# Blockchain AI — Frontend Console Apps

Three brutalist-CRT console apps share a single Next.js frontend (`/trade`, `/stress`, `/dashboard-platform`). They talk to the real BE flow through the Next proxy `/api/[...path]` → FastAPI.

> Deploy: **HuggingFace Docker Space only** (HF free tier supports a 1-container Docker Space; the app is a single FastAPI + Next.js compose). **Does not run locally** — local edits should use IDE-only (no `node_modules`).

## Direct URLs (no login required)

| Route                      | App                                                                 |
| -------------------------- | ------------------------------------------------------------------- |
| `/trade`                   | Trading console — 20 seed accounts, real `POST /send` transfer w/ AI risk detection. |
| `/stress`                  | Stress-test side — start/stop, inject realistic mixed txns, live log + accuracy chart. |
| `/dashboard-platform`      | Admin observation platform (direct URL, no-auth, role selector user/analyst/admin/system_admin). |
| `/reporting/dashboard`     | Legacy reporting dashboard.                                         |
| `/login`                   | Auth login (optional; all 3 console apps work anonymously).          |

## Apps

### 1. Trading Console (`/trade`)
- Loads **20 seed accounts** from `GET /accounts` (idempotent — BE seeds 20 wallets + 1000-ETH faucet each on cold DB).
- Transfer form `from → to → amount → asset/chain` → `POST /send` (persisted Transaction + `MultiAgentDetectionEngine` AI risk + blacklist/block checks + Alert). **Real backend flow, no on-chain broadcast.**
- Result modal: `risk_score`, `risk_level`, `blocked`/`allowed`, new balance.
- Transfer history table from `/wallet/{addr}/transactions`.

### 2. Stress-test Console (`/stress`)
- Controls: **Start/Stop**, rate (1–200 txn/s), duration (s), seed, case-mix (`mixed` / `threats` / `normal`).
- Injects **high-volume realistic mixed transactions** with 8 case profiles:
  `normal_transfer | chain_hop | dusting | mixing_tumble | flash_loan_like | pump_group | bridge_hopping | ai_evasion`
- Values: log-uniform per profile; timing bursty; gas/input-data synthetic.
- Live log table (poll `/admin/stress/events` every ~1.5s) + accuracy = true-positive rate vs. ground-truth `case_type`.
- Charts: accuracy by case (bar), detection distribution (pie).

### 3. Admin Platform (`/dashboard-platform`)
- **Direct URL, no login** — reachable by bookmark.
- Role selector `user | analyst | admin | system_admin` filters visible sections.
- Real-time feed (poll every 1.5s): `/admin/stress/events`, `/alerts/recent`, `/blocked-transfers`, `/accounts`.
- Charts: risk-distribution pie, detection rate by case (bar).
- Stats: accounts, alerts today, critical, blocked, accuracy.
- system_admin: seed accounts + inline inject control.

## Run (local IDE only)
```bash
cd frontend
# node_modules is intentionally gitignored / not committed.
npm install           # one-time, for IDE autocomplete only
npm run dev           # -> http://localhost:3000  (proxy /api -> http://localhost:8000)
```
Set `frontend/.env` (`NEXT_PUBLIC_API_URL=http://localhost:8000`) — see `.env.example`.

## Build (HuggingFace Docker Space)
The `Dockerfile` builds the FE in stage 1 (`next build` @ `frontend/`) and runs the BE via `entrypoint.sh`. On HF set:
- `BACKEND_URL=http://127.0.0.1:8000` (next.config.mjs / Dockerfile `NEXT_PUBLIC_API_URL` / `GATEWAY_URL`)
- `PYTHONPATH=/app/backend:/app` (set in Dockerfile + entrypoint)

## Notes
- SSE streaming through the Next proxy is intentionally **not** used (proxy buffers `text/event-stream` into a single blob). All real-time data is JSON **polling** every ~1.5s.
- No on-chain broadcast is performed. "Transactions" are simulated ledger entries + AI detection, per project flow.
