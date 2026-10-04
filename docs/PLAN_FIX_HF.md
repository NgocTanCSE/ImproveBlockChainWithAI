⚠️ **DEPRECATED — Local Docker only.** The project no longer deploys to
Hugging Face. These notes are historical reference only.
Run locally: `cp .env.local.example .env.local && docker compose up --build`
→ http://localhost:3000. See `docs/plan-b-3panels.md`. HF Space port `7860`
is no longer used.

# Kế Hoạch Fix — Blockchain AI Sentinel (HF Deployment, Không Bao Gồm AI)

> **Phạm vi**: Chỉ sửa 4 vấn đề non-AI. Vụ Gemini/AI trì hoãn (theo yêu cầu bạn).
> **Nguyên tắc**: Mỗi thay đổi là một task độc lập, có thể implement riêng, rollback dễ dàng.

---

## Task 1: Sửa mock data — `sim_generate_traffic.py` + `seed_demo_wallets.py`

### Vấn đề
Hai file này dùng cùng 3 địa chỉ ví số giả: `0x4444...`, `0x5555...`, `0x9999...`. Khi scanner hoặc demo traffic gọi `/analyze/{hub}`, hàm `fetch_wallet_history()` gọi Alchemy API lấy transaction của ví này → ví không tồn tại → Alchemy trả về rỗng → `ai_engine.py` không có data để phân tích → trả về `risk_score: 0.0` — **không bao giờ trigger detection nào**.

### Kiến trúc hiện tại (đã đọc)
- `sim_generate_traffic.py:28-34` → gọi `requests.get(f"{API_URL}/analyze/{hub}")` mỗi 3 giây
- `seed_demo_wallets.py:28-32` → cùng 3 địa chỉ, tạo 50 smurf account UUID
- `ai_router.py:35-43` → nếu không có real data → fallback `risk_score: 0.0, cached: true`

### Giải pháp đề xuất

#### Option A: Dùng địa chỉ ví thực từ mainnet (Khuyên dùng)
Thay 3 ví số bằng các địa chỉ ví thực đã biết có hoạt động trên Ethereum mainnet, ví dụ:

```python
# Ví dụ: Uniswap contracts + Tornado Cash (well-known rủi ro)
REAL_ADDRESSES = [
    "0x388...dAppInQuestion",     # Uniswap V2 Router
    "0xd9d...TornadoCash",        # Tornado Cash (sanctioned)
    "0x7a2...BalancerPool",       # Balancer pool
]
```

Cần có `ALCHEMY_API_KEY` hợp lệ để gọi mainnet — nếu key chưa có, traffic sẽ fail silently.

#### Option B: Tạo transaction giả trực tiếp trong DB (Workaround khi không có Alchemy key)
Thay vì gọi Alchemy, trực tiếp chỉnh sửa `db` để tạo transaction giả cho demo wallets:

1. Trong `seed_demo_transactions.py`, tạo giao dịch thực cho các ví hub:
   ```python
   # Ví dụ: tạo 5-10 giao dịch giả cho mỗi hub với pattern money laundering
   # từ hub -> smurfs -> random addresses
   ```
2. Thay đổi `ai_router.py:35-43` — khi `tx_history` rỗng nhưng wallet đã có transaction trong DB, phân tích DB transactions thay vì Alchemy.

#### Option C: Hybrid (Kết hợp A + B)
- Dùng địa chỉ thực nếu có Alchemy key
- Nếu không có key, sinh transaction giả trong DB để mô phỏng

### ✅ Đã implement — Option B (DB transaction fallback)

1. **`ai_router.py` (dòng 49-67)**: Khi `fetch_wallet_history()` từ Alchemy trả về rỗng, truy vấn trực tiếp `Transaction` table trong DB theo `from_address`/`to_address` = wallet. Nếu có giao dịch → chạy `MultiAgentDetectionEngine.analyze_wallet()` thực sự thay vì trả về `risk_score=0`.
2. **`sim_generate_traffic.py`**: Thay 50 smurf UUID ngẫu nhiên bằng 3 hub addresses + query DB wallets. Không còn gọi `/analyze/{fake_uuid}` nữa.
3. **`seed_demo_transactions.py`**: Đã được sửa idempotency ở Task 4 — tạo transaction giả (hub → smurfs) để `sim_generate_traffic` trigger được AI analysis.

---

## ✅ Task 2: ĐÃ FIX — `/protected-transfer` path alias

- **`main.py:1617-1618`**: Thêm `@app.post("/protected-transfer")` decorator song song với `@app.post("/transfer/protected")` — cùng handler function.
- Syntax check: ✅ Python AST parse OK

### Độ khó/Thời gian: ⭐⭐ (dễ, 15 phút)

---

## Task 3: Sửa WebSocket — event-service + frontend connection

### Vấn đề
- `live-dashboard.tsx:114`: `socketUrl = NEXT_PUBLIC_SOCKET_URL || "http://localhost:8001"`
- Trên HF: api-gateway (8001) không chạy, event-service (3007) không chạy → WebSocket fail
- `entrypoint.sh` không bật env `NEXT_PUBLIC_SOCKET_URL`

### Nguyên tắm
Trên HF, **api-gateway không chạy**. WebSocket phải connect trực tiếp tới một service có Socket.io — đó là event-service (Node.js, port 3007).

### Đánh giá: Event-service có thể chạy trên HF không?

**Có thể** — vì:
- Dockerfile root đã cài Node.js (dòng 17-18)
- `services/event-service` là service nhẹ nhất (181 dòng index.js)
- Chỉ cần: copy source, npm install, start 1 process

### ✅ Đã implement (3 bước):

1. **Dockerfile**: Thêm copy `services/event-service/`, `services/shared/`, `services/dlqHelper.js` + `npm install`
2. **event-service/src/index.js**: Thêm `DEMO_MODE` — bỏ qua JWT auth nếu không có secret (cho phép kết nối demo trên HF)
3. **entrypoint.sh**: Thêm `STEP 6.5` — start event-service (port 3007), set `NEXT_PUBLIC_SOCKET_URL=http://127.0.0.1:3007`, cập nhật trap cleanup

#### Bước 3.1: Thêm event-service vào Docker image
1. Trong `Dockerfile` — copy `services/event-service` vào image:
   ```dockerfile
   COPY services/event-service/ /app/services/event-service/
   COPY services/shared/ /app/services/shared/
   WORKDIR /app/services/event-service
   RUN npm install --production
   ```
2. Hoặc: copy source + chạy `npm install` trong `entrypoint.sh`

#### Bước 3.2: Khởi động event-service trong `entrypoint.sh`
```bash
# STEP 7.5: Start event-service (WebSocket)
cd /app/services/event-service
NEXT_PUBLIC_SOCKET_URL=http://localhost:3007 \
  node src/index.js &
EPID=$!
```

#### Bước 3.3: Cập nhật frontend connection
- Trong `entrypoint.sh` — set env cho frontend build:
  ```bash
  NEXT_PUBLIC_SOCKET_URL=http://localhost:3007
  ```

### Lưu ý
- Event-service (index.js:181) cần `socket.io` + `redis` package — cần npm install trong service dir
- Event-service kết nối tới Redis để subscribe alert channel — trên HF không có Redis → cần fallback

### File ảnh hưởng
| File | Thay đổi |
|---|---|
| `Dockerfile` (root) | Thêm copy services/event-service, shared |
| `entrypoint.sh` | Thêm bước khởi động event-service, set NEXT_PUBLIC_SOCKET_URL |
| `frontend/.env.production` (nếu có) | Cập nhật NEXT_PUBLIC_SOCKET_URL |

### Độ khó/Thời gian: ⭐⭐⭐⭐ (trung bình, 2-3 tiếng — cần handle Redis dependency)

#### Alternative workaround (nếu event-service quá phức tạp):
Thay Socket.io bằng **HTTP polling** — frontend poll `/alerts/recent` mỗi 30s:
```typescript
// live-dashboard.tsx:125
socket.on("new-threat", (threat) => { ... })
// → thay bằng:
setInterval(() => fetch('/api/alerts/recent').then(updateUI), 30000)
```

---

## Task 4: Sửa seed idempotency — tránh duplicate data mỗi startup

### Vấn đề
`entrypoint.sh:74-82` chạy 7 seed scripts mỗi lần container khởi động. Nếu DB đã có data → tạo duplicate rows.

### Kiến trúng hiện tại
Các seed scripts dùng `session.merge(wallet)` — `merge` thực sự dùng để **upsert** (insert or update) nên hành vi là idempotent trên primary key. Tuy nhiên:
- `seed_demo_wallets.py:18`: `Wallet(id=str(uuid.uuid4()))` — tạo UUID **mới** cho mỗi lần chạy → `merge` luôn insert vì id mới → **tạo duplicate**.
- Các seed khác với `id` cố định thì merge sẽ update đúng.

### ✅ Đã implement

1. **`seed_demo_wallets.py`**: Thay `id=str(uuid.uuid4())` → `id=str(uuid.uuid5(uuid.NAMESPACE_OID, addr))` — deterministic ID từ address. Thêm kiểm tra `existing_count` cho smurf accounts.
2. **`seed_demo_transactions.py`**: Thêm kiểm tra `existing_txs > 0` trước khi tạo transaction mới — bỏ qua nếu đã có.
3. **`entrypoint.sh`**: Thêm idempotency check — query `SELECT COUNT(*) FROM wallets` trước khi chạy seed. Skip if > 0 (có thể force bằng `FORCE_SEED=1`).

---

## ✅ Task 5: ĐÃ FIX — `decision_threshold.pkl` (3 byte → pickle thực)

### Vấn đề
File `.pkl` chứa raw string `"0.5"` (3 byte) thay vì pickle format — `joblib.load()` thất bại, code rơi về default 0.5.

### Đã fix
- Xóa file cũ, tạo mới bằng `joblib.dump(0.5, ...)` → 21 byte pickle format
- Verify: `joblib.load()` trả về `0.5` (type: float) ✅
- `ai_engine.py:90` sẽ tải threshold thành công thay vì exception fallback

---

## ✅ Task 6: ĐÃ FIX — Dọn file thừa (cleanup)

### Đã thực hiện
- **Di chuyển** vào `local-only/`: `docker-compose.yml` (root), `services/docker-compose.yml`, `supervisord.conf`, `backend/Dockerfile`
- **Thêm** `local-only/README.md` giải thích vai trò của từng file
- **Cập nhật** `.dockerignore`: thêm patterns `services/docker-compose.yml`, `services/*/Dockerfile`, `supervisord.conf`, `backend/Dockerfile`, `monitoring/`, `services/*/node_modules` — loại khỏi Docker build context để giảm image size
- **Giữ lại** `services/event-service/` + `services/shared/` + `services/dlqHelper.js` — DO cần cho Task 3 (WebSocket)

### File ảnh hưởng
| File | Hành động |
|---|---|
| `.dockerignore` | Thêm patterns loại local-only files |
| `local-only/` (mới) | Chứa docker-compose, supervisord, backend Dockerfile (đã move) |
| `Dockerfile` (root) | Không thay đổi — đã copy services/ ở Task 3 |

---

## Bảng Lịch Trình Đềề Xuất (Không bao gồm AI)

| Tuần | Task | Thời gian dự kiến |
|---|---|---|
| Tuần 1 | Task 2 (path fix — 15 phút) + Task 5 (threshold pickle) | 30 phút |
| Tuần 1 | Task 4 (seed idempotency) | 1 ngày |
| Tuần 2 | Task 1 (mock data real — Option B) | 1 ngày |
| Tuần 2 | Task 3 (WebSocket — event-service) | 1-2 ngày |
| Tuần 3 | Task 6 (file cleanup) | 1 ngày |
| Tuần 3+ | AI/Gemini (trì hoãn) | — | — |

---

## 📋 Tóm Tắt Tất Cả Thay Đổi Đã Thực Hiện

### Backend (Python)
| File | Thay đổi |
|---|---|
| `backend/app/main.py` | + `@app.post("/protected-transfer")` alias |
| `backend/app/ai_router.py` | DB transaction fallback khi Alchemy trống → chạy MultiAgentDetectionEngine |
| `backend/app/services/decision_threshold.pkl` | Regenerated (3 byte raw string → 21 byte joblib pickle) |
| `backend/seed_demo_wallets.py` | Deterministic UUID5, count check trước insert |
| `backend/seed_demo_transactions.py` | Check exist trước insert, deterministic UUID5 |

### Infrastructure
| File | Thay đổi |
|---|---|
| `Dockerfile` (root) | + Copy `services/event-service/`, `services/shared/`, `services/dlqHelper.js` + `npm install` |
| `entrypoint.sh` | + STEP 2b: idempotency check (skip seed nếu DB đã có data) |
| `entrypoint.sh` | + STEP 6.5: khởi động event-service (port 3007, DEMO_MODE=1) |
| `entrypoint.sh` | + `NEXT_PUBLIC_SOCKET_URL=http://127.0.0.1:3007` cho frontend |
| `entrypoint.sh` | + STEP 9: demo-threats (optional via `ENABLE_DEMO_THREATS=1`) |
| `entrypoint.sh` | + Cập nhật trap cleanup, final log |
| `services/event-service/src/index.js` | + `DEMO_MODE` — bỏ qua JWT auth khi không có secret |

### Demo scripts
| File | Thay đổi |
|---|---|
| `demo-scripts/sim_generate_traffic.py` | Thay 50 smurf UUID ngẫu nhiên → 3 hub addresses + query DB wallets |

### Cleanup
| File | Hành động |
|---|---|
| `.dockerignore` | + Patterns loại local-only files |
| `local-only/` (mới) | Chứa docker-compose, supervisord, backend Dockerfile (đã move) |
| `local-only/README.md` (mới) | Giải thích vai trò từng file |

---

## Ghi chú về AI (trì hoãn)

Các vấn đề AI sẽ được xử lý sau:
- `GEMINI_API_KEY` placeholder → cần cấu hình trên HF Secrets
- `_fallback_general_answer()` trả về câu trả lời về Docker/Git → cần rewrite
- `_build_system_component_answer()` hardcode (main.py:344) → cần chuyển dynamic
