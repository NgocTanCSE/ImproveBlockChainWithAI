# Design Plan — Blockchain AI Sentinel (Exchange Terminal)

**Reading this as:** risk-monitoring trading terminal for technical operators &
analysts, with a **dark-tech exchange** language (TradingView / Bloomberg-lite),
leaning toward a **custom dark terminal design system** (Tailwind utilities + a
hand-rolled token layer over the brutalist CRT palette already in
`tailwind.config.ts`).

- `DESIGN_VARIANCE: 3` (monitors don't need artsy chaos — clarity wins)
- `MOTION_INTENSITY: 2` (CSS transition only; no `@motion/react` installed)
- `VISUAL_DENSITY: 7` (data-rich cockpit; but breathe between panels)

> No em-dashes (`—`) are used anywhere in code or UI copy. Ever.

## 1. Color (semantic, locked)

One accent pair reused on every surface; no theme swapping between sections.

| Role        | Token              | Hex     | Notes                         |
| ----------- | ------------------ | ------- | ----------------------------- |
| Canvas      | `bg-bg-primary`    | `#0a0a0d` | page background             |
| Panel       | `bg-bg-panel`      | `#15151a` | card / sidebar surface       |
| Elevated    | `bg-bg-elevated`   | `#1a1a20` | hover / active / selected    |
| Border      | `border-border-weak` | `#2a2a32` | hairline surface edge       |
| Text body   | `text-text-primary` | `#eaeaea` | primary copy                |
| Text dim    | `text-text-secondary` | `#a9a9b3` | secondary / metadata      |
| Text muted  | `text-text-muted`  | `#5a5a66` | tertiary / placeholders    |
| Positive    | `text-accent-green` / `bg-accent-green` | `#4af626` | up / pass / buy |
| Negative    | `text-accent-red` / `bg-accent-red` | `#e61919` | down / alert / block |

No purple/blue AI glow. Saturation capped (green/red are fully saturated but used
sparingly as semantic accents only).

## 2. Typography

- **UI**: `Geist` (`--font-sans`) — clean grotesk, readable at small sizes.
- **Data / addresses / amounts**: `JetBrains Mono` (`--font-mono`) — tabular.
- Scale: `text-xs` labels, `text-sm` body, `text-xl`–`text-2xl` section titles.
- Headings title-case, tight tracking, one H1 per console.

## 3. Layout & radius

- `min-h-[100dvh]` (never `h-screen`).
- Container max-width `max-w-[1400px] mx-auto`, `px-4`.
- **Radius: 0 everywhere** — terminal convention (TradingView/Bloomberg). Locked
  system, not a default reached for lazily.
- Grid over flexbox maths. Surface depth via `#0a0a0d → #15151a → #1a1a20`
  steps — no shadows.

## 4. Component spec (terminal primitives)

- **Surface**: `Card` (shadcn) + `bg-bg-panel border border-border-weak`.
- **Controls**: `<Button>`/`<Input>` shadcn; green `bg-accent-green` for primary
  actions, `bg-accent-red` for destructive (stop/block).
- **Risk pill**: `<Badge>` with `bg-accent-green/10` (low/medium ok),
  `bg-accent-red/10` (high/critical), `text-accent-green`/`text-accent-red`.
- **Data table**: `<Table>` shadcn, `font-mono text-xs`, `border-border-weak`
  header (`bg-bg-elevated`), last-row borderless.
- **Charts**: `recharts` (`ResponsiveContainer`, `LineChart`/`BarChart`/`PieChart`).
  Axis ticks `#9697a3`, grid `#2a2a33`, green/red series.
- **Status dot**: colored `bg-accent-green`/`bg-accent-red` circle only when
  conveying real state (running / blocked).

## 5. Per-app layout

### `/trade` (user terminal)
Split: **wallet/account list** (left, 280px) | **main** (transfer form + price line + recent transfers).
- Wallet list: 20 seeded accounts, balance + risk badge, click → pre-fill sender.
- Center: transfer form (from/to/amount), real-time receiver risk verdict, balance check.
- Right of form: synthetic index-price `LineChart`.
- Bottom: recent transfers `Table` (tx hash, from→to, amount, risk badge).

### `/stress` (operator console)
- Control bar: Play/Stop, rate/duration/case-mix inputs.
- 4 metric cards: tx/s, detected %, false-positive %, accuracy.
- 2 charts: accuracy-by-case `BarChart`, detection distribution `PieChart`.
- Live log `Table` polling `/admin/stress/events?limit=50` every 1.5s.
- Seed accounts bar (balances).

### `/dashboard-platform` (admin platform)
- Role selector (user / analyst / admin / system_admin).
- 5 stat cards, risk-distribution `PieChart`, detection-rate `BarChart`.
- Live feed `Table` (poll `/admin/stress/events`).
- Alerts `Table` (`/alerts/recent`), blocked `Table` (`/blocked-transfers`).
- system_admin only: seed + inject controls.

### `/login` `/register`
Centered card form, `Shield` icon, green submit, eye toggle, inline error block.

### Legacy `/user/*` + `/reporting/*` + `/mock-app/test-env`
- `/user/layout.tsx`: left sidebar (same navItems), header strip, logout.
- `/mock-app/test-env`: same structure, premium tokens.
- `/reporting/*`: reuse `LiveDashboard`.

## 6. Legacy → premium migration (this pass)

| Layer | Before (brutalist CRT) | After (premium terminal) |
| ----- | ---------------------- | ------------------------ |
| `globals.css` | CRT scanline + noise `::before/::after`, `panel-thick` 4px borders, `btn` 2px, all-caps, `p/span/div/li` forced mono | OLED deep bg, hairline 1px borders, `Geist` UI, no scanlines, clean `.panel-thick`/`.btn`/`.data-table`/`.badge-*` restyled |
| `exchange.css` | — | imported in root layout; neutralizes overlays, sets semantic tokens + link grammar |
| `login`/`register` | raw brutalist inputs | shadcn `Card` + `Input` + `Button`, centered |
| `user/layout.tsx` | `panel-thick`, `btn btn-secondary`, `[ USER PORTAL ]`, grid + ASCII bg | clean left sidebar, styled links, logout button |
| `mock-app/test-env` | `bg-[#0f0f16]` raw hex | `bg-bg-panel` / `bg-accent-red` tokens |
| 3 consoles | (already premium) | unchanged |

All existing class names are preserved (only restyled) so legacy JSX does not break.

## 7. Realtime strategy

JSON polling (SSE proxy buffers streams → rejected). All feeds:
`/accounts`, `/admin/stress/status`, `/admin/stress/events?limit=1500ms`,
`/alerts/recent`, `/blocked-transfers`, `/wallet/{addr}/transactions`.

## 8. Accessibility / quality gates

- `text-text-primary` on `bg-bg-panel`/`bg-accent-green` → ≥ 4.5:1 (green button
  uses dark text).
- `min-h-[100dvh]`, keyboard focus rings (`focus:ring-1 focus:ring-accent-green/20`).
- Skeleton + empty + error states in each table/list.
- `font-mono` on all numeric columns.

## 9. Local Docker

`docker compose up --build` → FE `:3000`, BE `:8000`, event-service `:3007`.
SQLite in a named volume (idempotent 20-account seed). PostgreSQL optional.
No external deploy config remains (HF sync CI removed; HF Space frontmatter
stripped from root README).
