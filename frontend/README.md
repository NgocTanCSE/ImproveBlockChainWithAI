# Frontend — Exchange Terminal (3 consoles)

Runs **locally with Docker** (`docker compose up --build` → http://localhost:3000).
No remote deployment. The three consoles are direct-URL, no-auth, no nav switcher.

| URL | Console |
| --- | --- |
| `/reporting/dashboard` | Live Operations Dashboard — stats, flow, alerts, blocked transfers, wallet tracker. |
| `/mock-app/test-env` | Test User App — interactive mock testing, test transfer /send, live AI verdict. |
| `/stress` | Operator console — start/stop, metric cards, 2 charts, live log (poll 1.5s). |

Open `/` redirects to `/reporting/dashboard`.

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

## No on-chain broadcast

`POST /send` = simulated SQLite ledger + local AI detection. No web3/eth broadcast.
