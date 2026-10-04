# Blockchain AI Sentinel

A dark-tech **exchange terminal** for AI-powered blockchain threat detection.
Runs locally with Docker. No external deployment, no HuggingFace Space, no cloud.

## What it is

Three direct-URL consoles (no login, no navbar, no inter-app switcher):

| URL                  | Role                              |
| -------------------- | --------------------------------- |
| `http://localhost:3000/trade`             | Trader / user terminal — pick a seeded wallet, send a simulated transfer, see the AI risk verdict live. |
| `http://localhost:3000/stress`            | Operator console — inject mixed traffic (8 case profiles), watch detection metrics + live log. |
| `http://localhost:3000/dashboard-platform` | Admin platform — role selector, risk distribution, alerts, blocked transfers, system controls. |

The ledger is **simulated** (SQLite by default; PostgreSQL optional). Transfers never
hit a real chain — `POST /send` persists a row and runs the AI detection engine
locally.

## Stack

- **Backend**: FastAPI (Python) on `:8000` — `backend/app/main.py`.
  `GET /accounts` (seeds 20 wallets + 1000 ETH each on cold DB, idempotent),
  `POST /send`, `GET /alerts/recent`, `GET /blocked-transfers`,
  `GET /wallet/{addr}/balance`, `GET /wallet/{addr}/transactions`,
  `POST /admin/stress`, `GET /admin/stress/status`, `GET /admin/stress/events`.
- **AI engine**: `ai/` — `MultiAgentDetectionEngine` (thread-safe singleton) +
  `MLRiskPredictor` (rule-based fallback when `.pkl` is absent) + `HFSecurityAnalyst`.
  `PYTHONPATH=/app/backend:/app` so `ai.*` and `app.services.*` both resolve.
- **Frontend**: Next.js 14 standalone (`.next/standalone/server.js`) on `:3000`,
  proxying `/api/*` to the backend at `127.0.0.1:8000`.
- **Real-time**: JSON polling every ~1.5 s (no SSE / WebSocket server needed for the
  demo; the Socket.io event-service on `:3007` is started but optional).

## Run locally (Docker)

```bash
docker compose up --build
# then open http://localhost:3000/trade
```

- First start seeds the SQLite DB in `/data` (idempotent) → 20 accounts ready.
- Override anything via `.env.local` (copy from `.env.local.example`):
  `DATABASE_URL`, `GEMINI_API_KEY` (optional — rule-based fallback works without it),
  `ENABLE_DEMO_THREATS=1`, `RESET_DB=1`.

```bash
cp .env.local.example .env.local
docker compose up --build
```

### PostgreSQL (optional)

Uncomment the `postgres` service in `docker-compose.yml` and set
`DATABASE_URL=postgresql://blockchain:blockchain_main@postgres:5432/blockchain_main`.

## Layout

```
ai/                  AI engine (detection, features, models, training)
api/                 legacy microservices (auth, wallet, transfer, event, …)
backend/             FastAPI backend + entrypoint seed scripts
database/            SQL init + seed SQL (Postgres)
frontend/            Next.js 3-console terminal UI
scripts/             demo traffic / threat injectors
docs/                design plan + reference docs
docker-compose.yml   local Docker Compose (monolith: FE+BE+WS+scanner+demo)
Dockerfile           multi-stage: build FE → runtime BE+FE+WS+scanner+demo
entrypoint.sh        orchestrates seed + services inside the container
.env.local.example   local runtime config template (gitignored copy → .env.local)
```

## Notes

- `local-only/` contains obsolete microservices compose files from an earlier
  architecture (they reference `./services/` which no longer exists). They are
  **not used** — ignore them. The canonical local setup is the root
  `docker-compose.yml`.
- No real on-chain broadcast. `config.py` has **Alchemy/Alchemy Configuration
  REMOVED, using DB-only transaction data**.
