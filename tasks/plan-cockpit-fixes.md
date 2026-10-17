# Plan: Cockpit Data + Tab UX + Stability (HF Spaces)

## Context
The *startup* "treo" (stuck on Starting) was already resolved in `c5df2a4`
(gateway on `$PORT`=7860 instead of hardcoded 3000; SQLite DELETE journal).
The Space now boots to `Backend ready after 3s`. This plan covers the
**runtime/functional** gaps the user reported *after* startup works:

1. Compliance rulebook → "No matching policies found"
2. Security case queue → summary shows "Pending 20" but table is empty
3. "Mở 3 tab" floating button is unreliable; only /trade opens
4. AI offline (3 stale `HF_*` env vars)
5. Stress panel label + missing metrics
6. Trade ↔ blockchain

> The pre-existing `tasks/plan.md` is a *stale, different* effort (repo
> restructure, Oct 6) and is **not** touched here.

## Findings
- **Routes (fixed in 713f1f0):** FE calls `/api/ops/compliance/...` but phase3/phase4
  routers were mounted under `/api` only (no `/ops/`) → 404 → empty rulebook. Already
  added `/api/ops` mounts. Same applies to `/api/ops/security/case-summary`,
  `/alerts-summary`, `/notifications` → now resolve.
- **Seed (fixed in 713f1f0):** `policy_rules` + `transactions` were never seeded
  (`seed_universe()` early-returns once 10K wallets exist). Added idempotent
  `seed_policy_rules()` (8 AML rules) + `seed_investigation_cases()` (12 demo high-risk
  tx), always-run from `main._initialize_database()`.
- **Case queue mismatch:** `get_case_summary` counts **all** `Transaction` rows incl.
  nil-risk faucet inflows (the 20 `faucet_*` credit rows stress_service creates with
  `normalized_risk_score=NULL`), but `/api/cases` excludes them (`norm_risk>=0 OR
  is_flagged`) → "Pending 20" while the table is empty. → **T1** makes the summary
  use the same predicate so totals match the queue.
- **Tab opener:** best-effort `window.open` on mount is popup-blocked; the 2nd
  `window.open('/stress')` is then silently blocked → only /trade opens. → **T2**
  replaces the floating button with a header dropdown + per-tab fallback gestures.
- **AI offline:** `config.py:90` reads `HF_API_TOKEN=os.getenv("HF_TOKEN","")`; the
  text-generation path uses **Cloudflare** (`CLOUDFLARE_API_TOKEN`,
  `hf_security_analyst.py`) not HF Inference. The 3 stale `HF_*` envs
  (`HF_TOKEN`/`HF_API_TOKEN`/`HF_INFERENCE_URL`, all "Updated Apr 19") plus likely-empty
  Cloudflare token → AI off. → **T3** (user action: set Space Secrets).
- **Trade:** `send_eth` docstring = "Simulate send ETH ... (no on-chain transfer)" →
  `/send` is a **DB-ledger simulation** (works on HF). Real on-chain broadcast lives
  in `/api/trace` via `trace_onchain.py` (RPC-gated → 502 on HF, needs Anvil). → **T5**
  (docs).

## Tasks

### Phase 1 — Data integrity (cases consistent)
- **T1** fix `get_case_summary` to count only real cases (`is_flagged OR
  normalized_risk_score IS NOT NULL`), matching `/api/cases`.
  - Files: `backend/app/phase3_governance.py` (add `or_` import + predicate on the 3
    count queries).
  - AC: `case-summary` totals == `/api/cases` queue count; 20 faucet inflows excluded.
- **Verification:** `hud logs` show `Seeded 12 demo investigation cases`;
  `GET /api/ops/security/case-summary` → PENDING 8 / FRAUD 3 / VERIFIED 1 / unassigned 12.

### Phase 2 — Tab UX (header dropdown)
- **T2** refactor `dashboard-auto-open.tsx` → header dropdown (Trade / Stress / Open
  all 3); drop auto-on-mount popup spam; keep a fallback modal when popup-blocked.
  - Files: `frontend/src/components/dashboard-auto-open.tsx` (isolated, low-risk).
  - AC: dropdown reliably opens each tab (gesture); no silent 1-tab popup on load.

### Phase 3 — Stress panel metrics
- **T4** add wallet-count + uptime + injection-rate to `stress/page.tsx`.
  - Files: `frontend/src/app/stress/page.tsx`.
  - AC: stress panel shows Tracked wallets / Uptime / TPS.

### Phase 4 — AI (requires user / Space Secrets)
- **T3** set `CLOUDFLARE_API_TOKEN` + valid `HF_TOKEN` in Space **Secrets**; redeploy
  so `Failed to load ML model` traceback (from `c5df2a4`) surfaces.
  - AC: AI assistant responds; scanner logs `ML model loaded successfully`.

### Phase 5 — Trade ↔ blockchain (docs only)
- **T5** document: `/send` is simulated (HF-safe); on-chain is `/api/trace` (Anvil,
  HF-unavailable).

## Verification (after full deploy of HEAD)
- `GET /api/ops/compliance/policy-rules` → `{count:8, items:[...]}`;
  `GET /api/cases?limit=500&min_risk=0` → `{count:12, cases:[...]}`.
- Dashboard: Compliance rulebook 8 rows; Security queue 12 rows, summary consistent.
- Header dropdown opens Trade + Stress.
- Stress panel shows wallets / uptime / TPS.
