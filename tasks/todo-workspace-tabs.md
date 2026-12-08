# Todo — Round 5: workspace tabs, trade removal, retrain automation

Two-tab console (Quan sát / Test) over one `?feature=<id>` registry; the trade
UI (`/user/*`) is gone; the analyst label → retrain → promote loop is gated and
automatable.

## Workspaces
- [x] `workspace_for()` / `features_for_workspace()` / `workspace_landing()` in
      `web/ui/src/features.rs`; absorbed tabs follow their root host
- [x] Workspace switch (Quan sát / Test) in the sidebar and the mobile top bar;
      Test lands on Scan (22), Observe on Overview (0)
- [x] Sidebar rows filtered by active workspace; pinned routes (`/lab`, `/stress`)
      stay pinned shortcuts
- [x] `render_panel(22)` still returns the scan console (the Test workspace embeds it)

## Trade removal
- [x] `web/ui/src/pages/user.rs` deleted; `/user` and `/user/*rest` redirect to
      `/reporting/dashboard?feature=22` instead of 404
- [x] e2e script checks the legacy bookmarks resolve (200 via SPA shell)

## Test workspace (`?feature=22`)
- [x] `TestWorkspacePanel` composes scan console + scenarios/eval + batch CSV +
      wallet fixture on one page; `LabPage` is a thin wrapper over the same
      component so `/lab` and `?feature=22` cannot drift
- [x] `?feature=9` deep link scrolls to the Batch group (anchor, runs once)
- [x] Batch upload blocks submission while rows are invalid
- [x] `panel_registry` tests: registry integrity, absorbed-tab slugs, host titles

## Retrain automation (found unsafe while surveying; fixed in scope)
- [x] `retrain()` no longer trains on the leaky `transaction_dataset.csv`
      (non-leak AUC 0.479): it trains on the behaviour benchmark archetypes +
      analyst feedback rows, same extractor as the scanner
- [x] Seed-level split: train seeds `0..N`, eval seeds `100_000..100_000+N`,
      disjoint so a retrain cannot memorise its own eval rows
- [x] Gate before promote: AUC ≥ 0.85 and FP ≤ 0.02 at the selected operating
      point; a failing retrain leaves the served artifact untouched
- [x] Version dirs are siblings of `ai/current` (never nested); the promote
      symlink swap is atomic and restored if the registry commit fails
- [x] Metrics always carry `benchmark_validation`, so a promoted model stays
      decision-eligible instead of silently dropping ML to advisory
- [x] Labels are marked `used_for_training` only after a successful promote
- [x] Worker retrains only when ≥ `RETRAIN_MIN_LABELS` (default 5) pending labels
- [x] Endpoints: `POST /feedback/decision` (idempotent, token actor, audit row),
      `GET /feedback/labels` (counts + last retrain + served validation),
      `POST /ops/model/retrain` (admin only)

## Found and fixed while QA-ing this round
- [x] Sidebar/pills never re-rendered on `?feature=<id>` change: plain `i64`
      props do not propagate router query changes into component children.
      `active_feature` is now a `ReadSignal<i64>` down
      ConsoleShell → Sidebar/WorkspaceTabs; leaves read `.get()`.
- [x] Browser POSTs through the axum proxy arrived with a corrupted body
      (spurious leading CRLF, truncated tail) → FastAPI 422 on every scan.
      Real cause was the single-port **gateway** (`api/gateway`), not hyper:
      `strip_accept_encoding()` rebuilt the head and re-appended the full
      `\r\n\r\n` terminator while the last surviving header line already carried
      its `\r\n`, producing `\r\n\r\n\r\n` and shifting the body by two bytes.
      Browsers always send `Accept-Encoding` last, so every browser POST
      corrupted. Fixed the rewrite to emit exactly one terminator and added
      byte-for-byte regression tests (4). hyper also bumped 1.13.0 → 1.13.1
      while investigating (kept; #4300 wins).
- [x] Backend: 87 passed (new: `test_retrain_automation.py`, 8 tests)
- [x] AI: 77 passed (new: `test_retrain_labels.py`, 6 tests)
- [x] Rust: 102 passed (new: `workspace_tabs.rs`, `panel_registry.rs`)
- [x] Docs truth: 25 passed
- [x] `check_no_nextjs.sh` PASS
- [ ] Docker rebuild + `e2e_web.sh`
- [ ] Playwright: 1-click tab switch, manual scan decision badge, batch
      invalid-row blocking, scenario eval PASS, no horizontal overflow
- [ ] Commit
