# Tasks: Unified Sentinel Console

## Phase 1 — Foundation (Agent A)
- [ ] T1: `src/lib/features.ts` — unified feature map with groups, order 0-19, icons
- [ ] T2: `src/components/navigation/sidebar.tsx` — left sidebar, groups, nav links, collapse toggle
- [ ] T3: `src/app/reporting/layout.tsx` — layout with sidebar + header (no role switcher)
- [ ] T4: `src/app/reporting/dashboard/page.tsx`` — single-page entry (no ROLE_DEFINITIONS)
- [ ] T5: merge duplicate feature definitions in `src/components/dashboard-utils.tsx` (flatten ROLE_DEFINITIONS → FEATURE_MAP; remove SIDEBAR_GROUPS / ROLE_ICONS / QUICK_ROUTES / TONAL_STYLES unused)

## Phase 2 — Dashboard core (Agent B)
- [ ] T6: `src/components/live/dashboard.tsx` — remove role switching, render sidebar feature index panels, remove ZPatternRows
- [ ] T7: `src/components/live/fetch-helpers.tsx` — load all domains (no role filter), rename to useDashboardData
- [ ] T8: `src/components/live/z-rows/index.tsx` — remove; replace with consolidated zones
- [ ] T9: `src/components/panels/*` — pass unified props; remove role-specific gate logic
- [ ] T10: `src/app/layout.tsx` / `providers.tsx` — keep, ensure all-in on single app

## Phase 3 — UI clean & global (Agent C)
- [ ] T11: `src/app/stress/page.tsx` — link from sidebar; small polish
- [ ] T12: `src/app/trade/page.tsx` — link from sidebar
- [ ] T13: `src/app/mock-app/test-env/page.tsx` — remove (duplicate)
- [ ] T14: global assistant widget — reuse, no role dependency
- [ ] T15: `src/app/*/page.tsx` — add sidebar nav to user pages

## Phase 4 — Verify (Agent D)
- [ ] T16: `npx tsc --noEmit` + `npm run lint` + `npm test` full clean
- [ ] T17: cross-check sidebar features against `src/lib/features.ts` vs panels imported in dashboard
- [ ] T18: missing/unused import audit; no dead imports or unused panels
- [ ] T19: README + docs update
- [ ] T20: final review pass: no comments in code, no role references, no duplicates
