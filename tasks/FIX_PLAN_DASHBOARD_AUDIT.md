# Fix Plan — Dashboard Data Integrity Audit

**Nền tảng tham chiếu:** Báo cáo audit đã xác nhận Dashboard đang hiển thị dữ liệu thời gian thực từ Anvil, nhưng nhiều tuyên bố ("0% mock", "đã dọn dẹp DB", "private key thật", "độ trễ 2ms thật") **không chính xác** khi kiểm tra code. Kế hoạch này tiêu chuẩn hoá từng vấn đề.

**Trạng thái runtime hiện tại (đã verify):**
- Container `blockchain-ai` (healthy): frontend :3000, backend :8000, event :3007
- Container `blockchain-node`: Anvil :8545 (block ~17,8xx, đang đào)
- DB SQLite `/data/blockchain_local.db`: pipeline_metrics 25,7xx, transactions 23,xxx, wallets 10,3xx, blacklist 500, money_flow 17,xxx, alerts 5xx
- `last_block_number` dashboard = Anvil (diff ≤ 2) ✅

---

## P0 — Data Integrity (DB-level)
### P0.1 Xóa bản ghi mock cũ trong DB
**Vấn đề:** `seed_system_admin_data.py:36` và `seed_demo_transactions.py` sinh ra các bản ghi giả ở `block_number` ~20,000,000–20,999,708. Chúng vẫn còn trong DB (2,000 pipeline_metrics + 1,000 transactions ở block ≥10M) dù query summary đã dùng `order_by(id.desc())` để "giấu" chúng.
**Fix:** Script cleanup (có backup + dry-run trước):
- Xóa `pipeline_metrics` có `block_number >= 10000000`.
- Xóa `transactions` có `block_number >= 10000000` (và cascade các bảng liên quan nếu có FK: `transaction_cases`, `alerts`, `blackblock_transfers`... cần kiểm tra FK).
- **CẢNH TRỰC:** CHẠY TRƯỚC KHI seed, chặn seed mock block cao. Thêm điều kiện seed: `if not exists mock rows at block>=10M then seed`. Hoặc biến `SEED_DEMO_BLOCK_RANGE=False`.
**Files:** `scripts/cleanup_mock_db.py` (mới), `backend/seed_system_admin_data.py`, `backend/seed_demo_transactions.py`.
**Verify:** `SELECT COUNT(*) FROM pipeline_metrics WHERE block_number>=10000000` → 0; max block == Anvil hiện tại (±50).

### P0.2 Dedupe node_endpoints
**Vấn đề:** 12 bản ghi Alchemy trùng lặp (6 ethereum, 6 bsc, cùng URL).
**Fix:** Script consolidate: giữ 1 endpoint cho mỗi `(provider_name, chain, endpoint_url)`; xóa bản ghi trùng. Luôn giữ `anvil_local` priority=0.
**Files:** `scripts/cleanup_mock_db.py` (hoặc endpoint mới).
**Verify:** `SELECT COUNT(*) FROM node_endpoints` → 2 (anvil_local + 1 alchemy_ethereum + 1 alchemy_bsc = 3).

---

## P1 — Frontend & Model Correctness
### P1.1 Thay latency hardcode "2ms" bằng giá trị đo thực tế
**Vấn đề:** `live-dashboard.tsx:264` hardcode `latency: isAnvil ? "2ms" : "11ms"`.
**Fix:**
1. Thêm field `latency_ms` vào model `NodeEndpoint` + cập nhật `list_node_endpoints` endpoint (phase2_ops.py) — đo RTT `eth_blockNumber` lúc health check.
2. Frontend dùng `n.latency_ms` thực tế thay vì hardcode.
**Files:** `backend/app/models/models.py`, `backend/app/phase2_ops.py`, `frontend/src/components/live-dashboard.tsx`.
**Verify:** Dashboard node latency thay đổi theo thực tế RPC ping (curl phép đo RTT tới 8545).

### P1.2 Gỡ fallback mock trong live-dashboard.tsx
**Vấn đề:** Các fallback `sysNodesList` (6 node ảo), `sysPipelineSamples` (block ~20.9M), `sysFilteredLogs` (endpoint ảo `/api/ingest/sync`…) kích hoạt khi fetch trả về rỗng/lỗi.
**Fix:** Thay mock fallback bằng **empty state** + thông điệp "No data — backend unavailable" thay vì dữ liệu giả lấn át mặt.
**Files:** `frontend/src/components/live-dashboard.tsx` (dòng 259-298).
**Verify:** Dừng backend, mở dashboard → thấy empty state, không còn block 20.9M/giá trị giả.

### P1.3 Sửa mô hình directional flow
**Vấn đề:** `chain_ingestion_worker.py:217-218` gán `inflow_eth == outflow_eth == total_block_eth` → không phản ánh chiều hướng thực.
**Fix:** Tính inflow = tổng ETH nhận (to_address là addresses trong universe), outflow = tổng ETH gửi. Hoặc đơn giản: inflow = total_block_eth (tổng value trong block), outflow để 0 hoặc tính riêng. Ít nhất **đừng gán inflow==outflow**.
**Files:** `backend/chain_ingestion_worker.py`.
**Verify:** API `/statistics/flow` trả về inflow ≠ outflow cho các block có cả gửi và nhận.

---

## P1 — Version Control (durability)
### P1.4 Commit toàn bộ fixes + track untracked files
**Vấn đề:** 99 file modified, `chain_ingestion_worker.py` & `onchain_traffic_injector.py` untracked. Image hiện tại build từ working tree, nhưng nếu rebuild từ commit thì sẽ mất fix.
**Fix:**
1. `git add backend/chain_ingestion_worker.py scripts/onchain_traffic_injector.py backend/app/phase2_ops.py backend/scanner.py frontend/src/components/live-dashboard.tsx ...`
2. Commit với message mô tả: "fix: real block tracking, anvil priority, on-chain risk flagging, directional flow".
3. Cập nhật `.gitignore` nếu cần (worker/injector nên được track).
**Verify:** `git status` sạch; các fix còn lại khi rebuild image.

---

## P2 — Documentation Hygiene
### P2.1 Sửa tham chiếu "er.py"  [đã kiểm tra — KHÔNG cần sửa trong codebase]
**Vấn đề:** Audit report (text người dùng gửi) nhắc tới `er.py` (ingester) — nhưng `er.py` không tồn tại trong repo.
**Fix:** Tìm toàn repo (`grep -rnE "(^|[^_a-zA-Z0-9])er\.py"`) → **không có tham chiếu `er.py` standalone nào** trong docs/README/source (các match trùng khớp đều là substring của `ai_router.py`). Ingester thực sự là `backend/chain_ingestion_worker.py` — đã dùng tên đúng. Nhận định sai chỉ nằm trong bản audit report, không có trong codebase.
**Verify:** grep standalone `er.py` = 0 kết quả.

### P2.2 Đính chĩnh nhận định Private Key  [đã thực hiện]
**Vấn đề:** Audit report nhận định "10,000 ví… đầy đủ Private Key" — nhưng DB `wallets` **không có cột `private_key`**.
**Fix:** 
- `backend/app/models/models.py` (class `Wallet`): mở rộng docstring giải thích rõ model bảo mật — private key **không bao giờ** lưu trong DB (secure-by-default; `.gitignore` loại trừ `private_keys/`); với vũ trụ Anvil 10,000 tài khoản, key do Anvil giữ nội bộ (default mnemonic), app chỉ lấy address qua `eth_accounts` và dùng `eth_sendTransaction`.
- `backend/seed_10k_universe.py`: làm rõ docstring `get_anvil_accounts` — lấy address thực từ Anvil, key không được xuất khẩu/lưu.
**Verify:** `py_compile` 2 file OK; schema `wallets` (21 cột) **không có `private_key`**.

---

## Rủi ro & Thứ tự thực thi đề xuất
| Thứ tự | Item | Rủi ro | Ghi chú |
|---|---|---|---|
| 1 | P0.1 cleanup mock DB | Cao (xóa dữ liệu trên DB sống) | **Backup DB trước**, chạy dry-run, chặn seed mock |
| 2 | P0.2 dedupe node_endpoints | Thấp | chỉ xóa trùng lặp |
| 3 | P1.1 realtime latency | Thấp | thêm field, backward compat |
| 4 | P1.2 gỡ fallback mock | Thấp | UI-only |
| 5 | P1.3 directional flow | Trung bình | thay đổi schema data, cần migrate |
| 6 | P1.4 commit | Thấp | chuẩn bị commit message |
| 7 | P2.1/docs, P2.2/docs | Thấp | text only |

> ⚠️ **Lưu ý:** Các bước P0.1/P0.2/P1.3 sửa đổi DB/schema đang chạy. Cần dừng worker + scanner trước khi chạy cleanup để tránh race. Backup `/data/blockchain_local.db` trước bất kỳ thao tác nào.
