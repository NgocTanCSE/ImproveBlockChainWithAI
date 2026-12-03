# Kế hoạch chuyển FE: Next.js/React → Rust (Leptos)

Quyết định đã chốt (2026-12-03):
1. **Strangler**: build cạnh Next trong lúc dev, port dần, commit cuối XOÁ Next hoàn toàn.
   → **Acceptance: repo cuối KHÔNG có 1 tham chiếu Next.js nào** (guard test).
2. Server: **axum mới** (crate `server`) — serve static + `/api/*` proxy + login/logout cookie
   + middleware gate. Không sửa `api/gateway` Rust hiện có lần này.
3. Test: `cargo test` (logic thuần + axum handler) + `trunk build` + E2E API bằng curl
   trên Docker. Không wasm-bindgen-test, không Playwright.
4. Phạm vi: **đủ 16 page route + 3 API route** của Next (19).

Giả định (nói nếu sai):
- **A1**: Node vẫn được dùng VÀI trong Docker/CI chỉ để chạy `tailwindcss` CLI
  (scan `*.rs`). Không có next/react/jest. Muốn "0 node luôn" → nói, tôi port CSS thuần.
- **A2**: socket.io (`new-threat` toast) **bị bỏ** — giữ polling 2s (đã là trade-off
  README ghi nhận). Không viết socket.io client Rust.
- **A3**: `web/` (mới) build song song, `frontend/` (cũ) xoá ở commit cuối + `git mv web frontend`
  là bước cuối (hoặc giữ `web/` — default: đổi tên về `frontend/`).

## Kiến trúc đích

```
:3000 gateway (Rust, GIỮ NGUYÊN)
   HTTP/*  → axum `web/server` :3001  (static dist + auth + proxy /api → backend:8000)
   WS/*    → event-service :3007
backend:8000 (FastAPI, KHÔNG ĐỤNG)
```

Workspace:
```
web/
├── Cargo.toml           # [workspace] members = ["server","ui"]
├── server/              # axum bin: static, /auth/login, /auth/logout, /api/* proxy, middleware
├── ui/                  # leptos cdylib (csr): src/lib.rs, components/, pages/
│   └── index.html       # TRUNK ENTRY — build LUÔN từ đây: `cd web/ui && trunk build --release --dist ../dist`
├── styles.css           # port từ frontend/src/app/globals.css (token :root giữ nguyên)
└── fixtures/            # golden JSON từ backend thật (P0)
```

## Hợp đồng (contract) — agent KHÔNG được tự ý đổi

### API của server (R1 sở hữu; R2–R4 chỉ là client)
- `POST /auth/login` JSON `{username,password}` → form-encode → `backend:8000/auth/login`
  → Set-Cookie `sentinel_token` (HttpOnly, SameSite=Lax, Path=/, Max-Age=3600,
  Secure khi `APP_ENV=production`) → trả `{user}` **không chứa token**. Lỗi backend →
  401 JSON `{error}`.
- `POST /auth/logout` → xoá cookie, 204.
- `/api/*` → forward sang `backend:8000` + method/query/body; nếu request không có
  `Authorization` thì lấy cookie `sentinel_token` → `Bearer`. Không forward cookie sang backend.
- Public (không cần cookie): `/login`, `/api/auth/*`, `/healthz`, asset
  (`*.css|js|wasm|svg|png|ico`, `/assets/*`, `/_next` KHÔNG còn).
- Còn lại (HTML route) khi chưa có cookie → `303 /login?next=...`.
- `GET /*` → serve `web/dist` (SPA fallback `index.html`), KHÔNG fallback cho `/api/*` (404 JSON).

### ROUTES (16 page, đúng thứ tự Next hiện tại)
`/` (redirect→/reporting/dashboard), `/login`, `/reporting/dashboard`, `/stress`,
`/user`, `/user/dashboard`, `/user/exchange`, `/user/transactions`, `/user/history`,
`/user/profile`, `/user/api`, `/user/batch`, `/user/wallet`,
`/insights/wallet/{addr}`, `/insights/case/{txHash}`, `/insights/policy/{policyId}`

### API client (R2 sở hữu, dùng chung — port từ `frontend/src/lib/api.ts`)
- `pub async fn fetch_api(path, opts) -> Result<Response>` (gửi cùng-origin, cookie tự gửi).
- `unwrap_payload::<T>()` (envelope `{data,...}` → data), `extract_error_message`.
- Types `serde::Deserialize` cho: DashboardStats, Alert, BlockedTransfer, Wallet,
  WalletScanResult, CaseItem, PolicyRule, SloMetrics, ... (lấy từ interface trong api.ts —
  **mọi field optional dùng `Option<T>`, KHÔNG đặt default bịa**).
- Formatters: `format_eth`, `format_percent(value: f64, digits)`, `format_address`,
  `risk_level_from_score` — sao chép đúng hành vi test hiện tại (đọc file test cũ làm spec).

### Design tokens
- `styles.css` port từ `globals.css`: giữ nguyên `:root` token (--canvas-rgb, --phosphor...),
  drop class scanline/grain nếu không dùng. Tailwind giữ nguyên cấu hình
  `content: ["./ui/src/**/*.rs"]`.

## Phases

### P0 — Manager scaffold (TRƯỚC, tôi làm, 1 lần)
- [ ] `web/` workspace: axum ping `/healthz`, leptos hello, trunk build OK,
      `cargo workspace` 2 members, `styles.css` + `tailwind.config` trỏ `web/ui/src`.
- [ ] Golden fixtures: curl từ compose đang chạy (`:8000`) ~8 endpoint → `web/fixtures/*.json`.
- [ ] `scripts/check_no_nextjs.sh` (guard, chạy được ngay — lúc này SẼ fail, ghi chú):
      cấm `next`, `react`, `jest`, `.tsx`, `frontend/package.json` trong tree.
- [ ] Commit scaffold riêng.

### P1 — Wave 1 (2 agent song song, KHÔNG chồng file)
Gate A khi cả 2 xong → mới mở Wave 2.

**R1 — Agent `server`** (ownership: `web/server/**`, `entrypoint.sh`, `Dockerfile`,
`docker-compose.yml`, `.github/workflows/ci.yml` *chỉ job frontend→rust*)
- T1.1 axum bin: config `BACKEND_URL` env; router: `/healthz`, `/auth/login`,
      `/auth/logout`, `/api/*` (proxy + Bearer injection), static serve dist + SPA fallback.
      Spec từng handler như mục "API của server" phía trên. Đọc
      `frontend/src/app/api/auth/login/route.ts`, `route.ts` (proxy),
      `frontend/src/lib/auth-paths.ts`, `frontend/src/middleware.ts` làm **đúng** hành vi.
- T1.2 Middleware gate public paths (test: không cookie → 303 cho HTML, 401 cho /api,
      200 cho asset+login).
- T1.3 Cookie: `tower-http`? Dùng header Set-Cookie tay (tránh thêm dep) hoặc
      `cookie` crate — quyết định trong code, test cookie attributes (HttpOnly, SameSite).
- T1.4 Tests (`web/server/tests/`): tower `oneshot` với mock backend (`axum` ephemeral
      listener trả JSON): login success/fail, proxy inject Bearer, 401/303/200 matrix,
      proxy timeout → 502. **Tuyệt đối không gọi backend thật trong unit test.**
- T1.5 Docker: Dockerfile stage `frontend-builder` đổi từ `node:18` →
      `rust:1.???-slim` + `rustup target add wasm32-unknown-unknown` + `cargo install trunk`
      (cache bằng `cargo install --locked trunk`), `trunk build --release --release-path web/dist`.
      entrypoint: bỏ `node server.js`, start axum. Compose: không đổi topology ports.
      **KHÔNG xoá `frontend/` ở phase này** (Next vẫn build được ở nhánh dev).
- T1.6 CI: job frontend đổi thành `cargo fmt --check` + `cargo test` (workspace) +
      `trunk build` + `scripts/check_no_nextjs.sh` (vẫn FAIL — đánh dấu
      `|| true` kèm TODO "bật ở commit dọn Next"). Khi T1.6 xong → bật hẳn nếu P3 đã tới.
- Verify: `cargo test -p server` xanh; `docker compose build` thành công;
      curl E2E-lite: login qua axum với backend thật.
- KHÔNG CHẠM: `frontend/**` (cũ), `backend/**`, `ai/**`, `web/ui/**`.

**R2 — Agent `ui-lib`** (ownership: `web/ui/src/lib/**`, `web/ui/src/components/ui/**`,
`web/styles.css`, `web/tailwind.config.ts`)
- T2.1 `styles.css` port token + base layout từ `frontend/src/app/globals.css`
      (đọc file, giữ `:root` nguyên vẹn; bỏ phần không phải token).
- T2.2 `lib/api.rs` — port `frontend/src/lib/api.ts` (873 dòng):
      fetch wrapper + types + unwrap/error helpers. **Mỗi type một test fixture**
      deserialise từ `web/fixtures/*.json` (P0 đã có). `ask_dashboard_assistant` port luôn.
- T2.3 `lib/format.rs` — port formatters + `lib/auth_paths.rs` + `lib/features.rs`
      (FEATURES array 20 entries, đọc `frontend/src/lib/features.ts`).
      Port test: `frontend/src/lib/__tests__/utils.test.ts` + `auth-paths.test.ts` +
      `dashboard-utils.test.tsx` (formatter cases) → `web/ui/tests/*.rs`, giữ NGUYÊN
      kỳ vọng số liệu (0.85% / 0x1234...5678 / ...).
- T2.4 `components/ui/` — 18 primitive (button, badge, tabs, dialog, dropdown, tooltip,
      select, separator, label, input, table, toast, zone, readout, hazbar, empty,
      sheet, detail-dialog, skeleton nếu có). Port sang Leptos `view!`; dialog/dropdown/
      tooltip cần keyboard + `aria-*` (đọc Radix usage để bắt hành vi: Esc đóng,
      focus trap cơ bản). KHÔNG thêm dep nặng; web-sys được phép.
- T2.5 Toast context (`toast-context.tsx` → `lib/toast.rs` provider, `crypto.randomUUID`
      → uuid crate hoặc `Date.now+random` — **id phải không được dùng `Math.random` một mình**;
      dùng `uuid::Uuid::new_v4`).
- Verify: `cargo test -p ui` (logic thuần) + `cargo clippy` + `trunk build`.
- KHÔNG CHẠM: `web/server/**`, `frontend/**` (đọc được để port), panels (R3), pages (R4).

### P2 — Gate A → Wave 2 (2 agent song song)
Gate A checklist: R1+R2 xanh; `trunk build` sinh dist; axum serve được trang trắng
cosmetics; tôi review contract chưa đổi.

**R3 — Agent `dashboard`** (ownership: `web/ui/src/pages/dashboard/**`,
`web/ui/src/components/panels/**`, `web/ui/src/components/live/**`,
`web/ui/src/components/navigation/**`, `web/ui/src/components/assistant*`)
- T3.1 `pages/dashboard.rs` — port `reporting/dashboard/page.tsx` + `layout` + sidebar
      (`navigation/sidebar.tsx`): 1 router (`leptos_router`) với query `?feature=`.
- T3.2 `lib/poll.rs` — port `fetch-helpers.tsx` (polling 2s, load all domains):
      `create_resource`/setInterval trong Leptos. BỎ socket.io (ghi chú trong code là
      quyết định A2). `Math.random` alert id → `Uuid::new_v4`.
- T3.3 `panel-registry` → `match feature_id` router trong Leptos (không trait object).
- T3.4 **17 panel** — mỗi panel 1 file, port tuần tự theo thứ tự registry:
      overview, alert-queue, case-queue, notification, policy-rules, audit, batch-upload,
      reporting-summary, feature-store, model-registry, organization, api-access,
      pipeline, diagnostics-logs, slo, data-integrity, wallet-intelligence.
      Chart: recharts → **SVG tự viết** (có mẫu `wallet-flow-graph.tsx` để nhấc pattern);
      chỉ 3 file dùng recharts (alert-queue, dashboard-utils, wallet-deep-scan).
      **KHÔNG dữ liệu bịa**: port nguyên trạng `DEFAULT_API_KEYS`-style bị bỏ rồi —
      đọc panel cũ đã sửa để giữ empty state.
- T3.5 Panel `batch-upload` + `stress` page cũng ở đây (hoặc để R4 — R3 làm batch-upload).
- T3.6 `/reporting/dashboard` không còn `Math.random`/dữ liệu bịa → grep guard test
      (`web/ui/tests/no_bogus_data.rs`).
- Verify: `cargo test -p ui` + `trunk build`; tôi review từng panel so fixture.
- KHÔNG CHẠM: `web/server/**`, `wallet/`, `insights/`, `user/` pages.

**R4 — Agent `wallet-pages`** (ownership: `web/ui/src/pages/wallet/**`,
`web/ui/src/pages/insights/**`, `web/ui/src/pages/user/**`, `web/ui/src/pages/stress.rs`,
`web/ui/src/components/wallet/**`, `web/ui/src/components/wallet-network-graph.rs`)
- T4.1 Wallet insight suite (10 file): `wallet-analytics.rs` (logic + port test
      `wallet-analytics.test.ts` nguyên kỳ vọng), `wallet-verdict`, `wallet-deep-scan`,
      `wallet-identity`, `wallet-transactions`, `wallet-counterparty-mix`,
      `wallet-flow-graph` (SVG) + `wallet-graph-layout.rs` (**port test nguyên 21 case**),
      `wallet-network-findings`, `wallet-panel`, `wallet-test-fixtures.rs`.
- T4.2 `/insights/{wallet,case,policy}` — page bọc wallet suite + case/policy.
- T4.3 `/stress` page + 9 trang `/user/*` (dashboard, exchange, transactions, history,
      profile, api, batch, wallet, page). Trang `/user/exchange` quan trọng nhất
      (dialog warning/blocked — port `sendProtectedTransfer` 403→blocked mapping).
- T4.4 `DEMO_WALLET` → port nguyên `demo.rs`, không bịa thêm.
- Verify: `cargo test -p ui` (đặc biệt graph-layout + analytics test port) + `trunk build`.
- KHÔNG CHẠM: dashboard/panels, server.

### P3 — Manager (tôi): cắt Next, hợp nhất
- [ ] Chạy E2E Docker đầy đủ: compose up → login → 19 route curl 200 (qua axum) →
      backend contract (giữ e2e_delta.sh) → `check_no_nextjs.sh` PASS.
- [ ] Parity audit: so `web/fixtures` vs response thật; grep dead code.
- [ ] **XOÁ `frontend/`** (cũ) + `frontend/.next`, `node_modules` (1GB+), jest configs,
      `frontend/package.json`. `git mv web frontend` (hoặc giữ web/ nếu bạn chọn).
- [ ] Bật hẳn `check_no_nextjs.sh` trong CI (bỏ `|| true`).
- [ ] `entrypoint.sh`/Dockerfile/compose còn sót gì → dọn.
- [ ] `.gitignore`: `/web/target` (hoặc `/frontend/target` sau mv), xoá entry `.next`.
- [ ] README (mục "Cấu trúc" + stack) + **ADR-004: FE port sang Leptos/axum, bỏ Next**.
- [ ] Screenshot parity: chromium headless so trang cũ (đã chụp P0) vs mới — nếu lệch to → sửa.
- [ ] Commit tách: (a) web scaffold+port, (b) xoá Next+CI, (c) docs.

## Rủi ro & giảm
| Rủi ro | Giảm |
|---|---|
| Agent yếu tự đặt tên/đổi contract | Mục "Hợp đồng" phía trên = ràng buộc; mỗi task có test cụ thể tên sẵn |
| Trùng file giữa 4 agent | Ownership liệt kê rõ "KHÔNG CHẠM"; Wave 2 chỉ mở sau Gate A |
| Quota agent chết giữa chừng | Task chia mục T.x đánh số; agent báo cáo từng mục → tôi resume bằng sessionID |
| Parity lệch | fixtures golden + port test cũ nguyên kỳ vọng + screenshot P0 |
| trunk/wasm thiếu trong Docker | P0 tôi verify trước, T1.5 có lệnh cài exact |
| `.git/target` lấp repo | `.gitignore` ở P0 |
| Recharts → SVG thiếu | Pattern `wallet-flow-graph.tsx` đã có sẵn |

## Definition of Done (cả dự án)
- [ ] `cargo test` (server+ui) xanh; `trunk build --release` xanh
- [ ] `docker compose up` :3000 chạy đủ 16 route, login hoạt động
- [ ] `scripts/check_no_nextjs.sh` PASS (0 file `.tsx`, 0 `next`, 0 `react`)
- [ ] E2E backend contract giữ nguyên (103 pytest Python không đổi)
- [ ] README + ADR-004 cập nhật; `.next`/`node_modules` không còn trên disk

## P0 kết quả (đã verify, 2026-12-03)
- rustc/cargo 1.100.0, trunk 0.22.2, target wasm32-unknown-unknown cài sẵn.
- crates.io reachable; leptos 0.7.8 + leptos_router 0.7.8 compile OK
  (LƯU: leptos_router 0.7 KHÔNG có feature "csr" — đừng đặt).
- `cargo test -p server`: 3/3 pass (scaffold). `cargo check -p ui`: OK.
- `cd web/ui && trunk build --release --dist ../dist` → dist/index.html + ui_*.wasm (63KB).
- `web/.gitignore` che target/ + dist/.

## Thứ tự giao 4 agent (K2, theo wave)
- Wave 1 NGAY: R1 (server) + R2 (ui-lib). 2 điểm quota.
- Gate A: cargo test -p server + -p ui xanh, trunk build OK.
- Wave 2 sau Gate A: R3 (dashboard) + R4 (wallet-pages).
- K2 là model code-only: prompt mỗi task phải có file đích + test tên sẵn + lệnh chạy
  cụ thể; tôi review diff từng wave, không để agent tự đặt contract.
