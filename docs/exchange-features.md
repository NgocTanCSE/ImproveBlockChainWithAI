# Exchange Feature Set — reference

The three consoles (`/trade`, `/stress`, `/dashboard-platform`) are styled as a
real exchange terminal. Below is the **real-exchange feature list** (Binance /
Bybit / TradingView surface) and how each maps to this stack. Scope: a
**wallet-transfer risk terminal** (transfer ledger + AI detection), **not** an
order-book matching engine — there is no `Order`/`Match` layer.

## 1. Market / price surface
- Live price ticker tape (header).
- Candlestick chart with timeframe selector (1m/5m/15m/1h/1d).
- OHLCV crosshair + hover indicator.
- Orderbook depth ladder (bids/asks, cumulative %.
- Recent-trades tape (price, size, direction, time).
- Price indicators: last / 24h change / high / low / volume.

**Mapping here:** `/trade` shows a synthetic **Index Price line chart**
(recharts `LineChart`) over recent blocks — used as a time axis so transfers
land on a realistic price spine. `/dashboard-platform` shows
**detection-rate-by-case** + **risk-distribution** charts.

## 2. Trading / order entry
- Order panel: limit / market / stop-limit, qty + price.
- Asset selector (ETH, BTC, USDT, …).
- Position / open-orders / order-history panels.
- Account balance sidebar + equity curve.
- Margin / leverage toggle.

**Mapping here:** there is **no order entry** (this is a transfer-risk terminal).
The `/trade` "Transfer" form is the *equivalent* user action: pick a source
wallet (20 seeded accounts), enter a receiver + amount (ETH), submit →
`POST /send` (simulated ledger + AI scan). This is the terminal's "trade" in the
wallet-transfer domain.

## 3. Wallet / identity surface
- Wallet connect (meta-mask / wallet-connect style).
- Deposit / withdraw modals.
- Address book / favourites.
- Risk score badge on address.
- Transaction history + filters.

**Mapping here:** `/trade` wallet sidebar lists the 20 seeded accounts with
balance + risk badge; clicking a row pre-fills the "From". `GET /wallet/{addr}/balance`
+ `/wallet/{addr}/transactions` back the history. Receiver risk is scored live
by `MultiAgentDetectionEngine` and surfaced as a `RiskBar`.

## 4. Risk / surveillance (this app's core)
- Real-time alert feed (scam / ML / flash-loan / dusting / tumble).
- Per-address risk score + category (low/medium/high/critical).
- Blocked-transfer list + reason.
- Case-mix injector (operator stress tool).
- Detection accuracy by case (precision/recall bar).
- False-positive / feedback loop (analyst labels retrain).

**Mapping here:** `/system_admin` view on `/dashboard-platform` has
**seed + inject**; `/stress` is the live injector console; `/alerts` +
`/blocked-transfers` feed the tables; `CASE_RISK_FALLBACK` gives a rule score
when the ML model is absent (HF cold start, `.pkl` gitignored).

## 5. Admin / platform
- Role-based views (user / analyst / admin / sysadmin).
- System stats (total tx / alerts / blocked / uptime).
- Config: detection threshold, injector rate.
- Audit trail.

**Mapping here:** `/dashboard-platform` role selector (user / analyst /
admin / system_admin) gates the same data surface; `system_admin` exposes seed &
inject controls. No auth wall in demo (no-auth `optional_auth`), so the role
selector is a UI switch, not a login gate.

## What is deliberately NOT built
- Order matching / orderbook persistence (`POST /order`, `GET /orderbook`).
- Custodial wallet signing / private-key broadcast (ledger is DB simulation).
- WebSocket ticker push (HF Spaces free tier blocks long-lived WS; JSON polling
  every ~1.5 s is the substitute).

## `/login` — why it still exists
`/login` is the **legacy** auth page for the pre-reorg admin/reporting areas.
The three new consoles are **no-auth** by design (demo posture). Leave
`/login` in place; it is dead weight for the three consoles but not deleted
(repo rule: no file deletion). It only becomes relevant if you later want a
real auth gate on `/dashboard-platform`.
