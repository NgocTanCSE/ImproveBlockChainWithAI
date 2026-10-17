---
title: Blockchain AI Sentinel
emoji: 🛡️
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
tags:
- machine-learning
- security
- fraud-detection
- blockchain
- xai
- api
- docker
language: en
---

# Blockchain AI Sentinel

Một **bảng điều khiển sàn giao dịch blockchain phong cách dark-tech** cho phát hiện rủi ro nguy hiểm thời gian thực — triển khai **cục bản bằng Docker** hoặc **trên Hugging Face Spaces** (Docker Space).

---

## 🌐 Hệ thống là gì & Định vị so với các nền tảng quy mô lớn

**Blockchain AI Sentinel** là một nền tảp **trựu tượng đa tác vụ (multi-agent) + học máy (Random Forest cascade)** để phát hiện gian lận, rủi ro và tuân thủ trên chuỗi khối (on-chain). Nó tập trung vào **một nhà vận hành / một tổ chức** và chạy trên **một máy chủ duy nhất** (`http://localhost:3000` + `http://localhost:8000`), với nhật ký blockchain được **giả lập** (SQLite mặc định, tuỳ chọn PostgreSQL).

### So sánh nhanh với các nền tảng doanh nghiệp lớn

| Khía cạnh | Các nền tảng lớn (Chainalysis, Elliptic, TRM Labs, Crystal/AnChain) | Blockchain AI Sentinel |
|---|---|---|
| **Mô hình triển khai** | SaaS / đám mây đa khách hàng (multi-tenant), abonnement hàng tháng | Monolith cục bản, chỉ chạy trên localhost — không cloud, không abonnement |
| **Quy mô dữ liệu on-chain** | Thu thập toàn bộ mainnet hàng triệu tx/giây trên 50+ chuỗi | Ledger **giả lập** (seed synthetic); chuỗi Anvil local + ETH/BSC mẫu |
| **Quyền riêng tư** | Dữ liệu giao dịch của khách hàng lưu trên hạ tầng nhà cung cấp | **Không bao giờ rời host** — phù hợp SOC kín (air-gapped) & PoC không rủi ro truyền dữ liệu |
| **AI / XAI** | Thường rule-based + score cố định; XAI ít kể | **3 tác nhân chuyên biệt + RF cascade + Gemini LLM (giải thích bằng tiếng Việt)** |
| **Chức năng** | Tách thành nhiều sản phẩm (KYT, Reactor, Compliance, Law-Enforce) mua riêng | **4 vai trò SOC trong một bảng điều khiển thống nhất** |
| Độ phức tạp triển khai | Triển khai cluster Kafka/RabbitMQ/PostgreSQL, cấu hình SSO | `docker compose up --build` — sẵn sàng trong ~90s |
| Đối tượng dùng chính | Doanh nghiệp, ngân hàng, nhà điều chính pháp lý | Nhà phân tích, SOC nội bộ, giảng dạy, chấm điểm/PoC |

> **Vì sao lại tồn tại dạng này?** Các nền tảng lớn tối ưu cho *thu thập & thuê bao dữ liệu thực* — chúng tốn kém, yêu cầu chia sẻ dữ liệu khách hàng, và mỗi module thường là một sản phẩm riêng trả tiền. Sentinel được thiết kế ngược lại: **một SOC trực quan, offline, giải thích được (XAI bằng tiếng Việt), không rò rỉ dữ liệu**, dùng để *đào tạo, kiểm thử, chứng minh khái niệm và vận hành nội bộ kín*. Nó mang "linh hồn" của các nền tảng lớn (RBAC 4 vai trò, SLO, audit, policy, model registry) nhưng góóp chung vào một máy chủ.

### Nguyên tắc thiết kế cốt lõi

1. **Privacy-by-design & air-gapped** — mọi thứ chạy local, không gọi về cloud
2. **Hybrid AI** — Heuristics (40%) + ML Random Forest cascade (60%); `blacklist match` → điểm rủi ro tức thời **99 (Critical)**.
3. **XAI bằng tiếng Việt** — Gemini sinh báo cáo mối đe dọa & đề xuất hành động `[ACTION: BLOCK_WALLET]` / `[ACTION: WATCHLIST]`.
4. **Unified Z-Cockpit 4 vai trò** — một giao diện, bốn góc nhìn chuyên biệt (SYS / AI / SEC / CMP).
5. **MLOps + Governance nguyên sơ** — feature store, model registry, audit-completeness, SLO, control-effectiveness.

---

## 🖥️ Hệ thống gồm 3 bảng điều khiển (direct-URL, chạy trên cùng host)

> Không đăng nhập, không thanh navbar, không chuyển đổi giữa ứng dụng — cả hệ thống chạy trên một máy chủ (container Docker monolith), chia sẻ `http://localhost:3000` cho Frontend và `http://localhost:8000` cho Backend API.

| URL | Vai trò | Truy cập |
| --- | --- | --- |
| `http://localhost:3000/trade` (hoặc `/mock-app/test-env`) | **Exchange Trading Terminal** — sàn giao dịch dark-tech: biểu đồ giá thời gian thực, sổ lệnh (order book), 20 ví trader được cấp vốn sẵn, đặt lệnh chuyển tiền & quyết định AI Sentinel chặn gian lận ngay tại frontend. | Công cộng / không xác thực |
| `http://localhost:3000/reporting/dashboard` (hoặc `http://localhost:3000/`) | **Live Operations Dashboard** — báo cáo & giám sật vận hành: chỉ số thời gian thực, luồng giao dịch, danh sách cảnh báo, ví bị chặn. | Công cộng / không xác thực |
| `scripts/stress_console.py` (CLI) | **Operator Stress Console (Terminal)** — công cụ console chuyên dụng: bơm lưu lượng giao dịch hỗn hợp, bảng thống kê thời gian thực & nhật ký sự kiện trực tiếp qua giao diện dòng lệnh. | Terminal / CLI Console |
| `http://localhost:8000/docs` | **Backend API Docs** — FastAPI Swagger UI, tương tác & kiểm thử trực tiếp. | Công cộng |

> **Ghi chú domain:** Các console và dịch vụ trong dự án **không dùng domain riêng**. Toàn bộ hệ thống chạy trên một máy chủ (container Docker monolith), chia sẻ `http://localhost:3000` cho Frontend và `http://localhost:8000` cho Backend API.

Sổ giao dịch được **giả lập** (SQLite mặc định; PostgreSQL tuỳ chọn). Các lệnh chuyển tiền (`POST /send`) chỉ ghi một hàng và chạy động cơ AI phát hiện **cục bản** — không bao giờ phát sóng thực sự lên blockchain.

---

## 📊 `/reporting/dashboard` — Bảng điều khiển vận hành (giải thích từng role, từng chức năng)

`/reporting/dashboard` là **trung tâm điều lệnh thời gian thực** của Sentinel. Trên thanh đầu trang có một bộ **công tắc vai trò (role-switcher)** với 4 nút: `SYS` · `AI` · `SEC` · `CMP`. Mỗi vai trò lật sang một “khung nhìn” (sidebar 6 mục: 2 Overview + 4 Functions/Data) và tải một bộ dữ liệu + API riêng. Dữ liệu chung (dashboard thống kê, dòng tiền, cảnh báo gần đây, chuyển khoản bị chặn) được tải cho **tất cả** vai trò; phần còn lại **chỉ tải cho role được chọn** ngay bên dưới.

> **Tại sao lại tách 4 role?** Nguyên tắc *separation of duties*: người dùng chỉ thấy những gì họ cần để làm việc — System Admin cần thấy SLO/node health, Security Analyst cần thấy hàng đợi cảnh báo, Compliance cần thấy audit/policy. Điều này giảm thiểu bề mặt nhìn thấy và tuân thỏa mãn RBAC.
>
> **Tại sao mỗi chức năng lại xuất hiện ở role này?** Vì nó mang dữ liệu mà role đó **sở hữu / chịu trách nhiệm**; các panel khác không load để tránh rò rỉ thông tin (data minimization).
>
> **Có quan trọng không?** Mỗi mục được đánh dấu **🔴 Rất quan trọng** / **🟠 Quan trọng** / **🟢 Hữu ích**.

### Dữ liệu chung (tải cho mọi role)

| API | Nguồn | Chức năng |
| --- | --- | --- |
| `GET /api/statistics/dashboard` | backend FastAP `main.py` | Thống kê tổng quan: ví, cảnh báo, cảnh báo ngày, blocked — cùng 4 nhóm rủi ro (money laundering / manipulation / scam). |
| `GET /api/statistics/flow` | backend | Dòng tiền lưu lượng (inflow/outflow ETH) hiển thị trên biểu đồ vùng. |
| `GET /api/alerts/recent` | backend | Danh sách cảnh báo gần đây (limit 500), filer theo severity + chain. |
| `GET /api/blocked-transfers` | backend | Các lệnh chuyển bị AI chặn (cùng bảng điều khiển Exchange Terminal). |

---

### 1) System Admin (SYS) — Vận hành & Cơ sở hạ tầng

**Mục tiêu:** giám sát sức khỏe hạ tầng, độ trễ dịch vụ, nhật ký và toàn vẹn dữ liệu để đảm bảo pipeline luôn sẵn sàng.

| # | Chức năng (sidebar) | Panel | API | Tại sao lại ở role này? | Quan trọng? |
|---|---|---|---|---|---|
| 0 | **Health** (Overview) | SLO & Latency / Network Liquidity Flow | `/ops/system/slo-metrics`, `/ops/system/pipeline-metrics/summary` | System Admin là người sở hữu SLI/SLO — quyết định node nào cần can thiệp. | 🔴 Rất quan trọng |
| 0 | (KPIs) | Availability / Healthy nodes / Pipeline TPS / Alerts today | `/ops/system/slo-metrics`, `/ops/system/pipeline-metrics/summary` | Các SLA cấp dịch vụ thuộc trách nhiệm SRE/Infra. | 🔴 Rất quan trọng |
| 1 | **Organizations** | OrganizationPanel (multi-tenant partner) | `/ops/system/organizations` | Admin quản lý khách hàng (ngân hàng/ sàn) — danh tính đối tác. | 🟠 Quan trọng |
| 2 | **API Access** | ApiAccessPanel (API keys, health partner) | `/ops/system/api-keys` | Cung cấp/revoke khóa API cho đối tác tích hợp — là cửa ngõ bảo mật. | 🟠 Quan trọng |
| 3 | **Pipeline Ops** | PipelineTable (throughput, decode latency) | `/ops/system/pipeline-metrics` | Theo dõi pipeline thích ứng — đâu lệch đâu tắc. | 🔴 Rất quan trọng |
| 4 | **Diagnostics Logs** | DiagnosticsLogsPanel (API monitoring, lỗi) | `/admin/diagnostics/logs` | Nguồn log chẩn đoán duy nhất để triage sự cố. | 🔴 Rất quan trọng |
| 5 | **SLO Data** | SloPanel + DataIntegrityPanel | `/ops/system/slo-metrics`, `/ops/system/data-integrity` | Kiểm toán toàn vẹn dữ liệu & budget lỗi — nền tảng tin cậy. | 🟠 Quan trọng |

---

### 2) AI Data Engineer (AI) — Mô hình & Dữ liệu tính năng

**Mục tiêu:** quản lý vòng đời mô hình ML, cửa hàng đặc trưng và quy trình huấn luyện lại (MLOps).

| # | Chức năng | Panel | API | Tại sao role này? | Quan trọng? |
|---|---|---|---|---|---|
| 0 | **Model State** | ModelRegistryTable | `/ops/ai/model-registry`, `/ops/ai/model-registry/active` | AI Engineer sở hữu registry — biết model nào đang serve. | 🔴 Rất quan trọng |
| 0 | (KPIs) | Feature flags / Model versions / Latest records / Tracked wallets | `/ops/ai/feature-store`, `/ops/ai/model-registry` | Nhìn tổng quan trạng thái MLOps. | 🟠 Quan trọng |
| 1 | **Feature State** | FeatureStoreTable (enabled, owner) | `/ops/ai/feature-store` | Quy định features nào bật/kết hợp — thẳng thừng risk. | 🔴 Rất quan trọng |
| 2 | **Feature Ops** | FeatureOperationsPanel | `/ops/ai/feature-store` | Invento features & tỉ lệ bật — tối ưu pipeline. | 🟠 Quan trọng |
| 3 | **Model Ops** | ModelOperationsPanel (promotion, posture) | `/ops/ai/model-registry`, `/ops/ai/model-registry/active` | Follow quá trình promote model lên active. | 🔴 Rất quan trọng |
| 4 | **Feature Data** | FeatureDataPanel (expression, owner) | `/ops/ai/feature-store` | Chất lượng biểu thức feature, đủ owner không? | 🟠 Quan trọng |
| 5 | **Registry Data** | RegistryDataPanel (version lineage, artifacts) | `/ops/ai/model-registry` | Dây chuyền lineage & governance artifact. | 🟠 Quan trọng |

> **Kiến trúc AI:** `MultiAgentDetectionEngine` (3 tác nhân: money-laundering, wash-trading, scam/honeypot) + `MLRiskPredictor` (Random Forest 500 trees, cascade RF→XGBoost, **accuracy 0.94 / precision 0.77 / F1 0.75**, 5-fold CV trên 12.248 giao dịch). XAI qua `HFSecurityAnalyst` (Gemini) sinh báo cáo tiếng Việt.

---

### 3) Security Analyst (SEC) — Phân tích & Điều tra

**Mục tiêu:** theo dõi hàng đợi cảnh báo, điều tra sự cố, xử lý thông báo và quyết định khóa ví.

| # | Chức năng | Panel | API | Tại sao role này? | Quan trọng? |
|---|---|---|---|---|---|
| 0 | **Alert Queue** | AlertQueuePanel (severity, luồng cảnh báo) | `/alerts/recent`, `/ops/security/alerts-summary` | SEC là người nhận & phân loại cảnh báo. | 🔴 Rất quan trọng |
| 0 | (KPIs) | Critical alerts / Pending cases / Notifications / Blocked today | `/ops/security/alerts-summary`, `/ops/security/case-summary`, `/ops/security/notifications`, `/blocked-transfers` | Nhìn nhanh tình trạng SOC hôm nay. | 🔴 Rất quan trọng |
| 1 | **Case Queue** | CaseQueuePanel (high-risk cases, unassigned) | `/cases`, `/ops/security/case-summary` | SEC điều phởi các case chưa có người nhận. | 🔴 Rất quan trọng |
| 2 | **Case Actions** | CaseActionPanel (workflow state) | `/ops/security/case-summary` | Thao tác nhanh lên case: assign / verify / block. | 🔴 Rất quan trọng |
| 3 | **Notifications** | NotificationTable (kênh gửi) | `/ops/security/notifications` | Theo dõi việc cảnh báo đã thông báo đúng người chưa. | 🟠 Quan trọng |
| 4 | **Alert Data** | AlertChartPanel (volume, severity chart) | `/alerts/recent` | Phân tích xu hưởng cảnh báo theo thời gian. | 🟠 Quan trọng |
| 5 | **Case Data** | CaseDataPanel (phân phối case, audit trace) | `/cases`, `/ops/security/case-summary` | Nguồn audit để truy xuất điều tra. | 🟠 Quan trọng |

> **Luồng làm việc:** cảnh báo → tạo case → analyst điều phởi → quyết định BLOCK/WATCHLIST → lưu audit trail. Endpoint case management: `/api/cases` (prefix `/cases`), mount song hành `/api/cases`.

---

### 4) Compliance Risk Manager (CMP) — Chính sách & Tuân thủ

**Mục tiêu:** soạn/thẩm định chuẩn chính sách, kiểm toán, báo cáo chỉ số tuân thủ và chứng minh toàn vẹn hồ sơ.

| # | Chức năng | Panel | API | Tại sao role này? | Quan trọng? |
|---|---|---|---|---|---|
| 0 | **Policy State** | PolicyRulesPanel (rules, enforcement posture) | `/ops/compliance/policy-rules` | CMP sở hữu & can thiệp quy tắc tuân thủ. | 🔴 Rất quan trọng |
| 0 | (KPIs) | Blocked value / Audit completeness / Policy rules / Blocked transfers | `/ops/compliance/reporting/summary`, `/ops/compliance/reporting/audit-completeness`, `/ops/compliance/policy-rules` | Các chỉ số tuân thì tháng/tháng — trách nhiệm của CMP. | 🔴 Rất quan trọng |
| 1 | **Audit State** | AuditPanel (coverage, missing audit actions) | `/ops/compliance/reporting/audit-completeness`, `/ops/compliance/reporting/audit-gaps` | CMP chứng minh đủ bằng chứng cho bên kiểm toán. | 🔴 Rất quan trọng |
| 2 | **Batch Upload** | BatchUploadPanel (CSV/Excel khối lượng lớn) | (upload nội bộ) | Nạp khối lượng giao dịch lịch sử để phân tích. | 🟠 Quan trọng |
| 3 | **Reporting** | ReportingSummaryPanel (30-day KPI export) | `/ops/compliance/reporting/summary`, `/ops/compliance/reporting/control-effectiveness`, `/ops/compliance/reporting/audit-completeness` | Bề mặt xuất báo cáo tuân thì 30 ngày. | 🔴 Rất quan trọng |
| 4 | **Policy Data** | PolicyDataPanel (rule-level metrics, readiness) | `/ops/compliance/policy-rules`, `/ops/compliance/reporting/summary` | Chi tiết rule-level để tinh chỉnh guardrail. | 🟠 Quan trọng |
| 5 | **Audit Data** | AuditDataPanel (missing evidence, ownership gaps) | `/ops/compliance/reporting/audit-completeness`, `/ops/compliance/reporting/audit-gaps` | Nguồn “lỗ hổng hồ sơ” để ký chứng/làm việc. | 🟠 Quan trọng |

> **Tại sao audit-completeness & control-effectiveness lại ở đây?** Chúng đo mức độ hệ thống tự ghi nhận & bảo toàn đủ hành động tuân thì — yếu tố thanh tra/đối chiếu trực tiếp của CMP, không phải SOC (SEC) hay infra (SYS).

---

### Khái quát toàn bộ endpoint API của dashboard (được gọi qua proxy `/api/*` → backend `:8000`)

Toàn bộ request từ FE đi qua `frontend/src/app/api/[...path]/route.ts` → proxy `/api/*` tới backend FastAPI (ưu tiên `BACKEND_URL` → fallback `localhost:8000`). Backend gắn router theo *prefix*:

```
GET  /api/ops/system/node-endpoints?only_active=true        ─ System Admin (node health)
GET  /api/ops/system/pipeline-metrics?limit=12               ─ System Admin (pipeline)
GET  /api/ops/system/pipeline-metrics/summary              ─ System Admin (TPS/độ trễ trung bình)
GET  /api/ops/system/slo-metrics?days=14                   ─ System Admin (SLO p95, error budget)
GET  /api/ops/system/data-integrity                        ─ System Admin (toàn vẹn dữ liệu)
GET  /api/ops/system/organizations                         ─ System Admin (multi-tenant)
GET  /api/ops/system/api-keys                              ─ System Admin (partner keys)
GET  /api/admin/diagnostics/logs?limit=50                  ─ System Admin (log chẩn đoán)
GET  /api/ops/ai/feature-store                             ─ AI Data Engineer (feature state/ops/data)
GET  /api/ops/ai/model-registry                             ─ AI Data Engineer (model state/registry)
GET  /api/ops/ai/model-registry/active                      ─ AI Data Engineer (model active)
GET  /api/ops/security/alerts-summary                      ─ Security Analyst
GET  /api/ops/security/case-summary                        ─ Security Analyst
GET  /api/ops/security/notifications?limit=10              ─ Security Analyst
GET  /api/cases?limit=500&min_risk=0                       ─ Security Analyst (case queue/data)
GET  /api/ops/compliance/policy-rules                      ─ Compliance Risk Manager
GET  /api/ops/compliance/reporting/summary?days=30         ─ Compliance Risk Manager (reporting/export)
GET  /api/ops/compliance/reporting/control-effectiveness?days=30 ─ Compliance Risk Manager
GET  /api/ops/compliance/reporting/audit-completeness?days=30  ─ Compliance Risk Manager
GET  /api/ops/compliance/reporting/audit-gaps?days=30           ─ Compliance Risk Manager
GET  /api/statistics/dashboard?chain=                      ─ (shared) Overview KPIs
GET  /api/statistics/flow                                  ─ (shared) Liquidity flow
GET  /api/alerts/recent                                    ─ (shared) Alert queue
GET  /api/blocked-transfers                                ─ (shared) Blocked transfers
```

> **Tại sao poll 2 giây (JSON polling) thay vì SSE/WebSocket?** Để giữ monolith nhẹ, không cần server WebSocket state — đủ cho demo real-time; event-service Socket.io `:3007` khởi động nhưng *tuỳ chọn*. Đây là một **trade-off** (bớt năng lực thời gian thực thực sự).

---

## 🧱 Stack

- **Backend**: FastAPI (Python) trên `:8000` — `backend/app/main.py`.
  - `GET /accounts` (gieo 20 ví + 1000 ETH mỗi ví trên DB lạnh, idempotent),
  - `POST /send`, `GET /alerts/recent`, `GET /blocked-transfers`,
  - `GET /wallet/{addr}/balance`, `GET /wallet/{addr}/transactions`,
  - `POST /admin/stress`, `GET /admin/stress/status`, `GET /admin/stress/events`.
- **AI engine**: `ai/` — `MultiAgentDetectionEngine` (singleton thread-safe) + `MLRiskPredictor` (fallback rule-based khi `.pkl` mất) + `HFSecurityAnalyst`.
  `PYTHONPATH=/app/backend:/app` để `ai.*` và `app.services.*` đều resolve.
- **Frontend**: Next.js 14 standalone (`.next/standalone/server.js`) trên `:3000`, proxy `/api/*` tới backend `127.0.0.1:8000`.
- **Real-time**: JSON polling ~2s (`setInterval 2000ms` trong `live-dashboard.tsx`); server Socket.io trên `:3007` khởi động nhưng *tùy chọn*.
- **Chuỗi local**: Anvil EVM node trên `:8545` (10000 tài khoản, số dư 10000 ETH), dùng cho `/mock-app/test-env`.

---

## 🚀 Chạy cục bản (Docker)

```bash
docker compose up --build
# mở http://localhost:3000/trade (hoặc http://localhost:3000/mock-app/test-env)
# mở http://localhost:3000/reporting/dashboard
```

- Khởi động đầu tiên gieo SQLite DB vào `/data` (idempotent) → 20 tài khoản sẵn.
- Ghi đè mọi thứ qua `.env.local` (copy từ `.env.local.example`):
  `CLOUDFLARE_API_TOKEN`, `CF_ACCOUNT_ID` (XAI Llama 3.1 qua Cloudflare Workers AI — bật LLM khi có), `CLOUDFLARE_MODEL` (tuỳ chọn — mặc định `@cf/meta/llama-3.1-8b-instruct`),
  `ENABLE_DEMO_THREATS=1`, `RESET_DB=1`.

```bash
cp .env.local.example .env.local
docker compose up --build
```

### PostgreSQL (tùy chọn)

Bỏ comment service `postgres` trong `docker-compose.yml` và đặt
`DATABASE_URL=postgresql://blockchain:blockchain_main@postgres:5432/blockchain_main`.

---

## ☁️ Triển khai trên Hugging Face Spaces (Docker — không dùng CI/CD)

Dự án chạy trực tiếp trên **Hugging Face Spaces** dưới dạng Docker Space, bằng lệnh
thủ công (không qua GitHub Actions) nhờ file `Dockerfile` ở thư mục gốc.

```bash
# 1) Cài CLI & xác thực ( một lần )
pip install -U huggingface_hub          # cung cấp lệnh `hf`
export HF_TOKEN=<write-token>           # https://huggingface.co/settings/tokens

# 2) Tạo Space (nếu chưa có) rồi up file & để HF build Docker
./scripts/deploy-hf.sh

# 3) Theo dõi build / log thời gian thực
hf logs tancse2005/Detect-transferring-threat-by-AI-with-Blockchain --follow
```

> `scripts/deploy-hf.sh` tự động `hf repos create --type space --space-sdk docker --exist-ok`
> (đây đúng là bước **thiếu** khiến lần đẩy báo lỗi *“Space … not found”*), sau đó
> `hf upload . --repo-type space` (tôn trọng `.gitignore` + `.huggingfaceignore`).

- `README.md` đã có khối YAML metadata (`sdk: docker`, `app_port: 7860`) để HF nhận diện là Docker Space.
- `Dockerfile` được build trên HF; `entrypoint.sh` chạy `Next.js` lắng nghe trên `$PORT` (HF ép mặc định `7860`), backend + các worker chạy trong cùng container.
- DB mặc định SQLite tại `/data` (HF Spaces cung cấp ổ đĩa bền vững); `config.py` tự động chuyển khi thấy biến `SPACE_ID`.
- Vì Spaces không chạy nút Anvil RPC, worker giao dịch on-chain (`chain_ingestion_worker` / `onchain_traffic_injector`) **tự động bỏ qua** — ứng dụng dùng **10.000 ví seed** + engine phát hiện rule-based.
- Cấu hình secret một lần lần đầu (Space Settings → Secrets): `CLOUDFLARE_API_TOKEN` + `CF_ACCOUNT_ID` (bắt buộc → mở XAI Llama 3.1 của Cloudflare), `JWT_SECRET_KEY` (bắt buộc — auth), `CLOUDFLARE_MODEL` (tùy chọn — mặc định `@cf/meta/llama-3.1-8b-instruct`). Để trống 2 secret CF → XAI dùng bản dựa trên rule local.

---

## ⚡ Công cụ kiểm thử áp lực & mô phỏng tấn công (Operator Console CLI)

> **Giao diện 3 tab toàn cảnh** — Mở `http://localhost:3000/reporting/dashboard` sẽ tự động mở thêm 2 tab đi kèm theo đường dẫn mới `/trade` (Trade Terminal) và `/stress` (Stress Test Control), tạo thành bộ 3 màn hình giám sát đồng thời. (Auto-open là best-effort do popup-blocker trình duyệt; nếu bị chặn, nhấn nút **“Mở 3 tab (Trade + Stress)”** ở góc trên-của dashboard.)

Để kiểm thử áp lực tải và đo đạc độ chính xác phát hiện gian lận của mô hình AI trong terminal:

```bash
# Khởi chạy giao diện Menu tương tác & TUI Live Monitor
./stress-console.sh

# Hoặc mở trực tiếp màn hình giám sát trực tiếp toàn màn hình
./stress-console.sh monitor

# Bơm tải nhanh qua dòng lệnh (10 tx/s, kịch bản hỗn hợp)
./stress-console.sh start --rate 10.0 --mix mixed
./stress-console.sh stop
```
> Chi tiết toàn bộ tính năng và 8 kịch bản tấn công: Xem tài liệu tại [`scripts/README.md`](scripts/README.md).

---

## 💹 Ưu điểm & nhược điểm (cùng lý do tại sao)

### ✅ Ưu điểm (lợi thế cạnh tranh)

| Ưu điểm | Tại sao quan trọng / tại sao lại có |
|---|---|
| **Zero-setup, offline-first** — `docker compose up` chạy 100% localhost | Không cần cloud/SaaS/subscription → phù hợp SOC kín, giảng dạy, PoC; không vendor lock-in. |
| **Privacy-by-design** — dữ liệu chưa bao giờ rời host | Không rò rỉ giao dịch khách hàng → đáp ứng nguyên tắc "data minimization" & yêu cầu tuân thì ngặn. |
| **Hybrid AI 3 tác nhân + ML cascade** (RF 500 cây, acc 0.94 / F1 0.75) | Nhiều lớp phòng thủ; `blacklist match` override = 99 (Critical) tức thời, không phụ thuộc ML. |
| **XAI bằng tiếng Việt (Gemini)** | Nhà phân tích người Việt được giải thích rủi ro bằng ngôn ngữ tự nhiên → tăng độ tin & khả năng hành động. |
| **4 role SOC trong một bảng điều khiển** | Hầu hết nền tảp lớn tách KYT/Compliance/Law-Enforce thành nhiều sản phẩm mua riêng — Sentinel gộp, giảm TCO & thời gian đào tạo. |
| **MLOps nội tại**: feature-store, model-registry, retrain-from-feedback | Tuỳ chỉnh vòng đời model & feature mà không cần MLOps bên ngoài. |
| **Governance-ready**: policy rules, case mgmt, audit-completeness, control-effectiveness, SLO | Bề mặt đủ để làm việc với bên kiểm toán/tuân thủ; không chỉ là "phát hiện". |
| **Real-time pipeline telemetry** (liquidity flow, TPS, p95 latency, node health) | Nhìn được cả "hạ tầng" và "gia giao dịch" cùng lúc. |
| **Multi-chain local** (ETH/BSC/Anvil) | Môi trường kiểm thử an toàn với 10.000 ví đã được funder. |

### ⚠️ Nhược điểm (hạn chế & rủi ro) — và lý do

| Nhược điểm | Tại sao lại xuất hiện / tại sao quan trọng |
|---|---|
| **Ledger giả lập chứ không phải mainnet thật** | Hệ thiết kế để *PoC & đào tạo an toàn*; throughput & SLO đang tính trên dữ liệu seed nên **không đại diện độ chính xác thực**. Để dùng thực, cần bật lại `blockchain_client.py` (Alchemy/Etherscan) — đã bị gỡ (`REMOVED, using DB-only`). |
| **Phạm vi chuỗi hẹp** (ETH/BSC/Anvil) | So với nền tảp lớn (50+ chuỗi), không phù hợp điều tra rửa tiền đa chuỗi quy mô công ty. |
| **Độ chính xác ML vừa phải** — RF đơn precision ~0.40 (cực đoan FP), cascade ~0.77 | Dữ liệu nhỏ/imbalanced (12.248 tx, 5-fold CV); chưa có pipeline huấn luyện liên tục từ nhãn thực, chỉ có bảng `feedback_labels` để retrain. |
| **Gemini là tùy chọn** → không có key thì XAI suy giảm, fallback rule-based (có hardcoded responses — lỗ hổng đã ghi nhận) | Trùng khái niệm "offline"; nhưng nếu phụ thuộc key bên ngoài thì lượng mất bí quyết khi offline. |
| **Monolith single-container (dev)** — chạy trên 1 container | Dễ deploy nhưng **không scale ngang**; không có cluster Kafka/RabbitMQ/PostgreSQL; bottleneck đơn. |
| **RBAC demo không có login thực** — role-switcher client-side, `/ops/*` dựa token JWT; dev-mode bypass auth ở compliance service | Ưu tiên dễ dùng cho demo → **chưa identity-hardened**: không 2FA, reset mật khẩu ghi Redis không gửi email, WebSocket/Socket.io không auth (lỗ hổng bảo mật đã ghi nhận trong assessment). |
| **Circuit breaker fallback trả risk=0** khi AI down | Nên "block hoặc dùng cache" — trả về 0 là **rủi ro bảo mật** (gian lận lọt qua khi AI sập). |
| **Audit/SLO tính trên dữ liệu synthetic** → báo cáo tuân thị mang tính minh bạch chứ không phải bằng chứng thuần tuý | Dùng cho demo/PoC; cần dữ liệu thực mới pass thanh tra bên ngoài. |
| **Analytics page có bug** (risk category query lặp `total_wallets`) | Gây số liệu sai ở dashboard — cần patch. |
| **Frontend là dark-tech exchange terminal** | Phong cách & scope giới hạn localhost; chưa chuẩn enterprise UX, chưa responsive cross-org. |

### Tóm tắt định vị

| | Nền tảp doanh nghiệp lớn | Blockchain AI Sentinel |
|---|---|---|
| **Triển khai** | Cloud/SaaS, nhiều thành phần, SSO, 2FA | Cục bản, monolith, role-switcher (demo) |
| **Dữ liệu** | Toàn bộ mainnet đa chuỗi | Ledger giả lập (Anvil/ETH/BSC) |
| **AI/XAI** | Rule-based, score cố định | Multi-agent + ML cascade + Gemini VN |
| **Giá** | Subscription cao / nhiều module | Miễn phí, một lệnh Docker |
| **Dùng cho** | Doanh nghiệp/scan toàn cầu | SOC nội bộ, giảng dạy, PoC, air-gapped eval |

---

## 📁 Bố cục dự án

```
ai/                  AI engine (detection, features, models, training)
api/                 legacy microservices (auth, wallet, transfer, event, …)
backend/             FastAPI backend + entrypoint seed scripts
database/            SQL init + seed SQL (Postgres)
frontend/            Next.js 3-console terminal UI
scripts/             demo traffic / threat injectors (+ deploy-hf.sh for HF)
docs/                design plan + reference docs
docker-compose.yml   local Docker Compose (monolith: FE+BE+WS+scanner+demo)
Dockerfile           multi-stage: build FE → runtime BE+FE+WS+scanner+demo
entrypoint.sh        orchestrates seed + services inside the container
.hf/hf_config.json   local reference: Space config + secret↔env mapping
.huggingfaceignore   exclusions for `hf upload` (secrets/caches/docs/figures)
.env.local.example   local runtime config template (gitignored copy → .env.local)
```

> Các file deploy HF (`.hf/hf_config.json`, `.huggingfaceignore`, `scripts/deploy-hf.sh`)
> chỉ điều khiển cách lên Space; chúng không ảnh hưởng tới `docker compose up` cục bộ.

---

## ℹ️ Ghi chú

- `local-only/` chứa các file compose microservice từ kiến trúc cũ (tham chiếu tới `./services/` không còn tồn tại). **Không dùng** — bỏ qua; cài đặt chuẩn là `docker-compose.yml` gốc.
- Không phát sóng on-chain thực. `config.py` đã **gỡ Alchemy/Etherscan, dùng DB-only transaction data**.
- RBAC hiện là các “góc nhìn role” client-side trong demo; backend cọc endpoint `/ops/<domain>/*` được thiết kế để gắn claim JWT role (`system_admin`, `ai_data_engineer`, `security_analyst`, `compliance_risk_manager`). Xem `frontend/src/components/dashboard-utils.tsx::ROLE_DEFINITIONS` và `figures/fig9_rbac_roles.png`.
- `backend/README.md` mô tả kiến trúc microservice 14 container (mục tiêu tương lai); bản chạy thực tế hiện tại là monolith trong container `app` (xem `docker-compose.yml` + `entrypoint.sh`).
