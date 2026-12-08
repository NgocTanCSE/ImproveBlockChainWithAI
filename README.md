# Blockchain AI Sentinel

Một **wallet risk engine chạy local bằng Docker** — scan → detect → cluster → wallet
analysis, cộng thêm **evidence layer** biến phát hiện thành bằng chứng kiểm chứng được
(audit hash chain, signature, export + STR draft). Giao diện admin chỉ là surface mỏng;
CRUD ví trong `/lab` chỉ là fixture cho test độ chính xác, load/endurance và demo.
Đây là **PoC / synthetic benchmark**, **không phải sản phẩm KYT/AML** production và
không xử lý giao dịch thật (xem ADR-003).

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

Một lỗi số liệu nữa được tìm thấy khi đo lại: `ai/model_metrics.json` cũ ghi
accuracy 0,9177 nhưng lại lưu threshold 0,44. Ở threshold 0,44, accuracy thật là
**0,9113**; 0,9177 chỉ đúng nếu threshold là 0,50. File metrics đã được sinh lại từ
artifact thật và mọi con số giờ khớp confusion matrix.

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

Nếu cần gọi API trực tiếp (debug, script), dùng Basic/token flow của FastAPI:

```bash
TOKEN=$(curl -sS -X POST http://localhost:8000/auth/login \
  -d 'username=sentinel_service&password=<SERVICE_PASSWORD>' \
  | python -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/statistics/dashboard?chain=ethereum
```

Đăng ký công khai (`POST /auth/register`) luôn tạo role `user`; không có cách nào tự
nâng quyền qua payload.

### Demo fixture + evidence

`/lab` là fixture manager cho test/demo (không phải ví production): chọn scenario,
seed/reset, CRUD ví, chạy **accuracy evaluation** và **load test** ngay trên UI rồi
xem report Markdown, và liệt kê các report cũ. Scenario JSON nằm trong `scenarios/`.
Report ghi vào `REPORT_DIR` (mặc định `/data/reports` trong container, cùng chỗ với
CLI), nên chạy UI hay CLI đều ra cùng một loại file.
Mọi ghi chú demo/synthetic được giữ ở README, không hiển thị trên giao diện.

`scripts/demo.sh` và `scripts/e2e_web.sh` không đăng nhập: chúng gọi qua gateway
`:3000`, tầng axum tự dùng service identity. Không còn credential demo nào trong
repo hay trong UI.

Các surface cũ vẫn còn route, nhưng sidebar chỉ còn 12 mục. Những cái trùng chủ đề
được gom thành tab bên trong tính năng chủ, URL vẫn là `?feature=<id>` nên link cũ
mở đúng panel:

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
tab con. Các surface này dùng fixture local, không phải dữ liệu production; UI không
còn banner demo. Lab là route riêng (`/lab`) nên được ghim thành nút dưới cùng
sidebar thay vì nằm trong danh sách nhóm.

Mọi request đi qua gateway axum. Read (`GET`) được retry một lần; mutation
(`POST/PATCH/DELETE`) không retry để tránh chạy trùng load test. Timeout theo từng
loại: lab 180s, assistant 60s, còn lại 30s. Poll dashboard chia hai nhịp: 4 endpoint
lõi mỗi 2s, 22 endpoint phụ mỗi 20s, nên endpoint chậm không giữ trang ở trạng thái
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

Eval và load test chạy được từ Lab UI, hoặc CLI như cũ (`--output-dir docs/reports`):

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
  tín hiệu ẩn; 30 cột sạch chỉ đạt AUC 0.519 (ngẫu nhiên = 0.5). Đo lại bằng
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

# Backend tests (cần PostgreSQL)
DATABASE_URL=postgresql://blockchain:blockchain_main@localhost:5432/blockchain_main \
AUTH_DISABLED=false JWT_SECRET_KEY=test-only ENVIRONMENT=test \
  backend/.venv_verify/bin/python -m pytest backend/tests -q

# Repo + docs truth checks
backend/.venv_verify/bin/python -m pytest tests -q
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

Dashboard, Lab và Stress console là ba route nhưng cùng một sản phẩm. Shell
(sidebar, mobile top bar, assistant dock) nằm trong `components/shell.rs` và cả
ba route đều mount nó, nên nút Lab ở đáy sidebar và cụm Live / chain / Refresh
không biến mất khi bạn mở Lab hay Stress. Trên Lab, chính nút Lab chuyển sang màu
accent để chỉ ra đang đứng ở đâu.

`/health` trên FastAPI là alias của `/` để healthcheck của container, load
balancer và orchestrator không còn 404 mỗi 30 giây; web tier giữ `/healthz` riêng.
