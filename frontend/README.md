# Frontend — Exchange Terminal (3 consoles)

Three **independent direct-URL consoles**. There is **no login, no navbar, and no
redirect buttons between apps**. Open `/trade`, `/stress`, or `/dashboard-platform`
directly and you are in. (The old `/login` surface still exists for the legacy
admin/reporting pages only — it is **not** used by these three.)

## Entry points

| URL                  | Console                | Domain role                                              |
| -------------------- | ---------------------- | -------------------------------------------------------- |
| `/trade`             | User / Trader terminal | Real-time transfer flow with AI risk detection.          |
| `/stress`            | Operator console       | Inject mixed traffic, watch detection live.              |
| `/dashboard-platform`| Admin platform         | Role-gated views (user / analyst / admin / system_admin).|

## Design

Premium dark "exchange terminal" theme — see `src/styles/exchange.css`.

- Surface palette: `#0a0b0d` (bg) / `#1a1a1a` (panel) / `#2a2a2a` (elevated).
- Semantic accents: **green `#4af626`** = bid / profit / pass / up,
  **red `#e61919`** = ask / loss / block / down.
- Sharp 0-radius edges (trading-terminal convention, like TradingView).
- No CRT scanlines / noise / AI purple / em-dashes.
- Depth via surface steps only — no neon glows.

Components reuse the project's `shadcn/ui` set (`Card`, `Badge`, `Input`,
`Button`, `Table`, `Separator`) over Tailwind with the **brutalist CRT color
keys** already registered in `tailwind.config.ts`
(`bg-bg-panel`, `text-text-primary`, `text-text-secondary`, `border-border-weak`,
`text-accent-green`, `text-accent-red`, …). Raw hex is used for one-off tint
classes.

## Realtime

The real-time feed is **JSON polling** every ~1.5 s via the endpoints in
`src/lib/api.ts`
(`fetchStressStatus`, `fetchStressEvents`, `fetchAccounts`, `fetchRecentAlerts`,
`fetchBlockedTransfers`). Server-Sent Events were tried first but the
`[...path]/route.ts` proxy buffers `text/event-stream`, so polling is used
instead — this is the working path on a HuggingFace Docker Space.

## Deploy

Built inside the **Dockerfile** (Next build in stage 1) and served by
`entrypoint.sh`. Runs on a **HuggingFace Docker Space only** — it is *not* meant
to run locally. `frontend/.env` is gitignored; HF runtime vars come from the
Dockerfile `ENV` lines.

## No on-chain broadcast

This terminal **simulates** the ledger inside Postgres. `POST /send` persists a
row + runs AI detection — it never calls `eth_sendRawTransaction` / web3.
