# Blockchain AI Sentinel

Một **wallet risk engine chạy local bằng Docker** — scan → detect → cluster → wallet
analysis, cộng thêm **evidence layer** biến phát hiện thành bằng chứng kiểm chứng được
(audit hash chain, signature, export + STR draft). Giao diện admin chỉ là surface mỏng;
CRUD ví và scenario trong workspace **Test** chỉ là fixture cho test độ chính xác,
load/endurance và demo.

Đây là **PoC / synthetic benchmark**, **không phải sản phẩm KYT/AML** production và
không xử lý giao dịch thật (xem ADR-003).

> **Bản này dành cho người dùng cuối.** Mục
> [Dùng console](#dùng-console-quan-sát--test) mô tả từng tab, từng nút. Nếu bạn chỉ
> muốn mở lên xem và bấm thử, đọc [Chạy local](#chạy-local) rồi nhảy thẳng xuống đó.

---

## ⚠️ Tuyên bố phạm vi (đọc trước)

- **Dữ liệu là synthetic.** `ai/transaction_dataset.csv` được sinh bởi
  `ai/make_dataset.py` với `numpy.default_rng(42)`, 16.042 dòng. Address là
  `0x{i:040x}` tuần tự, không phải địa chỉ mainnet. Không có dữ liệu khách hàng thật.
- **Không phải KYT.** Không có entity attribution và không có ingestion danh sách
  trừng phạt (OFAC/EU/UN); 4 địa chỉ mixer hardcode là fixture demo. Không claim
  nhận diện chủ sở hữu ví hay tuân thủ trừng phạt (ADR-003).
- **Model không phải "AI chống rửa tiền".** Nó học đúng hàm sinh nhãn: 13 cột bị
  generator rót nhãn vào mang gần như toàn bộ năng lực phân biệt. Bỏ 13 cột đó, model
  không tốt hơn tung đồng xu (AUC 0,4792).
- **Không dùng để chặn giao dịch thật, không dùng làm bằng chứng pháp lý.** Mọi score
  chỉ có ý nghĩa trong phạm vi demo này.
- **Không phát sóng on-chain.** `POST /send` chỉ ghi một hàng vào PostgreSQL và chạy
  screen cục bộ.

### Hai model, hai mục đích

Artifact **đang phục vụ** là model huấn luyện trên dữ liệu hành vi
(`ai/v_behaviour_20261208`), tái lập bằng
`backend/.venv_verify/bin/python ai/train_behaviour_model.py`:

| Hạng mục | Giá trị |
|---|---|
| Dataset | archetype hành vi (pool tách rời, chia theo seed) |
| Operating point | ngưỡng 0,9925 chọn theo **ngân sách false-positive 2%** |
| Recall / Precision | **71,4% / 99,3%** |
| False-positive trên ví sạch | **2,0%** (benchmark), ~1,2% trên dữ liệu demo |
| AUC case (ví) | 0,981 (0,952) |
| Rule + graph cùng bộ eval | AUC case 0,944 |

Ngưỡng được chọn theo ràng buộc FP, không phải argmax F1: tối đa hoá F1 trên
benchmark 47%-threat sẽ gắn cờ khoảng một nửa số ví sạch. ML `live` chỉ được nâng
điểm khi (a) model đạt gate AUC ≥ 0,85 và FP ≤ 2%, (b) ví có ≥ 3 giao dịch quan sát
được — vector 1–2 giao dịch từng cho p = 0,998 trên ví sạch.

Artifact **cũ** (`ai/v_20261009_025204`, dataset synthetic leak) vẫn giữ trên đĩa làm
bằng chứng lịch sử và cho chẩn đoán leakage. Số đo thật của nó:

| Hạng mục | Giá trị |
|---|---|
| Dataset | 16.042 dòng · 1.678 fraud (10,46%) |
| Feature | 43 |
| Model | RandomForestClassifier · 200 cây · depth 15 · `max_features=sqrt` |
| Decision threshold | 0,44 |
| AUC held-out 12,5% | **0,8742** |
| Accuracy / Precision / Recall / F1 @0,44 | **0,9113 / 0,5952 / 0,4762 / 0,5291** |
| Confusion matrix (TN, FP, FN, TP) | 1728, 68, 110, 100 |
| AUC chỉ 13 cột generator-leak | 0,8745 |
| AUC 30 cột còn lại (non-leak) | **0,4792** |
| AUC permutation (shuffle nhãn trước split) | 0,5164 |

Không có XGBoost, không có cascade, không có 5-fold CV, không có 500 cây. Bản cũ của
README ghi 0,94 / 0,77 / 0,75 — đó là claim sai và đã được xoá.

Chi tiết model card: [`ai/model_card.md`](ai/model_card.md); baseline đo được:
[`ai/reports/baseline.json`](ai/reports/baseline.json).

---

## Hệ thống là gì

Một lớp (layer) chạy trên một máy:

| Thành phần | Cổng | Vai trò |
|---|---|---|
| Frontend (Rust + Leptos/axum) | 3000 (gateway) / 3001 (nội bộ) | Console vận hành, wallet drill-down |
| Backend (FastAPI) | 8000 | API, screening, case, audit, báo cáo |
| Rust gateway + event-service | 3000 / 3007 | Proxy HTTP + WebSocket |
| PostgreSQL 16 | 5432 | Ledger giả lập, audit, case |
| Anvil | 8545 | Chuỗi local cho injector (tuỳ chọn) |

Luồng engine: **scan → detect → cluster → wallet analysis → evidence**.
Luồng điều tra (demo cũ): **alert → case → analyst review → 4-eyes cho FRAUD → audit → báo cáo**.
UI hợp nhất một sidebar; không còn role-switcher client-side. Phân quyền nằm ở backend
theo JWT role (`system_admin`, `ai_data_engineer`, `security_analyst`,
`compliance_risk_manager`, `user`).

**Không có màn đăng nhập.** Trình duyệt không giữ token và không gửi credential.
Tầng axum tự đăng nhập vào FastAPI bằng **service identity** (`SERVICE_USERNAME` /
`SERVICE_PASSWORD`) rồi gắn `Authorization: Bearer` khi proxy `/api/*`. Vì vậy backend
vẫn fail-closed (401 nếu không có token), nhưng người dùng vào thẳng console. Cờ
`AUTH_DISABLED=true` chỉ dùng khi local/test và không có service identity.

---

## Chạy local

```bash
cp .env.example .env
# bắt buộc: đặt JWT_SECRET_KEY (xem lệnh trong .env.example)
docker compose up --build
# mở http://localhost:3000
```

Không cần tạo user hay đăng nhập. Nếu `SERVICE_PASSWORD` để trống, entrypoint sinh
mật khẩu ngẫu nhiên cho mỗi lần khởi động và tạo/cập nhật user `sentinel_service`
(role `admin`) trong DB. Muốn dùng user riêng thì đặt `SERVICE_USERNAME` /
`SERVICE_PASSWORD` trong `.env`.

### Kiểm tra build đang chạy

```bash
docker ps --filter name=blockchain-ai --format '{{.Names}} {{.Status}}'
curl -sS http://localhost:3000/healthz
# {"service":"sentinel-web","status":"operational"}
```

Nếu bạn vừa sửa code, rebuild rồi thay container (compose sẽ dùng đúng image mới):

```bash
docker compose build app && docker compose up -d app
```

Nếu cần gọi API trực tiếp (debug, script), dùng token flow của FastAPI. Tầng axum
proxy `/api/*` và tự gắn service token, nên cách nhanh nhất là gọi qua `:3000`:

```bash
curl -sS http://localhost:3000/api/statistics/dashboard?chain=ethereum | head -c 200
```

Hoặc xin token trực tiếp ở FastAPI:

```bash
TOKEN=$(curl -sS -X POST http://localhost:8000/auth/login \
  -d 'username=sentinel_service&password=<SERVICE_PASSWORD>' \
  | python -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/statistics/dashboard?chain=ethereum
```

Đăng ký công khai (`POST /auth/register`) luôn tạo role `user`; không có cách nào tự
nâng quyền qua payload.

---

## Thực hành nhanh (Test trước — Quan sát sau)

Dưới đây là hướng dẫn thực hành, **Test trước — Quan sát sau**. Mở `http://localhost:3000` là vào thẳng, không có màn đăng nhập.

---

## 0. Vào đúng chỗ

Ở đầu sidebar có 2 pill: **Quan sát** · **Test**. Click là đổi workspace, URL đổi theo (`?feature=0` ↔ `?feature=22`). Mọi thứ dưới đây chỉ là click chuột, không cần gõ lệnh.

---

# PHẦN 1 — Workspace TEST

Click pill **Test**. Bạn sẽ thấy 4 nhóm xếp dọc, đầu trang có dải link nhảy nhanh: **Manual scan · Scenarios & evaluation · Batch CSV · Wallet fixture**.

## 1.1 Manual scan — quét một ví bằng tay

1. Ô **Address** (`0x…`): dán `0x5200000000000000000000000000000000000001` (ví mẫu có sẵn).
2. Chọn **Window** (ví dụ 90 days) và **Tx limit** (200).
3. Bấm **Run scan** (nút đổi thành "Scanning…" trong lúc chạy).

Đọc kết quả hiện ra:
- **Risk score / Screening score** to + badge mức (LOW/MEDIUM/HIGH/CRITICAL) + tên model `v_behaviour_20261208`.
- **DECIDED BY** → badge cho biết lớp nào ra điểm: `rules + graph`, `rules + graph + ML`, `ML only`, hay `no signal`; kèm chữ **ML active** hoặc **ML advisory**.
- Dòng phụ: confidence %, số detections, số tx, fresh/stale.

Muốn thấy trường hợp "ví lạ": dán một địa chỉ bất kỳ kiểu `0x3333…3333` → sẽ ra badge **Added to ledger** (scan tự tạo ví) và **DECIDED BY: no signal** vì ví chưa có giao dịch.

Nếu gõ sai định dạng → hộp đỏ nhắc "0x + 40 hex characters".

## 1.2 Scenarios & evaluation — dựng dữ liệu mẫu rồi chấm điểm engine

1. Ô **Scenario**: chọn `mixer-gateway` (hoặc `structuring-ring`, `normal-payroll`…). Dưới đó hiện mô tả + 5 số: Wallets, Transactions, Expected risky, Clusters, Cycles.
2. Bấm **Seed scenario** → nạp ví + giao dịch của scenario vào DB. Khung **LAST SCENARIO OPERATION** báo badge *Seeded* và số Wallets/Transfers đã tạo.
3. Sang **ENGINE REPORTS**:
   - **Run evaluation** → chấm accuracy, trả verdict **PASS/FAIL**, ghi report.
   - **Run load test (2k wallets)** → test tải có giới hạn (chạy 30–120s, có đồng hồ đếm giây).
4. Danh sách report bên trái (mới nhất trước): click 1 file để xem Markdown ở khung phải.

Xong thử thì bấm **Reset scenario** để dọn dữ liệu mẫu.

## 1.3 Batch CSV — quét cả lô

1. Dán vào textarea, mỗi dòng `from_address,to_address,amount` (dòng bắt đầu `#` là chú thích). Ví dụ:
   ```
   # thử
   0x5200000000000000000000000000000000000001,0x5200000000000000000000000000000000000002,0.5
   ```
2. Panel tự đếm: *"1 row(s) ready"*. Nếu có dòng sai (amount không phải số, thiếu cột…) → hiện hộp đỏ **Invalid rows** và nút **Submit batch** bị **khoá** cho tới khi sửa hết.
3. Bấm **Submit batch** → khung **RESULT** tóm tắt "N applied · M rejected" + bảng từng dòng.

Lưu ý: batch là **all-or-nothing** và tối đa 100 dòng — một dòng bị chặn là cả lô không ghi.

## 1.4 Wallet fixture — tạo/sửa/xoá ví để test scan

1. Badge **Attaches to** cho biết ví sẽ gắn vào scenario đang chọn.
2. Điền **Address**, **Label** (tuỳ chọn), **Risk score** (0–100), **Status** (`active` / `under_review` / `suspended` / `frozen`).
3. Bấm **Create** / **Update** / **Delete**. Thẻ kết quả hiện badge hành động + thông tin ví; có nút **Load into scan** để đẩy địa chỉ sang ô Manual scan quét ngay.

Mẹo: tạo ví `risk 90, status frozen` rồi thử chuyển tiền / screen → sẽ thấy bị chặn. **Delete bị chặn khi ví còn giao dịch** — khi đó reset scenario thay vì xoá ví.

## 1.5 Stress Console (tuỳ chọn)

Nút **⌗ Lab** dưới sidebar → hoặc `/stress`. Đặt **Tx rate**, **Duration**, **Case mix** (Mixed/Threats/Normal), bấm **Start** / **Stop**. Theo dõi 6 ô Injected/Detected/Blocked/True +/Accuracy/Uptime (tự refresh 5s).

---

# PHẦN 2 — Workspace QUAN SÁT

Click pill **Quan sát** (về `?feature=0`).

## 2.1 Overview (`?feature=0`)

Nhìn từ trên xuống:
- **Critical share** – % alert mở thuộc mức Critical. `—` = đang tải, không phải 0.
- **Threat categories** – 3 thanh Money laundering / Manipulation / Scam·honeypot.
- **8 KPI** – Wallets, Transactions, Clusters, Alerts, Critical, Blocked, Scan p95, Alerts today.
- **Risk distribution** – số ví theo dải Critical/High/Medium/Low.
- **Live threat stream** – 8 alert mới nhất (click ví để mở chi tiết).
- **Blocked transfers** – 8 giao dịch bị chặn gần nhất.

Trang tự làm mới (lõi 2s, phụ 20s). Muốn tải lại ngay: nút **⟳** ở đáy sidebar.

## 2.2 Alert Queue (`?feature=4`)

- 5 KPI: Today / Critical(P1) / High / Medium / Low.
- Bảng alert: Severity, Wallet, Type, Message, Risk, Detected, **State**.
- Ở cột **State**, alert chưa xử lý có nút **Acknowledge** → bấm là dòng đổi ngay sang `ack · <người>` (không chờ poll).
- 2 tab con ngay dưới tiêu đề: **Case Queue** (`?feature=5`) và **Notifications** (`?feature=6`).

## 2.3 Clusters / Network (`?feature=21`)

Bảng cụm ví: Size, Max risk, Blacklisted, Members (link), Value ETH; cột **Open → Graph** mở ví đầu cụm.

## 2.4 Policy Rules / Evidence / Audit

- **Policy Rules** (`?feature=7`): ngưỡng đang áp (Min risk, Block blacklisted/suspended, Priority, Active).
- **Evidence / Audit** (`?feature=8`): KPI completeness + **Chain valid/broken** (kiểm tra hash chain), 2 nút **Export evidence JSON** / **Export metrics**, bảng DECISION EVIDENCE, COMPLETENESS CHECKS, GAPS. Tab con **Reporting** (`?feature=10`) cho báo cáo 30 ngày.

## 2.5 Phần vận hành còn lại

- **Model Registry** (`?feature=12`) + tab **Feature Store** (`?feature=11`).
- **Pipeline Ops** (`?feature=15`) + tab **SLO** (`?feature=17`): ingestion lag, throughput, latency, endpoint health.
- **Diagnostics** (`?feature=16`) + tab **API Access** (`?feature=14`): log + traffic endpoint.
- **Data Integrity** (`?feature=18`) + tab **Entity & Sanctions** (`?feature=23`): báo cáo 2 năng lực *không có* (attribution, sanctions) dưới dạng gap — badge "fixture labels only" / "no feed".
- **Settings** (`?feature=19`): ảnh chụp read-only cấu hình đang chạy (model, features, policy, chain, integrity).

---

# PHẦN 3 — Bấm vào một ví (drill-down)

Click bất kỳ địa chỉ ví nào → `/insights/wallet/<addr>`: KPI Net flow / Total in / Total out / Transactions / Detections; tab **Overview / Transactions / Network / Deep scan**; nút **Run scan**, **Block**, **Escalate**.

Click một tx trong Case Queue → `/insights/case/<tx>`: khối **ANALYST ACTIONS** (chọn Approve / Reject / Escalate + ghi chú → **Apply action**) và **CASE TIMELINE**. Policy có trang riêng `/insights/policy/<id>`.

---

## Lỗi hay gặp & cách xử lý

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| "Wallet address must be 0x + 40 hex" | Địa chỉ thiếu/sai ký tự — kiểm tra lại |
| Nút **Submit batch** xám, không bấm được | Còn dòng lỗi trong CSV — xem hộp **Invalid rows**, sửa hết |
| **Delete** ví báo lỗi | Ví còn giao dịch — **Reset scenario** thay vì xoá ví |
| Run load test "quay" lâu | Bình thường 30–120s, xem đồng hồ cạnh trạng thái |
| Số hiện `—` | Dữ liệu đang tải lần đầu, không phải lỗi |
| Scan ra **no signal** | Ví chưa có giao dịch — seed scenario hoặc chọn ví khác |
| Mở bookmark `/user…` cũ | Tự chuyển sang workspace Test — bình thường |

**Thứ tự thử gợi ý trong 5 phút:** Test → Manual scan ví mẫu → Seed `mixer-gateway` → Run evaluation (xem PASS) → Batch CSV 1 dòng → Quan sát → Overview + Acknowledge 1 alert.

---

## Dùng console (Quan sát / Test)

Mở `http://localhost:3000` (hoặc `/reporting/dashboard`). Console có **đúng hai
workspace**, đổi bằng một cú click ở đầu sidebar (và ở thanh trên cùng trên mobile):

| Nút | Bạn thấy gì |
|---|---|
| **Quan sát** | Các bảng theo dõi vận hành: Overview, Alert Queue, Clusters/Network, Policy Rules, Evidence/Audit, Model Registry, Pipeline Ops, Diagnostics, Data Integrity, Settings |
| **Test** | Trang thử engine bằng tay: Manual scan, Scenarios & evaluation, Batch CSV, Wallet fixture |

Địa chỉ vẫn là nguồn sự thật duy nhất: URL luôn có dạng
`/reporting/dashboard?feature=<id>`. Bookmark cũ vẫn mở đúng panel; link `/user...`
cũ tự chuyển sang workspace Test. Nút **Quan sát** đưa về `?feature=0`, **Test** về
`?feature=22`.

### Khung chung: sidebar, thanh trên, assistant

**Sidebar (trái, desktop):**

- **Logo "S" / Sentinel** — bấm để về Overview.
- **Hai pill Quan sát · Test** — đổi workspace (mục trên).
- **Danh sách mục theo nhóm** (Overview, Security, Compliance, AI/ML, System,
  Settings) — mỗi dòng là một panel; dòng đang mở tô màu accent. Các mục có badge
  số (Alert Queue, Case Queue, Notifications) hiện số việc đang mở.
- **Nút `«` / `»`** (chỉ desktop) — thu gọn sidebar thành rail 78px. Ở rail, mỗi mục
  hiện mã 2–3 ký tự; rê chuột để xem tên đầy đủ.
- **Đáy sidebar:** chip **Live** (poll đang chạy), chip **ethereum** (chain đang index),
  nút **⟳ Refresh** (tải lại dữ liệu ngay, không chờ nhịp poll), nút **✦ Chat**
  (mở/đóng assistant), và ở workspace Test có thêm nút **⌗ Lab** (mở `/lab`, tô accent
  khi bạn đang ở đó).

**Thanh trên (mobile):** nút **☰** mở sidebar dạng trượt; tiêu đề trang; hai pill
Quan sát · Test.

**Assistant (nút Chat):** khung chat bên phải, trả lời dựa trên dữ liệu live của
console (mặc định rule-based, local, không gọi LLM ra ngoài). Gõ câu hỏi vào ô
"Ask the console…", Enter hoặc nút gửi; **×** để đóng.

**Nút back/forward và URL:** mọi thao tác chuyển panel đều đổi `?feature=<id>`, nên
nút Back của trình duyệt hoạt động như mong đợi.

### Workspace Quan sát

#### Overview (`?feature=0`)

Panel mặc định khi mở console. Đọc từ trên xuống:

1. **Risk posture / Live exposure** — vòng tròn **critical share**: phần trăm alert
   đang mở thuộc mức Critical. Số `—` nghĩa là chưa tải xong (không phải 0 giả).
2. **Threat categories** — ba thanh **Money laundering / Manipulation / Scam ·
   honeypot**, độ dài tỉ lệ với số ví nhiều nhất, kèm số ví.
3. **Dải KPI** (8 ô): **Wallets** (địa chỉ đang theo dõi), **Transactions** (dòng đã
   index), **Clusters** (thành phần đồ thị), **Alerts** (tổng tín hiệu mở), **Critical**
   (cần xử lý ngay), **Blocked** (giao dịch bị giữ), **Scan p95** (độ trễ 200 quyết
   định gần nhất, ms), **Alerts today** (từ 00:00 UTC).
4. **Risk distribution** — số ví theo dải **Critical (≥85) / High (70–84) /
   Medium (50–69) / Low (<50)**.
5. **Live threat stream** — 8 alert mới nhất: Severity, Wallet (bấm để mở
   drill-down), Type, Detected.
6. **Blocked transfers** — 8 giao dịch bị chặn gần nhất: Sender, Receiver, ETH, Risk.

Toàn bộ panel tự làm mới: 4 endpoint lõi mỗi 2s, phần phụ mỗi 20s. Nút **⟳** ở đáy
sidebar ép tải lại ngay.

#### Alert Queue (`?feature=4`)

- **5 KPI đầu trang:** Today (alert mới), Critical (P1), High (P2), Medium (P3),
  Low (P4).
- **Bảng ALERT QUEUE:** Severity, Wallet (link), Type, Message, Risk, Detected, State.
- **Cột State:** nếu alert chưa xử lý có nút **Acknowledge** — bấm để đánh dấu đã xem
  (gọi `POST /alerts/{id}/acknowledge`); dòng đổi ngay sang `ack · <người>` kèm thời
  điểm, không phải chờ nhịp poll. Lỗi hiện hộp đỏ ngay trên bảng.
- **Hai tab con** nằm ngay dưới tiêu đề (dải tab `?feature=`):
  - **Case Queue** (`?feature=5`): 4 KPI (Matching, Unassigned, High-risk,
    Statuses) + bảng case: Tx (link sang drill-down), Status, Risk, Assigned, Reason.
  - **Notifications** (`?feature=6`): bảng nhật ký gửi thông báo: Channel, Recipient,
    Severity, Status, Message, Created.

#### Clusters / Network (`?feature=21`)

Bảng **CLUSTERS / NETWORK** — cụm ví dựng theo đồ thị giao dịch (behaviour chỉ là tín
hiệu phụ, có giải thích): Cluster (id rút gọn), Size, Max risk (badge), Blacklisted,
Members (tối đa 3 link ví), Value (ETH), Open (**Graph** — mở ví đầu cụm).

#### Policy Rules (`?feature=7`)

Bảng **POLICY RULES**: Rule, Min risk, Blacklist, Suspended, Priority, Active. Đây là
các ngưỡng đang được backend áp khi screen giao dịch.

#### Evidence / Audit (`?feature=8`)

- **5 KPI:** Completeness %, Present, Required, Period (ngày lookback), Chain
  (valid/broken — kiểm tra toàn chuỗi hash).
- **Hai nút export:** **Export evidence JSON** và **Export metrics** — tải file 30
  ngày qua (gọi `/api/ops/compliance/reporting/export`).
- **DECISION EVIDENCE** — 20 sự kiện gần nhất: Event, Wallet (link), Decision, Risk,
  Policy, Chain (valid/broken cho từng dòng).
- **COMPLETENESS CHECKS** — Action, Count, Present.
- **GAPS** — Action, Owner, Reason, Next step (việc còn thiếu và cách xử lý).
- **Tab con Reporting** (`?feature=10`): KPI 30 ngày (Alerts, Critical, Blocked,
  Blocked value ETH), Operations (Active policy, Audit events, Notifications,
  Notify failures), Control effectiveness (Block ratio ×, Precision proxy,
  Decision coverage), Case outcomes và Audit gaps.

#### Model Registry (`?feature=12`)

Bảng **MODEL REGISTRY**: Model, Version, Framework, Active, Promoted. Bảng **Feature
Store** (`?feature=11`, tab con) liệt kê Feature, Enabled, Expression, Updated.

#### Pipeline Ops (`?feature=15`)

- **4 KPI:** Points (mẫu block), Avg throughput (TPS), Avg ingest (ms/block), Avg
  decode (ms/block).
- **INGESTION LAG:** badge trạng thái (caught up / N blocks behind / RPC down / not
  comparable) + Chain head, Indexed head, Lag (blocks), Lag time (giây). Đây là khoảng
  cách tới đầu chuỗi, khác với độ trễ xử lý ở trên.
- **PIPELINE METRICS:** Chain, Block, Kind, Throughput, Ingest ms, Decode ms, Inserted.
- **Tab con SLO** (`?feature=17`): Endpoints, Availability %, Ingest p95, Decode p95
  + danh sách endpoint với health badge.

#### Diagnostics (`?feature=16`)

Bảng **DIAGNOSTICS LOGS**: Time, Type, Message, Status, Endpoint. Tab con **API Access**
(`?feature=14`) — 4 KPI (Endpoints, Calls, Errors, Last seen) + bảng **ENDPOINT
TRAFFIC**: Endpoint, Calls, OK, Errors, Last status, Last called.

#### Data Integrity (`?feature=18`)

- **3 KPI:** Overall (OK/GAPS), Checks, Missing.
- **INTEGRITY CHECKS:** Key, Required, Actual, OK, Owner.
- **Tab con Entity & Sanctions** (`?feature=23`): báo cáo **hai năng lực không có**
  thành gap đo được — *Entity attribution* (Wallets, Labeled, Unknown, Coverage %,
  badge "licensed source" / "fixture labels only") và *Sanctions ingestion* (Entries,
  Active, Fixture, Last sync, badge "feed configured" / "no feed"). Không có lời gọi
  OFAC/EU/UN nào trong code.

#### Settings (`?feature=19`)

Ảnh chụp read-only cấu hình đang chạy:

- **4 KPI:** Active model (tên + version), Features (enabled/tổng), Policy rules
  (enforced/tổng), Ingestion (verdict).
- **ACTIVE MODEL:** Model, Version, Framework, Artifact (đường dẫn), Promoted.
- **ENFORCED POLICY:** chỉ các rule đang bật — Rule, Min score, Block blacklist,
  Block suspended, Priority.
- **RUNTIME:** Chain, Lag (blocks), Indexed head, Integrity (OK / N controls below
  min).

Mọi nút chỉnh sửa nằm ở panel sở hữu (ví dụ policy ở Policy Rules, model ở Model
Registry); Settings chỉ để kiểm tra chéo.

### Workspace Test (`?feature=22`)

Một trang duy nhất, chia 4 nhóm bằng dải anchor (**Manual scan · Scenarios &
evaluation · Batch CSV · Wallet fixture**) — bấm tên nhóm để nhảy tới. Tất cả kết quả
đều từ API live, không mô phỏng trên trình duyệt.

#### 1. Manual scan

- Ô **Address** (`0x…`) — dán địa chỉ ví bất kỳ (kể cả ví chưa có trong ledger; scan
  sẽ tự tạo wallet).
- Nút **Run scan** — chạy pipeline detect. Trong lúc chạy nút đổi thành
  "Scanning…" và bị khoá.
- **Window** — cửa sổ giao dịch phân tích: 7 / 30 / 90 ngày, 1 năm, 10 năm.
- **Tx limit** — số giao dịch tối đa phân tích: 50 / 200 / 500 / 1000.
- Kết quả hiện ngay dưới form:
  - **RESULT FOR** địa chỉ (link mở drill-down) + badge "Added to ledger" nếu scan
    vừa tạo ví.
  - **Risk score** (hoặc **Screening score** khi có điểm thường trực cao hơn) màu
    theo mức, kèm badge mức (LOW/MEDIUM/HIGH/CRITICAL) và tên model (ví dụ
    `v_behaviour_20261208`). Nếu điểm thường trực được giữ lại, có thêm ô "This scan"
    và dòng giải thích vì sao giữ điểm cao hơn.
  - **Câu khuyến nghị** (recommended action).
  - **DECIDED BY** — badge cho biết lớp nào ra điểm: *rules + graph*, *rules + graph +
    ML*, *ML only*, hoặc *no signal*, kèm nhãn **ML active** / **ML advisory**.
  - Dòng phụ: confidence %, số detections, số tx phân tích, fresh/stale.
  - Dòng cuối: schema (risk-result/v1), signals x/y, policy, evidence id.
- Nếu địa chỉ sai định dạng: hộp đỏ "Wallet address must be 0x + 40 hex characters."
  Nếu API lỗi (ví dụ 422/5xx): hộp đỏ "Wallet scan failed (…)" hiện đúng mã lỗi.

#### 2. Scenarios & evaluation

- Ô **Scenario** — chọn bộ fixture dựng sẵn (`mixer-gateway`, `normal-payroll`,
  `structuring-ring`, …). Ngay dưới là mô tả + 5 số: Wallets, Transactions, Expected
  risky, Clusters, Cycles.
- Nút **Seed scenario** — nạp ví + giao dịch của scenario vào DB (gọi
  `/api/ops/lab/scenarios/{id}/load?reset=true`).
- Nút **Reset scenario** — xoá các hàng của scenario đó.
- Nút **Refresh reports** — tải lại danh sách report trên server.
- **LAST SCENARIO OPERATION** — đọc kết quả lần seed/reset gần nhất: badge
  "Seeded"/"Reset" và các số Wallets created/updated, Transfers created/skipped,
  hoặc Wallets/Transfers/Alerts/Blocked đã xoá. Trước khi seed, dòng này nhắc rằng
  seed nạp dữ liệu, reset gỡ đi.
- **ENGINE REPORTS:**
  - **Run evaluation** — chạy accuracy evaluation trên scenario đang chọn (dùng chung
    engine với `scripts/eval_engine.py`), trả verdict PASS/FAIL và ghi report.
  - **Run load test (2k wallets)** — chạy bounded load test (2000 ví × 5 tx, sample 20,
    cleanup) và ghi report.
  - Trong lúc chạy, dòng trạng thái hiện "Running evaluation… / Running load test…"
    kèm đồng hồ giây để không tưởng là treo.
  - **Danh sách report bên trái** (mới nhất trước, tối đa 12): tên file + kind + dung
    lượng. Bấm một report để xem Markdown ở khung bên phải. Chưa có report thì khung
    ghi "Run a test or pick a report."

#### 3. Batch CSV

- Ô **textarea** dán CSV, mỗi dòng `from_address,to_address,amount`. Dòng bắt đầu
  bằng `#` là chú thích.
- Khi gõ, panel tự parse và báo trạng thái bên cạnh nút: "No rows yet", "N row(s)
  ready", hoặc "N ready · M need fixing".
- Nếu có dòng lỗi: hộp đỏ **Invalid rows (M)** liệt kê từng dòng `line X: lý do — nội
  dung`, và nút **Submit batch** bị **khoá** cho tới khi sửa hết.
- Nút **Submit batch** — gửi `POST /transfers/batch`. Backend screen từng dòng và áp
  dụng **all-or-nothing** (100 dòng tối đa, không ghi một nửa).
- **RESULT** — tóm tắt "N applied · M rejected · K submitted" + bảng chi tiết:
  Status, From, To, Amount ETH, Tx, Error.

#### 4. Wallet fixture

- Badge **Attaches to** — scenario đang chọn (wallet fixture gắn vào scenario đó).
- Ô **Address** (`0x…`), **Label** (tuỳ chọn), **Risk score** (0–100), **Status**
  (`active` / `under_review` / `suspended` / `frozen`).
- Nút **Create** — tạo ví với các giá trị trên; **Update** — cập nhật ví đã có;
  **Delete** — xoá ví.
- Sau thao tác, thẻ kết quả hiện badge Created/Updated/Deleted, địa chỉ, label, risk,
  status. Với ví chưa xoá có thêm nút **Load into scan** — đẩy địa chỉ sang ô Manual
  scan để quét ngay.
- Xoá bị chặn khi ví còn giao dịch (thông báo lỗi hướng dẫn reset scenario thay vì
  xoá ví).

#### Stress Console (`/stress`, ghim trong sidebar Test)

Trang riêng cho traffic đối kháng và độ chính xác detector:

- **Traffic Injection Control** — badge trạng thái Running/Idle, phụ đề "Adversarial
  load // detector accuracy telemetry"; các ô **Tx rate**, **Duration (s)**, **Case
  mix** (Mixed / Threats / Normal); ba nút **Start** (bắt đầu bơm tải), **Stop**
  (dừng), **Refresh** (cập nhật tay). Có thêm nút **Inject on-chain TX** để đẩy một
  giao dịch thật lên Anvil.
- **6 ô telemetry:** Injected, Detected, Blocked, True +, Accuracy, Uptime; dòng phụ
  hiện Mix và "Poll: 5s" (trang tự làm mới mỗi 5 giây).
- **SEED ACCOUNTS:** Address, Type, Risk, Balance, Txs.
- **INJECTED EVENTS:** Tx, Case, Risk, … (các sự kiện vừa bơm).

### Drill-down: `/insights/*`

Bấm một địa chỉ ví ở bất kỳ bảng nào để mở **Wallet intelligence**
(`/insights/wallet/<addr>`): KPI Net flow, Total in, Total out, Transactions,
Detections; các tab **Overview / Transactions / Network / Deep scan**; nút **Run scan**,
**Block**, **Escalate**. Bấm một tx trong Case Queue để mở **Case drill-down**
(`/insights/case/<tx hash>`): TRANSACTION OVERVIEW, CASE, **ANALYST ACTIONS** (chọn
Approve / Reject / Escalate + ghi chú rồi **Apply action**), CASE TIMELINE. Policy có
trang riêng `/insights/policy/<id>` (POLICY, SUMMARY, CONTROL SWITCHES).

---

## Demo fixture + evidence

Workspace **Test** là fixture manager cho test/demo (không phải ví production): chọn
scenario, seed/reset, CRUD ví, chạy **accuracy evaluation** và **load test** ngay trên
UI rồi xem report Markdown, và liệt kê các report cũ. Scenario JSON nằm trong
`scenarios/`. Report ghi vào `REPORT_DIR` (mặc định `/data/reports` trong container,
cùng chỗ với CLI), nên chạy UI hay CLI đều ra cùng một loại file.
Mọi ghi chú demo/synthetic được giữ ở README, không hiển thị trên giao diện.

`scripts/demo.sh` và `scripts/e2e_web.sh` không đăng nhập: chúng gọi qua gateway
`:3000`, tầng axum tự dùng service identity. Không còn credential demo nào trong
repo hay trong UI.

Một số surface được gom thành tab bên trong tính năng chủ; URL vẫn là `?feature=<id>`
nên link cũ mở đúng panel:

| Tab | Nằm trong | `?feature` |
| --- | --- | --- |
| Case Queue | Alert Queue | 5 |
| Notifications | Alert Queue | 6 |
| Batch Upload | Scan | 9 |
| Reporting | Evidence / Audit | 10 |
| Feature Store | Model Registry | 11 |
| Organizations | Settings | 13 |
| API Access | Diagnostics | 14 |
| SLO | Pipeline Ops | 17 |
| Entity & Sanctions | Data Integrity | 23 |

Host cũng render đúng panel của nó: mở `?feature=4` ra Alert Queue, không nhảy sang
tab con. Hai workspace gom các mục theo mục đích: **Quan sát** để theo dõi vận hành,
**Test** (Scan + Batch + Lab + Stress) để kiểm thử bằng tay. Cùng một `?feature=<id>`
URL, workspace suy ra từ id, nên bookmark không bao giờ trỏ sang tab không có trên
màn hình.

Mọi request đi qua gateway axum. Read (`GET`) được retry một lần; mutation
(`POST/PATCH/DELETE`) không retry để tránh chạy trùng load test. Timeout theo từng
loại: lab 180s, assistant 60s, còn lại 30s. Poll dashboard chia hai nhịp: 4 endpoint
lõi mỗi 2s, các endpoint phụ mỗi 20s, nên endpoint chậm không giữ trang ở trạng thái
loading.

Hai năng lực **không có** được báo cáo thành gap đo được, không phải feature. Panel
`Entity & Sanctions` (`?feature=23`) đọc `GET /ops/system/coverage`: nó đếm
wallet có owner label (hiện chỉ là label do seed sinh) và đếm blacklist row theo
source (hiện chỉ là fixture), kèm `production_ready: false` và `feed.configured: false`.
Không có lời gọi OFAC/EU/UN nào trong code.

Ingestion lag được đo riêng khỏi scan latency, ở `GET /ops/system/ingestion-lag`:
cursor là checkpoint của ingester (`/data/anvil_last_block.txt`), so với chain head
lấy từ RPC. Row fixture (block 18.000.000+) bị loại khỏi phép đo, nên không thể
báo "caught up" giả. Report load test có mục **Ingestion** riêng với cả lag và
processing latency.

Một lệnh demo synthetic (reset → seed → scan → evidence):

```bash
SKIP_UP=1 ./scripts/demo.sh
# hoặc đổi scenario/ví:
SCENARIO=mixer-gateway WALLET=0x5200000000000000000000000000000000000001 \
  SKIP_UP=1 ./scripts/demo.sh
```

Eval và load test chạy được từ workspace Test, hoặc CLI như cũ (`--output-dir docs/reports`):

```bash
PYTHONPATH=backend:. python scripts/eval_engine.py --scenario structuring-ring
PYTHONPATH=backend:. python scripts/load_engine.py --wallets 10000 --tx-per-wallet 10 --cleanup
```

Benchmark hành vi (trung thực hơn eval fixture: pool địa chỉ tách rời, chia theo seed):

```bash
backend/.venv_verify/bin/python ai/behaviour_benchmark.py
# --with-db để tính cả cờ blacklist từ DB
```

Gọi API trực tiếp (giới hạn cứng để không biến API thành máy sinh tải):

```bash
curl -X POST http://localhost:3000/api/ops/lab/eval -H 'Content-Type: application/json' -d '{}'
curl -X POST http://localhost:3000/api/ops/lab/load -H 'Content-Type: application/json' \
  -d '{"wallets":2000,"tx_per_wallet":5,"scan_sample":20,"cleanup":true}'
curl http://localhost:3000/api/ops/lab/reports
```

Export evidence trên UI tải JSON; kiểm tra độc lập bằng:

```bash
python scripts/verify_export.py evidence.json
```

Các biến quan trọng:

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `AUTH_DISABLED` | `false` | Chỉ được `true` ở `ENVIRONMENT=dev/local/test`; production sẽ từ chối khởi động |
| `JWT_SECRET_KEY` | (bắt buộc) | Không còn fallback hardcode |
| `ENABLE_BOOTSTRAP_ADMIN` | `false` | Chỉ bật khi cần tạo admin đầu tiên |
| `ML_SCORING_MODE` | `shadow` | `shadow`: ML chỉ hiển thị, không tác động score/chặn |
| `WALLET_HISTORY_RETENTION_DAYS` | `1825` | Lưu assessment 5 năm; không xoá cứng mặc định |
| `AUDIT_SIGNING_KEY` | (tuỳ chọn) | Bật HMAC-SHA256 cho audit/export evidence |
| `ALLOW_EXTERNAL_LLM` | `0` | Chỉ khi `1` mới cho phép gọi Cloudflare; mặc định offline hoàn toàn |
| `RETRAIN_MIN_LABELS` | `5` | Số nhãn analyst chờ tối thiểu trước khi worker retrain model |

---

## Vòng analyst label → retrain → promote

Nhãn analyst (fraud/safe) không tự sửa model. Một worker nền đọc bảng
`feedback_labels`:

1. Analyst ghi nhãn qua `POST /feedback/decision` (idempotent theo ví+nhãn, actor lấy
   từ token, ghi một dòng audit) hoặc form feedback cũ.
2. Worker chỉ retrain khi có **≥ `RETRAIN_MIN_LABELS`** nhãn chưa dùng (mặc định 5), nên
   một nhãn lẻ không làm model nhảy loạn.
3. Retrain train trên **archetype hành vi + các dòng feedback**, dùng đúng extractor
   của scanner, chia seed train/eval rời nhau.
4. **Gate trước khi promote:** chỉ phục vụ model mới khi AUC ≥ 0,85 **và**
   false-positive ≤ 0,02 tại operating point. Fail → model cũ tiếp tục phục vụ.
5. Promote ghi thư mục version phẳng + đổi symlink `ai/current` atomically; nếu commit
   registry lỗi thì khôi phục model cũ. Nhãn chỉ được đánh dấu `used_for_training`
   sau khi promote thành công.
6. Metrics của model mới luôn có `benchmark_validation`, nên model đã promote vẫn đủ
   điều kiện ra quyết định thay vì âm thầm rơi về advisory.

Endpoint liên quan: `POST /feedback/decision`, `GET /feedback/labels`,
`POST /ops/model/retrain` (chỉ admin).

---

## Tính năng & API chính

### Screening chuyển tiền (fail-closed)

`POST /send`, `POST /send-with-warning`, `POST /transfer/protected`,
`POST /transfers/batch` dùng **cùng một** `screen_verdict()`:

- Blacklist → 403 (cả 4 endpoint).
- Alert risk ≥ 80, cached risk ≥ 80, account frozen/suspended → 403.
- Alert risk lấy **cao nhất trong lịch sử**, không phải bản ghi mới nhất: bản ghi
  "blocked attempt" ghi `risk_score=null` sẽ che mất rủi ro thật nếu đọc theo thời gian.
- 50–80 → yêu cầu xác nhận (warning system); `/send` không có bước xác nhận nên từ chối.
- Không đủ số dư → 400.
- **DB/AI lỗi khi đọc risk → 503, không ghi giao dịch.** Không còn fallback risk 0.
- `/transfers/batch` giới hạn 100 mục, kiểm tra toàn bộ trước, không ghi một nửa.

### Wallet intelligence

- `GET /wallets/{addr}/risk`, `POST /wallets/{addr}/scan` (cache 10 phút),
  `GET /wallets/{addr}/risk/history`.
- `GET /wallets/{addr}/network?depth=1..3` — BFS, cluster/cycle/hub/bridge/pass-through.
- Quét được **mọi địa chỉ**, kể cả ví chưa có trong ledger: scan tự tạo wallet
  (`wallet_created`), risk trả `never_scanned` thay vì 404.
- `assessment_score` là kết quả lần quét này; `headline_score` là điểm sàng lọc =
  `max(assessment, intel)`. `score_retained`/`score_source` cho biết điểm cao hơn
  đến từ blacklist / scenario seed / import / analyst override, nên quét lại một ví
  yên tĩnh không xoá mức rủi ro thường trực.
- Model trả `ml_probability`, `ml_threshold`, `ml_direction`, `ml_decision_eligible`.
  Confidence là **margin quanh threshold**, không phải "độ tin ví sạch".
- ML chỉ tham gia quyết định khi `ML_SCORING_MODE=live` **và** validation non-leak đạt
  ngưỡng; mặc định `shadow` nên điểm đến từ **rules + graph**, ML là cố vấn.
- Payload scan trả `decision_basis` (`score_source`, `ml_decision_eligible`,
  `ml_advisory`, `signals_detected`, `notes`) và console hiện badge **DECIDED BY**
  (rules + graph / rules + graph + ML / no signal) để không ai phải đoán lớp nào ra điểm.
- Vì sao ML chưa đủ điều kiện: dataset synthetic có nhãn và 13 cột leak cùng một
  tín hiệu ẩn; 30 cột sạch chỉ đạt AUC ~0.5. Đo lại bằng
  `ai/behaviour_benchmark.py`: cùng pipeline trên dữ liệu gắn nhãn **hành vi** đạt
  AUC ~0.95+ cho cả rules+graph và ML, xác nhận vấn đề nằm ở dataset chứ không ở code.
- Detector đã sửa: structuring theo cùng người nhận + cửa sổ trượt, cycle so giá trị,
  honeypot chuẩn hoá wei/ETH, wallet age 0 không bị đổi thành 365, chain hopping theo
  giá trị/thời gian, mixer lấy DB category trước.

### Audit & bằng chứng

- `audit_logs` có `seq`, `prev_hash`, `hash`, `actor_id`, `actor_role`, `signature`.
- Mỗi bản ghi hash = SHA256(`prev_hash | seq | canonical_payload`); signature HMAC nếu
  có `AUDIT_SIGNING_KEY`.
- Trigger PostgreSQL chặn `UPDATE`/`DELETE` trên `audit_logs` (append-only).
- `GET /ops/system/audit/verify` kiểm tra toàn chuỗi, trả `valid`, `checked`,
  `first_broken_seq`, `head_hash`.
- Actor lấy từ JWT, không lấy từ payload. Policy update ghi `old → new`.
- `GET /ops/compliance/reporting/export` trả evidence JSON/CSV: từng dòng case,
  `row_hash`, `file_hash`, `signature`, `chain_head`, disclaimer synthetic.
- Diagnostics là DB-backed; `DELETE` chỉ archive, không xoá cứng.

### Case management (4-eyes)

- `CONFIRM_FRAUD` tạo yêu cầu `REQUESTED`, **không** đổi trạng thái ngay.
- Người thứ hai (`POST /cases/{tx_hash}/approve`) phải khác người yêu cầu; trùng →
  403. Đủ 2 người → `FRAUD`, ghi 2 audit event.
- `DISMISS` / `ESCALATE` vẫn một bước.

### STR filing template

- `GET /ops/compliance/reporting/str?tx_hash=<hex>` (auth bắt buộc) trả JSON template
  báo cáo giao dịch đáng ngờ: `reporter`, `subject` (tx_hash, 2 địa chỉ, giá trị
  ETH, risk score, case status), `suspicious_activity` (lý do flag, blacklist
  category của 2 địa chỉ, alert 7 ngày ≤ 20 bản), `narrative` bản nháp tiếng Anh,
  `evidence` (`subject_row_hash`, `audit_chain`), `file_hash` + HMAC `signature`.
- Template tham chiếu (`STR-DRAFT-1`), **không phải văn bản nộp cơ quan**: narrative
  để analyst hoàn thiện, payload có `not_legal_advice: true` và disclaimer synthetic.

---

## Bảo mật & quyền riêng tư — trạng thái thật

| Điểm | Trạng thái |
|---|---|
| Auth | JWT bắt buộc; `require_auth` 401, `require_admin` 403; không còn system-admin fallback |
| JWT secret | Bắt buộc từ env; không fallback |
| `/auth/users` | Chỉ admin |
| Org scope | Từ JWT; header `X-Org-Id` chỉ được dùng nếu khớp org hoặc user là admin |
| ML scoring path | 0 egress: `analyze_wallet` dùng local insight, không gọi LLM |
| Assistant chat | Rule-based local by default. External LLM is disabled even when Cloudflare credentials exist; `ALLOW_EXTERNAL_LLM=1` is required to send question/context off-host, and then the deployment is no longer air-gapped |
| Audit | Append-only + hash chain + verify |
| Retention | 5 năm mặc định, prune có audit, không xoá cứng |

Đây là mức "demo hardened", chưa phải chứng nhận enterprise: chưa có 2FA, chưa có
SSO, chưa có key rotation tự động.

### Endpoint đọc vẫn không yêu cầu token (đã biết)

Để dashboard mở được trước khi đăng nhập, các endpoint **đọc** sau trả 200 khi
gọi ẩn danh và không ghi dữ liệu: `/statistics/dashboard`, `/statistics/flow`,
`/alerts/recent`, `/alerts/latest`, `/blocked-transfers`,
`/transactions/{addr}`, `/wallet/{addr}/balance`, `/wallet/{addr}/transactions`,
`/user/{addr}/history`, `/analyze/{addr}`, `/assistant/chat`, `/feedback/stats`,
và các nhóm `/ops/*/reporting|security|slo|case-summary|notifications|audit-*`.

Những đường này lộ số liệu tổng quan và lịch sử ví, không phải mã thông báo nào.
Mọi endpoint **ghi/chặn/quản trị** đều yêu cầu token (401/403). Nếu muốn đóng luôn
phần đọc, đổi `optional_auth` → `require_auth` cho các route trên; đây là lựa chọn có
ý thức, không phải sót.

---

## Kiểm thử & tái lập

```bash
# Model: đo lại artifact và so với model card
PYTHONPATH=backend:. backend/.venv_verify/bin/python scripts/verify_model.py

# AI tests (không cần Postgres)
backend/.venv_verify/bin/python -m pytest ai/tests -q

# Backend tests (cần PostgreSQL) — dùng DB dùng một lần, không trỏ vào demo DB
PYTHONPATH=.:.. backend/.venv_verify/bin/python -m pytest backend/tests -q

# Repo + docs truth checks
backend/.venv_verify/bin/python -m pytest tests -q

# Rust: console + server + gateway
(cd web && cargo test)
(cd api/gateway && cargo test)

# E2E route/proxy (container đang chạy), và chặn Next.js/React quay lại
scripts/e2e_web.sh
scripts/check_no_nextjs.sh
```

`scripts/verify_model.py` fail nếu artifact lệch model card, nếu AUC non-leak vượt
0,55, hoặc nếu số dòng/nhãn thay đổi.

---

## Hạn chế đã biết (không giấu)

| Hạn chế | Hệ quả |
|---|---|
| Dataset synthetic, nhãn do generator tạo | Không đo được năng lực AML thật; không dùng cho production |
| 13/43 cột là leak của nhãn | AUC 0,87 không phải năng lực mô hình; non-leak chỉ 0,48 |
| Base rate thấp ngoài đời | Với prevalence 0,1–1%, PPV rơi rất mạnh; cần threshold + review người |
| Chỉ ETH/BSC/Anvil | Không phải đa chuỗi như vendor lớn |
| Heuristic có false positive | Payroll, dust, arbitrage có thể bị gắn cờ; cần tuning theo dữ liệu thật |
| **Không có entity attribution** | `entity_type` mặc định Unknown; không nhận diện chủ sở hữu ví (cần nguồn dữ liệu được cấp phép) |
| **Không có sanctions ingestion** | Không đồng bộ OFAC/EU/UN; blacklist chỉ là fixture demo — không dùng cho screening trừng phạt |
| Chat LLM tuỳ chọn | Bật Cloudflare cần thêm `ALLOW_EXTERNAL_LLM=1`; khi đó dữ liệu rời host |
| Monolith, một container | Không scale ngang; phù hợp PoC |
| Chưa có dữ liệu mainnet | Muốn thành AML thật cần nguồn dữ liệu được cấp phép + validation độc lập |

---

## Cấu trúc

```
ai/                  engine, feature extractor, training, model card, tests
api/                 Rust gateway + event-service
backend/             FastAPI app, auth, case, audit, reporting, tests
web/                 Rust + Leptos console, axum server, service identity proxy
scripts/             injector, verify_model.py, backfill
tests/               repo integrity + docs truth
docs/                wallet intelligence, decisions
docker-compose.yml   local stack (gateway, web, backend, postgres, anvil)
```

---

## Tài liệu

- Model card: [`ai/model_card.md`](ai/model_card.md)
- Baseline đo được: [`ai/reports/baseline.json`](ai/reports/baseline.json)
- Wallet intelligence: [`docs/wallet-intelligence.md`](docs/wallet-intelligence.md)
- Quyết định kiến trúc: [`docs/decisions/`](docs/decisions/)

---

## Giấy phép & vị trí

PoC nội bộ, dùng cho học tập/đánh giá. Không phải dịch vụ tài chính, không phải lời
khuyên đầu tư, không thay thế quy trình KYC/AML của tổ chức.

### Chrome dùng chung cho mọi route

Dashboard, Test (`/lab`) và Stress console là ba route nhưng cùng một sản phẩm. Shell
(sidebar, mobile top bar, assistant dock) nằm trong `components/shell.rs` và cả
ba route đều mount nó, nên nút Lab ở đáy sidebar và cụm Live / chain / Refresh
không biến mất khi bạn mở Lab hay Stress. Trên Lab, chính nút Lab chuyển sang màu
accent để chỉ ra đang đứng ở đâu.

`/health` trên FastAPI là alias của `/` để healthcheck của container, load
balancer và orchestrator không còn 404 mỗi 30 giây; web tier giữ `/healthz` riêng.
