# Fix Todo — audit remediation

## Phase 0 — Baseline
- [x] Doc audit + code inspection
- [x] Reproduce model metrics (200/15/43/0.44, AUC 0.8742, 13→0.8745, 30→0.4792)
- [ ] Commit baseline report to `ai/reports/baseline.json`

## Phase 1 — Dev A (AI/ML)
- [ ] A1 dataset provenance guard + manifest
- [ ] A2 train_model reproducibility (split→scale, CV train-only, 200/15)
- [ ] A3 regenerate metrics + model card
- [ ] A4 confidence semantics
- [ ] A5 structuring same-recipient + sliding window
- [ ] A6 cycle value + dust/self
- [ ] A7 honeypot unit safe
- [ ] A8 wallet age None vs 0
- [ ] A9 chain hopping signal
- [ ] A10 mixer DB-first, legal label
- [ ] A11 ML decision gate + score mapping
- [ ] A12 ai tests pass

## Phase 2 — Dev B (backend)
- [ ] B1 auth fail-closed + secret required
- [ ] B2 AUTH_DISABLED defaults false (code/env/compose)
- [ ] B3 `/auth/users` admin-only
- [ ] B4 `_read_wallet_risk` 503 fail-closed
- [ ] B5 shared `screen_transfer()`; batch enforced
- [ ] B6 history retention no hard delete default
- [ ] B7 audit hash chain + signature + seq
- [ ] B8 append-only trigger + verify script
- [ ] B9 actor from token (cases, wallet, policyRev)
- [ ] B10 policy audit old→new
- [ ] B11 org from token (no header trust)
- [ ] B12 4-eyes fraud confirm
- [ ] B13 compliance export case rows + hash + signature
- [ ] B14 diagnostics DB-backed; no hard clear
- [ ] B15 backend tests pass

## Phase 3 — Dev C (frontend/CI/repo)
- [ ] C1 remove fake API key defaults
- [ ] C2 remove fake org defaults
- [ ] C3 crypto.randomUUID for alerts
- [ ] C4 login page + httpOnly cookie + proxy bearer
- [ ] C5 middleware protect routes
- [ ] C6 CI workflow (backend, frontend, secret scan)
- [ ] C7 ignore venv/next/pytest caches
- [ ] C8 remove/track root git internals; verify clone
- [ ] C9 remaining fake demo data annotated/gated
- [ ] C10 README claims fixed (manager)

## Phase 4 — Manager verification
- [ ] M1 run `scripts/verify_model.py`
- [ ] M2 run backend tests
- [ ] M3 run frontend lint/tsc/jest/build (if deps install)
- [ ] M4 run repo integrity tests
- [ ] M5 Docker E2E: register/login → send → batch → audit verify
- [ ] M6 update README + docs model card
- [ ] M7 final report ID-by-ID
