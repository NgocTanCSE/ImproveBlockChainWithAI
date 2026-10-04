⚠️ **DEPRECATED — Local Docker only.** The project no longer deploys to
Hugging Face Spaces. These notes are historical reference only.
Run locally: `cp .env.local.example .env.local && docker compose up --build`
→ http://localhost:3000. See `docs/plan-b-3panels.md`. HF Space port `7860`
is no longer used.

# Báo Cáo Phân Tích Dự Án — Blockchain AI Sentinel (Phiên Bản HF Deployment)

> **Bối cảnh**: Dự án đang được triển khai trên **Hugging Face Spaces**, không phải local Docker Compose. Các file Docker config cho local (`docker-compose.yml`, `services/docker-compose.yml`) là **thừa thãi**. Tập trung phân tích **mock data** và **dữ liệu không hoạt động** trên HF.

---

## 1. Cấu Trúc Deployment Thực Tế Trên HF

### File quyết định (HF sử dụng gì?)

| File | Vai trò | Được dùng trên HF? |
|---|---|---|
| `Dockerfile` (root) | Multi-stage build: frontend (Node 18) + backend (Python 3.11 + Node.js) | ✅ **Đây là file duy nhất HF dùng** |
| `entrypoint.sh` | Script khởi động: seed DB → start FastAPI (port 8000) → start frontend (port 7860) → start scanner → start demo traffic | ✅ **Logic khởi động chính** |
| `supervisord.conf` | Cấu hình chạy đa process (ai-service, scanner, event-service, demo-traffic, demo-threats) | ❌ Chỉ trong `DEPLOY_HF_FINAL.md` (lối phát triển thay thế), **không dùng trong Dockerfile hiện tại** |
| `docker-compose.yml` (root) | 14-container: frontend, api-gateway, 7 microservices, postgres, redis, rabbitmq, monitoring | ❌ **Thừa** — dùng cho local Docker Compose |
| `services/docker-compose.yml` | 9-container: 7 microservices + postgres + rabbitmq | ❌ **Thừa** — dùng cho local Docker Compose (self-contained) |
| `DEPLOY_HF_FINAL.md` | Hướng dẫn deploy HF (2 cách: supervisord hoặc docker-compose-in-docker) | ❌ Tài liệu, không phải config thực thi |

### Flow khởi động thực tế (theo `entrypoint.sh` + `Dockerfile`)

```
Root Dockerfile (node:18-alpine + python:3.11-slim)
    → entrypoint.sh
        → STEP 2: Seed DB (sqlite:///blockchain_local.db cho local, PostgreSQL cho HF)
        → STEP 4: uvicorn app.main:app (port 8000) — FastAPI backend
        → STEP 5: Chờ backend ready
        → STEP 6: Next.js standalone frontend (port 7860)
        → STEP 7: scanner.py (background)
        → STEP 8: sim_generate_traffic.py (background)
```

**Điều quan trọng**: Trên HF, **9 service Node.js và api-gateway KHÔNG chạy**. Frontend giao tiếp trực tiếp với FastAPI backend qua `BACKEND_URL=http://127.0.0.1:8000`.

---

## 2. File Docker "Thừa" Cho HF — Cần Dọn

Do HF deploy bằng `Dockerfile` + `entrypoint.sh` (không dùng docker-compose), những file sau **hoàn toàn thừa** cho môi trường HF:

### Nhóm 1: Docker Compose (chỉ dùng local)
- **`docker-compose.yml`** (root, 501 dòng) — định nghĩa 14 container
- **`services/docker-compose.yml`** (314 dòng) — định nghĩa 9 container riêng cho services
- **`monitoring/`** (nếu có) — cấu hình Prometheus, Grafana, Elasticsearch, Kibana, Filebeat

### Nhóm 2: Dockerfile riêng của từng service
Mỗi service có Dockerfile riêng, nhưng trên HF, **tất cả service Node.js đều không chạy**:
- `services/*/Dockerfile` (8 file) — auth, wallet, alert, transfer, analytics, compliance, event, api-gateway

### Nhóm 3: supervisord.conf
- `supervisord.conf` (74 dòng) — được đề cập trong `DEPLOY_HF_FINAL.md` như một cách thay thế, nhưng `Dockerfile` hiện tại dùng `entrypoint.sh` thay thế. **Nên xóa hoặc đồng nhất**.

### Nhóm 4: services/shared/
- `services/shared/package.json`, `trace.js`, `metrics.js`, `config/`, `templates/` — chỉ dùng bởi Node.js microservices, không cần trên HF vì chúng không chạy.

**Lưu ý**: Tôi **không xóa** các file này — chỉ đưa ra phân tích. Nếu bạn muốn dọn, nên di chuyển chúng sang thư mục `/local-only/` hoặc xóa sau khi xác nhận.

---

## 3. Phân Tích FastAPI Backend Trên HF — Endpoint Nào Hoạt Động, Nào Không

### FastAPI backend (`backend/app/main.py` + `auth.py` + `ai_router.py`) có các endpoint sau:

| Endpoint | FastAPI có? | Ghi chú |
|---|---|---|
| `POST /auth/register` | ✅ (auth.py:709) | Có sẵn |
| `POST /auth/login` | ✅ (auth.py:875) | Có sẵn |
| `GET /statistics/dashboard` | ✅ (main.py:2577) | Hoạt động |
| `GET /alerts/recent` | ✅ (main.py:1367) | Hoạt động |
| `GET /alerts/latest` | ✅ (main.py:1465) | Hoạt động |
| `GET /wallets` | ✅ (main.py:2055) | Hoạt động |
| `GET /wallet/{addr}/balance` | ✅ (main.py:1508) | Hoạt động |
| `GET /wallet/{addr}/stats` | ✅ (main.py:2198) | Hoạt động |
| `GET /wallet/{addr}/connections` | ✅ (main.py:2314) | Hoạt động |
| `GET /wallet/{addr}/transactions` | ✅ (main.py:2257) | Hoạt động |
| `POST /transfer/protected` | ✅ (main.py:1617) | **NHƯNG** frontend gọi `/protected-transfer`, không phải `/transfer/protected` |
| `GET /analyze/{address}` | ✅ (ai_router.py:22) | Hoạt động |
| `GET /predict/{address}` | ✅ (ai_router.py:68) | Hoạt động |
| `POST /assistant/chat` | ✅ (main.py:1149) | Hoạt động |
| `GET /exchange/rate` | ✅ (ai_router.py:114) | Hoạt động |
| `POST /feedback` | ✅ (ai_router.py:149) | Hoạt động |
| `GET /user/{address}/history` | ✅ (main.py:2987 + ai_router.py:106) | **TRÙNG LẶP** — 2 endpoint cùng path |
| `GET /admin/diagnostics/status` | ✅ (main.py:657) | Hoạt động |
| `POST /protected-transfer` | ❌ | Không có trên FastAPI — chỉ có `/transfer/protected` |
| WebSocket `/socket.io` | ❌ | Event service (Node.js) không chạy trên HF |

### Vấn đề phát hiện:

1. **`/protected-transfer` path mismatch**: Frontend (qua demo scripts) gọi `POST /protected-transfer`, nhưng FastAPI chỉ có `POST /transfer/protected`. → **404 trên HF**.

2. **WebSocket hoàn toàn không hoạt động**: Frontend kết nối Socket.io tới `http://localhost:8001` (api-gateway) — không chạy trên HF. Event service (port 3007) cũng không chạy. → **Real-time alerts hoàn toàn chết**.

3. **ai_router bị include 2 lần** (main.py:637-638): `app.include_router(ai_router)` và `app.include_router(ai_router, prefix="/api")` — tạo route trùng lặp.

---

## 4. Mock Data & Dữ Liệu Không Hoạt Động

### 4.1 Demo scripts dùng địa chỉ ví giả — AI luôn trả về risk_score = 0

**`sim_generate_traffic.py`** (chạy trên HF):

```python
SUSPICIOUS_HUBS = [
    "0x4444444444444444444444444444444444444444",  # Ví giả
    "0x5555555555555555555555555555555555555555",  # Ví giả
    "0x9999999999999999999999999999999999999999",  # Ví giả
]
SMURF_ACCOUNTS = [f"0x{uuid.uuid4().hex[:40]}" for _ in range(50)]  # Ví ngẫu nhiên
```

Khi gọi `GET /analyze/{hub}`:
1. `fetch_wallet_history()` gọi Alchemy API với địa chỉ giả → **trả về rỗng** (không có giao dịch thực).
2. `ai_router.py` dòng 35-43: nếu `tx_history` rỗng, truy vấn DB → không tìm thấy wallet → trả về:
   ```json
   {"risk_score": 0.0, "risk_level": "LOW", "model": "Cached-DB", "cached": true}
   ```
3. **Kết quả**: Toàn bộ "demo traffic" tạo ra **0 kết quả phát hiện thực sự**. Hệ thống hoạt động nhưng không bao giờ phát hiện bất thường nào.

**`decision_threshold.pkl`** (3 byte) — chỉ chứa một giá trị pickle rỗng, **không phải ngưỡng thực sự**. Khi `MLRiskPredictor` tải file, ngưỡng quyết định mặc định hoặc lỗi.

### 4.2 Gemini chưa được cấu hình — fallback trả về câu trả lời không liên quan

Trong `.env.example`, `GEMINI_API_KEY=your_gemini_api_key_here` — placeholder. Trên HF, nếu biến môi trường này không được cài đặt:

- `main.py` dòng 483: `if not GEMINI_API_KEY or GEMINI_API_KEY in ("your_gemini_api_key_here", "")` → thêm cảnh báo, Gemini analyst bị disable.
- `HFSecurityAnalyst.enabled = False` → khi người dùng hỏi chatbot:
  
  **main.py dòng 1281-1296**: Rơi vào nhánh `if not normalized_answer or _is_low_quality_answer(normalized_answer)` → gọi `_build_dynamic_dashboard_answer()` hoặc `_build_operational_guidance_answer()` — trả về template đã chuẩn nhưng **câu trả lời cứng nhắc**, không phân tích sâu.

  Nếu hỏi ngoài lề (không phải dashboard analytics):
  **`hf_security_analyst.py` dòng 531-576 `_fallback_general_answer()`**: Trả về câu trả lời hardcoded hoàn toàn về tech không liên quan:

  ```
  "Database là nơi lưu và truy vấn dữ liệu có cấu trúc..."
  "Docker giúp đóng gói ứng dụng và dependency vào container..."
  "Git là công cụ quản lý phiên bản mã nguồn..."
  "Prompt tốt nên có 4 phần: mục tiêu, bối cảnh, ràng buộc..."
  ```

  → **Đây là mock data hoàn toàn** — người dùng hỏi về blockchain mà nhận được câu trả lời về Docker/Git. Rất tai hại cho trải nghiệm.

### 4.3 Seed data — dữ liệu giả đâm nhập vào production

**`entrypoint.sh`** (dòng 74-82) tự động chạy 7 seed scripts mỗi khi container khởi động:
- `seed_wallets.py` — tạo ví ảo
- `seed_demo_wallets.py` — tạo ví demo
- `seed_demo_transactions.py` — tạo giao dịch giả
- `seed_alerts.py` — tạo cảnh báo giả
- `seed_model_registry.py` — tạo model registry giả
- `seed_feature_store.py` — tạo feature store giả
- `seed_system_admin_data.py` — tạo dữ liệu admin
- `seed_security_data.py` — tạo dữ liệu bảo mật
- `seed_compliance_data.py` — tạo dữ liệu tuân thủ

**Vấn đề**: Seed scripts này **chạy mỗi lần khởi động**. Nếu database đã có dữ liệu thật, seed sẽ **ghi đè hoặc tạo trùng lặp**. Một số seed có `ON CONFLICT DO UPDATE` (seed_rich_demo.sql) nhưng các seed Python không có kiểm tra trùng lặp.

### 4.4 Demo scripts `sim_inject_threats.py` bị lỗi đường dẫn

**`sim_inject_threats.py`** (dòng 56): Gọi `POST {API_URL}/protected-transfer` với `API_URL=http://localhost:8000`.

Nhưng FastAPI backend chỉ có `POST /transfer/protected` (main.py:1617), **không có `/protected-transfer`**. → **404 ngay lập tức**.

Thậm chí, script này **không được khởi động trong `entrypoint.sh`** — chỉ có `sim_generate_traffic.py` được start (dòng 148). `sim_inject_threats.py` chỉ được đề cập trong `supervisord.conf` (dòng 62) mà **không được dùng** trong deployment thực tế.

### 4.5 Analytics service (Node.js) — dead code trên HF

`services/analytics-service/src/index.js` có endpoint `/statistics/dashboard` (dòng 63) với query risk_category. Nhưng:
- Service này **không chạy trên HF** (Không có trong `entrypoint.sh` và `supervisord.conf`)
- Frontend gọi `/statistics/dashboard` qua proxy → `http://127.0.0.1:8000/statistics/dashboard` → FastAPI backend (main.py:2577)
- FastAPI version phân loại wallets **trong bộ nhớ** dựa trên `risk_score` + `risk_category`, trong khi Node.js version query SQL trực tiếp

**Rất có thể**: nếu `risk_category` column không được populate bởi AI engine (kiểm tra: `ai_engine.py` không set `risk_category` trên Wallet model), thì cả hai version đều có vấn đề — Python version fallback dựa trên `risk_score` thresholds (hoạt động), Node.js version query `WHERE risk_category = 'X'` sẽ trả về 0 (nếu không populate) hoặc sai nếu populate không đúng.

### 4.6 Scanner chỉ quét 3 tháng đầu

**`database/init.sql`** tạo partition cho bảng `transactions` chỉ trong vòng 3 tháng. Sau 3 tháng, toàn bộ dữ liệu mới rơi vào `default` partition — **không tự động tạo partition mới**. Trên HF chạy lâu dài, query transactions sẽ chậm dần.

**Giả định tinh gọn**: Tôi không thể chắc chắn scanner.py có cơ chế tự động tạo partition mới không (chưa đọc đủ scanner.py), nhưng `partition_manager.py` tồn tại — cần kiểm tra xem nó có được gọi định kỳ không.

---

## 5. Tóm Tắt Lỗi & Đề Xuất Hành Động

### A. Lỗi cản trở chạy (cần sửa ngay)

| STT | Lỗi | Code nguồn |
|---|---|---|
| 1 | **`/protected-transfer` path không tồn tại trên FastAPI** — chỉ có `/transfer/protected` | `main.py:1617` |
| 2 | **WebSocket không hoạt động** — socket.io client kết nối tới port 8001 (api-gateway), nhưng trên HF không có service này | `live-dashboard.tsx:114` |
| 3 | **`ai_router` include 2 lần** — route bị trùng lặp | `main.py:637-638` |
| 4 | **`supervisord.conf` và `entrypoint.sh` không đồng nhất** — supervisord không dùng, entrypoint thiếu event-service | `supervisord.conf`, `entrypoint.sh` |
| 5 | **Seed scripts chạy mỗi lần khởi động** — có thể gây trùng lặp dữ liệu | `entrypoint.sh:74-82` |

### B. Mock data / dữ liệu không hoạt động (cần sửa trước production)

| STT | Lỗi | Code nguồn |
|---|---|---|
| 6 | **Demo traffic dùng ví giả** — `/analyze/{fake_address}` luôn trả về `risk_score: 0` | `sim_generate_traffic.py:18-24`, `ai_router.py:35-43` |
| 7 | **`decision_threshold.pkl` chỉ 3 byte** — không phải ngưỡng thực sự | `decision_threshold.pkl` (3 bytes) |
| 8 | **Gemini fallback trả về câu trả lời không liên quan** — về Docker/Git/database thay vì blockchain | `hf_security_analyst.py:531-576` |
| 9 | **`_build_system_component_answer` hardcode template** — format câu trả lời cứng nhắn dùng số liệu thật | `main.py:344-377` |
| 10 | **Seed data injection** — dữ liệu giả đâm nhập DB mỗi startup | `entrypoint.sh:74-82` |

### C. File thừa cho HF (có thể dọn)

| Nhóm | File | Ghi chú |
|---|---|---|
| Docker Compose | `docker-compose.yml` (root, 501 dòng) | Chỉ dùng local |
| Docker Compose | `services/docker-compose.yml` (314 dòng) | Chỉ dùng local |
| Service Dockerfiles | `services/*/Dockerfile` (8 file) | Service Node.js không chạy trên HF |
| Config | `supervisord.conf` | Thay bởi `entrypoint.sh` |
| Shared code | `services/shared/*` | Chỉ dùng Node.js microservices |

### D. Đề xuất hành động (ưu tiên)

| Thứ tự | Hành động | Phạm vi |
|---|---|---|
| 1 | **Thêm route alias `POST /protected-transfer`** trên FastAPI (gọi tới `/transfer/protected` handler) | main.py ~đường dẫn 1617 |
| 2 | **Sửa `entrypoint.sh`** — thêm `NEXT_PUBLIC_SOCKET_URL=http://localhost:8000` và cập nhật frontend để connect trực tiếp tới FastAPI (không qua api-gateway) | entrypoint.sh |
| 3 | **Loại bỏ `app.include_router(ai_router, prefix="/api")`** (dòng 638) — chỉ giữ 1 lần include | main.py:638 |
| 4 | **Thay `sim_generate_traffic.py`** — dùng địa chỉ ví thực (từ seed data hoặc Alchemy) thay vì ví số 4444..., 5555... | sim_generate_traffic.py |
| 5 | **Sửa `decision_threshold.pkl`** — tạo lại với giá trị threshold thực (số float như 0.7) | backend/app/services/ |
| 6 | **Chuyển Gemini fallback** — thay câu trả lời hardcoded về Docker/Git bằng thông báo rõ ràng: "AI analyst đang offline, dữ liệu thời gian thực chưa sẵn sàng" | hf_security_analyst.py |
| 7 | **Thêm idempotency check** trong entrypoint.sh — chỉ chạy seed nếu database trống | entrypoint.sh:74-82 |
| 8 | **Xóa/dockerignore** các file Node.js microservices và compose configs không dùng trên HF | dự án |

---

## 6. Kết Luận

Trên **Hugging Face Spaces**, Blockchain AI Sentinel hoạt động theo cách sau:

> **Single container**: Frontend (port 7860) → proxy tới FastAPI backend (port 8000). Scanner và demo traffic chạy nền. **Toàn bộ 9 Node.js microservices + api-gateway + Redis + RabbitMQ + PostgreSQL + monitoring không chạy.**

Hệ thống "chạy được" nhưng có **4 vấn đề then chốt**:

1. **Mock data từ demo scripts** — ví giả không tồn tại trên blockchain → AI luôn trả về risk_score=0.
2. **Gemini chưa cấu hình** → fallback trả về câu trả lời về Docker/Git thay vì blockchain.
3. **WebSocket chết** — frontend kết nối tới port 8001 (api-gateway) không tồn tại.
4. **`/protected-transfer` path sai** — demo scripts gọi endpoint không tồn tại.

Nếu 4 vấn đề này được giải quyết + dọn bỏ file thừa, dự án sẽ hoạt động ổn định trên HF với một FastAPI backend duy nhất.
