# Todo — Scan & operational fixes (round 2)

Goal: make the scan console and the surrounding operator surfaces correct for
real-world use, not just for fixture data.

## Backend
- [x] Fresh scan replaces the previous assessment score (drop `max(old, new)`)
- [x] Durable external score in `wallets.intel_risk_score` (schema + backfill in `ensure_schema`)
- [x] `assessment_score` / `screening_score` / `score_retained` / `score_source` in payload + RiskResult contract
- [x] `scan_wallet` creates unknown wallets (`wallet_created`), keeps evidence event
- [x] `GET /wallets/{address}/risk` returns `never_scanned` instead of 404
- [x] Transfer screening honours `intel_risk_score` (a quiet rescan cannot unblock a standing verdict)
- [x] `suggested_actions` aligned with `recommended_action` (no MONITOR/BLOCK contradiction)
- [x] `_is_blacklisted` also reads `wallets.is_blacklisted` (scenario/import seeds)
- [x] `POST /alerts/{id}/acknowledge` + actor from token, audit row, idempotent
- [x] `/alerts/recent` exposes `acknowledged_at` / `acknowledged_by`
- [x] Falsy-zero bug fixed in risk result assembly (`_first_number`)
- [x] Scenario loader and backfill script write/read the right field
- [x] Tests: `test_scan_workflow.py` (7), screening retention test

## Frontend (Rust/Leptos)
- [x] Scan panel: result cleared on each attempt, labelled with the scanned address
- [x] Scan panel: window + tx-limit controls (was hardcoded 50/30)
- [x] Scan panel: shows "this scan" separately from retained screening score
- [x] Wallet page: reports the fresh assessment score, not the retained one
- [x] Wallet identity: screening risk + this-scan block, blacklist badge
- [x] Verdict card uses the server's `recommended_action`
- [x] All mutating POSTs use `fetch_api_mutate` (no retry duplicates)
- [x] Shared CSV parser (`web/ui/src/csv.rs`) reports invalid rows with line numbers
- [x] Batch panel: blocks submit on invalid rows, renders result as a table
- [x] User batch page: same parser, blocks submit, table result
- [x] Alert queue: acknowledge button with optimistic row update, error surface

## Verification
- [x] Rust: 87 unit/integration tests green
- [x] Backend: 78 tests green (disposable PG :55434)
- [x] AI: 38 tests green
- [x] Docs truth: 24 tests green
- [x] `scripts/e2e_web.sh` green, `scripts/check_no_nextjs.sh` green
- [x] Playwright QA: scan unknown/flagged, batch invalid + failure table, ack flow, fonts, no horizontal overflow
- [ ] Commit
