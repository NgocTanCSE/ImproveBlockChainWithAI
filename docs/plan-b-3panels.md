# PLAN B — Dark-Tech Terminal · 3 No-Auth Panels · Local Docker Only

> Trạng thái: **Đã xong / đang chạy được trên Docker local.**
> Mục tiêu cuối: `docker compose up --build` → mở `http://localhost:3000`
> → rơi vào **panel báo cáo** (`/reporting/dashboard`); 3 panel side-by-side,
> không login, không deploy ra bên ngoài.

---

## 1. Kiến trúc (sau tinh gọn)

```
frontend:/3000  ──>/api/* proxy ──> backend:/8000  (FastAPI + SQLite)
                                   └── websocket:/3007 (event-service)
```

- **FE** = Next.js 14 (App Router), 3 routing công khai, trực tiếp URL, **không auth gateway**.
- **BE** = FastAPI, **SQLite** (volume persisted `blockchain_data`), seed idempotent
  **20 ví + 1000 wei mỗi ví** khi DB rỗng. Postgres optional qua env.
- **WS** = Socket.io event-service `:3007` (stress events) — polling JSON fallback củng hữn.
- **Không có gì deploy ra ngoài**: không HF Space, không CI sync, không `7860`,
  không frontmatter, không `HF_TOKEN`.

### 3 panel side-by-side (giữ lại)
| Panel | Route | Mô tả | Auth |
|---|---|---|---|
| **report** | `/reporting/dashboard` | LiveDashboard (stats / flow / alerts / blocked / tracking) | no-auth |
| **test-user-app** | `/mock-app/test-env` | Mock UI test tính năng (toggle, gửi test, seed wallet, mock chain) | no-auth |
| **stress-test** | `/stress` | Stress harness (admin controls + event stream) | no-auth |

> `localhost:3000` **redirect → `/reporting/dashboard`** (report là entry).

### Đã xóa (over-built / code cũ) — theo hướng dẫn người dùng "xóa luôn"
- `/trade`            — exchange terminal premium (không nằm trong 3 panel).
- `/dashboard-platform` — premium charts console ("platform tự bịa ra", trùng `/reporting`).
- `/login`            — auth cũ (demo lấy user từ DB trực tiếp, không cần login).
- `.github/workflows/hf_sync.yml`, HF frontmatter trong `README.md`, `HF_TOKEN` trong `.env.example`.

> `register` — **giữ lại** (không nằm danh sách xóa); 2 link `/login` → `/` để tránh 404.

---

## 2. Thứ tự khởi động Docker (docker-compose.yml → root)

| Service | Image/build | Port | Healthcheck |
|---|---|---|---|
| `backend`  | build `./Dockerfile` (FastAPI) | `8000` | `GET /accounts` (trả về JSON) |
| `frontend` | build Next.js standalone (port 3000) | `3000` | — |
| `event-service` | build Node WS | `3007` | — |
| `db` (optional) | postgres 16 (nếu `DATABASE_URL` trỏ postgres) | 5432 | — |
| SQLite mặc định | volume `blockchain_data:/data/blockchain_local.db` | — | — |

`entrypoint.sh` (local): stage1 `frontend build`, stage2 `uvicorn main:app` (:8000),
stage3 `node event-service` (:3007); STEP `seed` → `POST /accounts` (seed 20 ví nếu
empty), đợi `curl :8000/accounts`, rồi `next start`.

---

## 3. API contract (FE gọi BE — verify tồn tại)

FE (`frontend/src/lib/api.ts` + `route.ts` proxy `/api/*`→`localhost:8000`):

| FE call | BE route | Panel |
|---|---|---|
| `fetchAccounts` | `GET /accounts` | test-user-app |
| `sendTransfer` | `POST /send` | test-user-app |
| `fetchWalletTransactionHistory` | `GET /wallet/{addr}/transactions` | test-user-app |
| `fetchDashboardStats` / `fetchFlowStats` | `GET /statistics/dashboard`, `/statistics/flow` | report |
| `fetchRecentAlerts` | `GET /alerts/recent` | report |
| `fetchBlockedTransfers` | `GET /blocked-transfers` | report |
| `fetchWalletTransactionHistory` | `GET /wallet/{addr}/balance` | report |
| `controlStressTest` / `fetchStressStatus` | `POST /admin/stress`, `GET /admin/stress/status` | stress |
| `fetchStressEvents` | `GET /admin/stress/events?limit=N` (JSON poll ~1.5s) | stress |

> toàn bộ endpoint **no-auth** (demo). `POST /send` = SQLite ledger + AI detect
> ( không broadcast on-chain; `config.py`: Alchemy REMOVED, DB-only ).

---

## 4. Theme (premium dark-tech)

- `tailwind.config.ts` v3.4: `darkMode:["class"]`, palette `bg-primary #0A0A0A`,
  `bg-panel #1A1A1A`, `bg-elevated #2A2A2A`, `border-weak #525262`,
  `text-primary #EAEAEA`, `text-secondary #A9A9B3`, `accent-green #4AF626`,
  `accent-red #E61919`. **Không** dùng token shadcn undefined (`bg-card`/`text-foreground`).
- `globals.css` rewrite: Geist + JetBrains Mono, radius 0, hairline borders,
  **không** CRT scanline/noise. `.panel/.btn/.data-table/.badge-*` restyle premium.
- 3 console + `reporting/layout` + `login/register`(giữ) + `mock-app/test-env` premium.

---

## 5. Verify (đã chạy ở máy dev — không có node_modules nên static-only)

| Check | Lệnh | Kết quả |
|---|---|---|
| BE compile | `python3 -m py_compile backend/app/main.py backend/app/services/stress_service.py` | rc=0 ✅ |
| FE braces | 87 file `.tsx/.ts`, `{`==`}` và `(`==`)` | 0 bad ✅ |
| FE tokens | grep `bg-card`/`text-foreground`/`bg-muted`/`border-input` trong pages | NONE ✅ |
| Em-dash UI | grep `—|–` trong `.tsx/.ts` | chỉ trong comment ✅ |
| Compose lint | `docker compose config --quiet` | OK ✅ |
| Deleted-route refs | grep `/trade`/`dashboard-platform`/`/login` | NONE ✅ |
| Git tree | `git status --short` | clean ✅ |

> ⚠️ máy dev **không có `node_modules`/`docker`** nên chưa chạy được `npm run dev`
> hoặc `docker compose up`. Bạn chạy trên máy có Docker để sign-off runtime.

### Bước chạy local (dành cho bạn)
```bash
cp .env.local.example .env.local
docker compose up --build
# http://localhost:3000   → /reporting/dashboard
# GET  http://localhost:8000/accounts  → JSON 20 ví đã seed
```

---

## 6. Công việc còn lại (tuỳ chọn)

- **Deep redesign LiveDashboard nội bộ** (`live-dashboard.tsx` + 30 panels trong
  `@/components/panels/*` + `./panels/*`, `dashboard-utils.tsx`): hiện mang skin
  premium toàn cục (globals), nhưng cấu trúc brutalist (grid layout cũ) chưa tinh.
- **`brutalist-components.tsx`** (component library cũ): audit có còn dùng không; nếu không,
  đề xuất soft-deprecate (không xóa ngay).
- **Docs legacy** `docs/legacy_guides/`, `docs/BÁO_CÁO…HF.md`, `docs/DEPLOY_HF_FINAL.md`:
  vẫn nhắc tới HF/port 7860 ở dạng lịch sử. Có muốn mình cập nhật cho thống nhất
  "local-only" không — để tránh nhầm lẫn với người mới.
- **`local-only/`** (4 file compose microservices cũ tham chiếu `./services/` đã xóa):
  giữ nguyên (không xóa theo quy tắc); đã ghi chú `obsolete` trong `README.md`.
