# Frontend — Exchange Terminal

Runs **locally with Docker** (`docker compose up --build` → http://localhost:3000).
No remote deployment. Report surfaces are direct-URL, no-auth.

| URL | Surface |
| --- | --- |
| `/reporting/dashboard` | **Unified Operations Console** — single left sidebar, one live data load covering every domain. |
| `/trade` | Trade Terminal (dedicated page, linked from the Operations sidebar). |
| `/stress` | Stress / traffic test control (dedicated page, linked from the Operations sidebar). |
| `/user/*` | Sentinel Wallet user area — dashboard, exchange, history, wallet, profile. |

Open `/` redirects to `/reporting/dashboard`.

## Unified Operations Console

One console, no role division: no role switcher, no `SYS / AI / SEC / CMP` views, no role
badges, no role-gated data loading. Every operator sees the same 20 features in a fixed left
sidebar, and all data domains are fetched up front.

| # | Feature | Group | What it shows |
| --- | --- | --- | --- |
| 0 | Live Overview | Overview | Wallets, flow, alerts, blocked transfers |
| 1 | Trade Terminal | Operations | Opens `/trade` |
| 2 | Send Transfer | Operations | Protected gateway transfer box |
| 3 | Sentinel Wallet | Operations | Opens `/user/exchange` |
| 4 | Alert Queue | Security | Alert queue, with live count badge |
| 5 | Case Queue | Security | Case queue, with live count badge |
| 6 | Notifications | Security | Notification delivery trail, with live count badge |
| 7 | Policy Rules | Compliance | Detection triggers and AML guardrails |
| 8 | Audit | Compliance | Audit completeness and gap analysis |
| 9 | Batch Upload | Compliance | Bulk CSV / Excel ingestion |
| 10 | Reporting | Compliance | 30-day executive compliance report |
| 11 | Feature Store | AI / ML | Feature catalog and signal expressions |
| 12 | Model Registry | AI / ML | Model artifacts, versions, deployment posture |
| 13 | Organizations | System | Partner bank and exchange accounts |
| 14 | API Access | System | API keys and connection health |
| 15 | Pipeline Ops | System | Throughput and decode latency |
| 16 | Diagnostics Logs | System | System diagnostics and error tracking |
| 17 | SLO | System | Service-level metrics and endpoint health |
| 18 | Data Integrity | System | Integrity checks and control readiness |
| 19 | Settings | Settings | Configuration and model updates |

Features 1 and 3 are external routes — the sidebar opens them on their own pages rather than
rendering them inline.

## Layout

- `src/app/reporting/layout.tsx` — shell around `/reporting/dashboard`.
- `src/app/reporting/dashboard/page.tsx` — entry, wraps the live dashboard in `Suspense`.
- `src/components/live/dashboard.tsx` — full chrome: brand bar, collapsible 270 px / 68 px
  sidebar, main panel area.
- `src/components/navigation/sidebar.tsx` — renders every feature from `src/lib/features.ts`.
- `src/components/live/panel-registry.tsx` — dispatch table: feature id 0..19 → panel.
- `src/components/live/fetch-helpers.tsx` — `useDashboardData()`, loads all domains at once.
- `src/components/dashboard-utils.tsx` — shared formatters, chart theme, components and types.

## Design

Premium dark-tech **exchange terminal** theme — see `src/styles/exchange.css`
(overrides `globals.css` scanline/noise) + `src/app/globals.css` (base palette).

- Surfaces: `#0a0a0d` (canvas) → `#15151a` (panel) → `#1a1a20` (elevated).
- Accents: green `#4af626` (up/profit/pass), red `#e61919` (down/block/alert).
- Sharp 0-radius edges (TradingView-style); depth via surface steps, no glows.
- Fonts: **Geist** (UI) + **JetBrains Mono** (data fields).
- Tokens use the brutalist color keys registered in `tailwind.config.ts`
  (`bg-bg-panel`, `text-text-primary`, `text-text-secondary`, `border-border-weak`,
  `text-accent-green`, `text-accent-red`, `bg-bg-elevated`, …).
- Legacy `shadcn/ui` surfaces (`Card`, `Input`, `Button`, `Badge`, `Table`,
  `Separator`) render over the terminal theme via the global reset.

## Realtime

JSON polling every ~1.5 s against `src/lib/api.ts`:
`fetchStressStatus`, `fetchStressEvents`, `fetchAccounts`, `fetchRecentAlerts`,
`fetchBlockedTransfers`. The `/api/*` proxy (`route.ts`) forwards to the
in-container backend at `http://127.0.0.1:8000` (baked at build time via
`NEXT_PUBLIC_API_URL` empty → falls back to `/api` proxy).

## Build

The image is built by the root `Dockerfile` (Next `npm run build` → standalone),
so you never build locally. `.env` is gitignored; local defaults live in
`.env.local.example` (copy to `.env.local`).

Local checks, no runtime required:

```
npx tsc --noEmit
npm run lint
npx jest
npx next build
```

## No on-chain broadcast

`POST /send` = simulated PostgreSQL ledger + local AI detection. No web3/eth broadcast.