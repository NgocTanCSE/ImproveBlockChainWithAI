# 🛡️ Sentinel Operator — On-Chain Transaction Injector

Công cụ dòng lệnh bơm giao dịch blockchain **thực** lên node Anvil EVM
(`:8545`, 10.000 ví được cấp 10.000 ETH) để kiểm thử áp lực (stress) và mô phỏng
các đợt tấn công, rồi kiểm chứng toàn bộ pipeline **DB → AI Scanner → Alert** theo
thời gian thực.

> Công cụ thay thế cho `stress_console.py` / `sim_generate_traffic.py` (đã bị xóa).
> Toàn bộ giao dịch được tạo qua JSON-RPC `eth_sendTransaction` (có chữ ký số,
> hash `0x...`, gas và tăng chiều cao khối thật).

---

## Cơ chế hoạt động: trực tiếp End-to-End On-Chain

```mermaid
flowchart LR
    A["onchain_traffic_injector.py\n(--count N --rate TPS)"] -- "eth_sendTransaction (JSON-RPC)" --> B["Blockchain Node :8545\n(10.000 ví, 10.000 ETH)"]
    B -- "Tạo Block thật & Tx Hash thật" --> C["Chain Ingestion Worker\n(Nuốt khối on-chain -> DB)"]
    C -- "Lưu DB" --> D["Autonomous AI Scanner\n(MultiAgent + Random Forest)"]
    D -- "Kích hoạt Cảnh báo" --> E["Web Dashboard (:3000)\n& Live Console"]
```

### Điểm nổi bật
1. **10.000 ví EVM thật:** dùng trực tiếp danh sách ví từ `eth_accounts` của node Anvil (10.000 ETH/ví).
2. **Giao dịch on-chain thật 100%:** gửi qua JSON-RPC `eth_sendTransaction`, có chữ ký số, hash mật mã, gas, làm tăng `Block Height`.
3. **Kích hoạt tự động toàn bộ pipeline:**
   * `chain_ingestion_worker` nuốt block on-chain → ghi vào DB.
   * `scanner.py` dùng `MultiAgentDetectionEngine` + `risk_model.pkl` (Multi-Agent-v1.0 / Hybrid-ML-v2.0 / Blacklist-Override) để quét ví, `create_alert()` **ghim** `risk_score = max()` + đóng băng (>=90).
   * Cảnh báo hiển thị trên Dashboard web (`/reporting/dashboard`) và console.

---

## 5 mẫu hành vi (Attack Profiles) — tỷ lệ mặc định trong injector (5 pools)

| Kịch bản | Tỷ lệ | Tấn công? | Đặc trưng |
| :--- | :---: | :---: | :--- |
| **`NORMAL_TRANSFER`** | **~65%** | ❌ | Chuyển thường $0.01 - 2.5$ ETH. |
| **`SMURFING_AML`** | **~15%** | ✅ | Smurf chia nhỏ < 10 ETH ($8.5 - 9.85$) về hub. |
| **`WASH_TRADING_RING`** | **~10%** | ✅ | Vòng A→B→C→A, $15 - 50$ ETH. |
| **`PHISHING_DRAINER`** | **~5%** | ✅ | Rút $5 - 20$ ETH nạn nhân → hacker. |
| **`MIXER_DEPOSIT`** | **~5%** | ✅ | Gửi vào Tornado Cash. |

---

## Cài đặt & cách chạy

Python 3.11 (`requests`). Container `blockchain-node` (Anvil :8545) và
`blockchain-ai` (Backend :8000) phải đang chạy (`docker compose up`).

### Hai lệnh chính thức (theo thiết kế 2 phần)

```bash
# 1) Startup 10K  — chạy tự động bởi entrypoint.sh STEP 8 khi container khởi động
#    (đã được --count cap, dừng sau 10.000 TX)

# 2) Stress 20K   — chạy thủ công on-demand cho kiểm thử tải
docker exec blockchain-ai \
  python /app/scripts/onchain_traffic_injector.py --count 20000 --rate 20
```

### Tham số
* `--count N` : dừng sau N giao dịch (cap). Không set → chạy liên tục (cẩn thận).
* `--rate TPS` : số giao dịch tối đa/giây (rate-limit thực tế).

### Quan sát
* Container stdout: `docker logs blockchain-ai -f` (SCAN_COMPLETE mỗi 3s,
  CREATE_ALERT, WASH_CYCLE log).
* DB: `docker exec blockchain-postgres psql -U blockchain -d blockchain_main`.
* Dashboard: `http://localhost:3000/reporting/dashboard`.
* API thống kê: `http://localhost:8000/statistics/dashboard`.
