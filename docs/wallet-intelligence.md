# Wallet Intelligence v2

Trang `/insights/wallet/[address]` là công cụ điều tra ví: điểm rủi ro từ model thật, đồ thị luồng tiền nhiều hop, phân tích counterparty, deep scan và verdict có thể hành động.

## Kiến trúc

| Lớp | File | Vai trò |
|---|---|---|
| Backend router/service | `backend/app/wallet_intelligence.py` | risk scan, persistence, lịch sử, BFS graph, phân tích mạng |
| Engine | `ai/ai_engine.py` | heuristics + RandomForest + deep scan; scoring v2.1 |
| Feature extractor | `ai/feature_extractor.py` | chuẩn hoá `Decimal` / numpy / hex |
| Scanner nền | `backend/scanner.py` | ghi `RiskAssessment`, gate vận hành |
| Frontend | `web/ui/src/components/wallet/*` | graph, counterparty mix, deep scan, verdict, transactions |
| Trang | `web/ui/src/pages/insights.rs` | orchestration + auto-scan + tabs |

## API (additive)

Tất cả route mới mount ở cả root và `/api`:

| Method | Path | Ghi chú |
|---|---|---|
| `GET` | `/wallets/{address}/risk` | assessment mới nhất; `status=never_scanned` nếu chưa có |
| `POST` | `/wallets/{address}/scan` | chạy engine, lưu assessment; cache 10 phút trừ khi `force=true` |
| `GET` | `/wallets/{address}/risk/history?limit=20` | timeline, giữ tối đa 50 bản/ví |
| `GET` | `/wallets/{address}/network?depth=2&limit_nodes=60&min_value_eth=0&direction=both&chain=ethereum` | BFS 1–3 hop + findings |

Các endpoint cũ được nâng cấp nhưng **giữ key cũ**:

- `GET /wallet/{address}/transactions`: thêm `direction=sent|received`, `counterparty`, `counterparty_label`, `counterparty_risk`.
- `GET /wallet/{address}/connections`: thêm `chain`, merge cùng địa chỉ (`direction=both`, in/out count + value), sort theo value.
- `GET /wallet/{address}/stats`: thêm `net_flow_eth` (`eth_balance` cũ vẫn là net flow, không phải số dư on-chain).
- `GET /analyze/{address}`: chạy engine thật (`persist=False`), vẫn trả các key cũ.

### Score policy

Hai con số khác nhau, không trộn:

```
assessment_score = engine.total_score          # lần quét này tìm thấy gì
assessment_level = band(assessment_score)
screening_score  = max(assessment_score, intel)  # điểm dùng để chặn giao dịch
intel            = blacklist / scenario seed / import / analyst override
                   (wallets.intel_risk_score, không bị scan ghi đè)

headline_score / headline_level = screening_score
score_retained                  = intel > assessment_score
score_source                    = "assessment" | "blacklist" | "scenario" | "imported"
retained_score                  = intel khi score_retained, ngược lại 0
```

Điểm do **chính lần quét trước** tạo ra bị thay thế hoàn toàn: quét lại một ví yên
tĩnh phải trả về điểm thấp thật. Chỉ **trí tuệ bên ngoài** (blacklist, scenario
seed, import, analyst override) được giữ lại cho sàng lọc chuyển khoản. Vì vậy
`wallets.risk_score` luôn là kết quả scan gần nhất, còn `wallets.intel_risk_score`
là mức rủi ro thường trực.

`recommended_action` tính server-side: blacklist hoặc headline HIGH/CRITICAL → `BLOCK_WALLET`; MEDIUM → `ESCALATE`; LOW → `MONITOR`. `suggested_actions` được nâng lên cùng mức với `recommended_action` để hai trường không bao giờ mâu thuẫn.

`POST /wallets/{address}/scan` tự tạo wallet cho địa chỉ chưa từng thấy (`wallet_created=true`) và ghi evidence event; `GET /wallets/{address}/risk` trả `status=never_scanned` thay vì 404.

Scoring trong `ai/ai_engine.py` (một thang 0–99):

- Heuristic từ agent: mixer 95, pass-through/gateway 85, structuring 85, fan-in participant 80,
  scam/honeypot 70, wash trading 72; cộng 5 nếu ≥2 tín hiệu (cap 99).
- Blacklist override 99.
- ML: chỉ nâng điểm khi `ML_SCORING_MODE=live` **và** validation non-leak đạt 0.7 **và**
  probability ≥ threshold; khi đó `total = max(heuristic, probability*100)`. Mặc định
  `shadow` nên ML chỉ hiển thị, không tham gia điểm/chặn.
- `_num()` chuẩn hoá `Decimal`/numpy trước mọi detector.
- Developer/analyst xem chi tiết typology trong `ai/graph_patterns.py`.

### Detector quan hệ (relational)

Scan một ví chỉ thấy các giao dịch chạm ví đó, nên các typology quan hệ vô hình nếu
chỉ nhìn hàng của chính ví. Pipeline nạp thêm **một hop lân cận** (`_load_neighbourhood`,
có giới hạn) và các detector thuần trong `ai/graph_patterns.py` đánh giá:

- `fan_in_structuring` — nhiều sender khác nhau trả số tiền gần bằng nhau cho một ví
  trong cửa sổ ngắn (smurf tập trung). Payroll fan-out không khớp.
- `smurf_participants` — các sender trong vòng fan-in đó, để cả smurf bị đánh dấu chứ
  không chỉ hub.
- `pass_through` — nhiều sender vào, một lượng lớn chuyển ra (mixer/gateway).
- `value_preserving_cycles` — vòng có giá trị gần như không đổi (wash trading); hoàn tiền
  hay layering đổi giá trị từng hop nên không khớp.
- `layering_hops` — ví nhận từ hub đã bị cờ và chuyển tiếp trong vòng một giờ (một hop,
  không lan vô hạn).

`ai/deep_scan_service.py` dùng cùng detector nên "cycle" trên trang ví nghĩa là vòng
wash thật, và `trace_back` trả ETH chứ không phải wei thô.

### Nguồn điểm & benchmark hành vi

Mỗi scan trả `decision_basis`:

```
score_source          = "rules_graph_ml" | "rules_graph" | "no_signal"
ml_decision_eligible  = ML có được tham gia quyết định không
ml_advisory           = model có sẵn nhưng chỉ để tham khảo
signals_detected      = các agent đã vượt ngưỡng
notes                 = lý do ML bị loại (ví dụ non_leak_auc dưới 0.7)
```

Console hiển thị badge **DECIDED BY**. Đây là "C": ML là cố vấn, rules + graph
là căn cứ quyết định, và điều đó hiện rõ trong sản phẩm chứ không chỉ trong tài liệu.

"B" là `ai/behaviour_benchmark.py`: dataset sinh từ archetype hành vi, **pool địa chỉ
tách rời** giữa các case và **chia theo seed** (train/eval không giao nhau), nhãn lấy
từ ground truth của archetype. Kết quả (100 seed train / 50 seed eval, 1258 ví eval):

| Tầng | AUC | CI 95% |
|---|---:|---|
| ML trên feature giao dịch (case) | 0.984 | 0.972–0.993 |
| Rules + graph (case) | 0.948 | 0.932–0.966 |

Theo archetype (flag rate = recall nếu threat, false-positive nếu clean):

| Archetype | Loại | Rules+graph | ML |
|---|---|---:|---:|
| normal / normal_flow | clean | 0.0 | 0.46–0.48 |
| structuring / smurf_repeat / tumbling / wash_cycle | behaviour | 1.0 | 1.0 |
| blacklisted | table (cần DB) | 0.62 | 0.96 |
| round_number | weak | 0.76 | 1.0 |

Đọc bảng này cho đúng:

- Với `behaviour`, rules + graph đạt 1.0 — đây là kết quả thật, không phải nhãn seed.
- ML bắt nhầm ~46–48% ví sạch: AUC cao nhưng calibration kém, nên **không** dùng ML
  để chặn. Đó là lý do C.
- `blacklisted` phụ thuộc bảng blacklist; chạy không có DB thì tất nhiên bắt 0.
- `round_number` (một giao dịch lớn duy nhất) **không phải** bằng chứng rửa tiền. ML
  bắt 1.0 ở đây vì nó ghi nhớ độ lớn trong vector, không phải vì hiểu nghiệp vụ.

Dataset cũ (`transaction_dataset.csv`) không thể dùng cho gate live: 30 cột sạch
AUC 0.519 so với 0.506 khi đảo nhãn. Muốn ML thực sự đủ điều kiện thì cần nhãn vận
hành thật (`feedback_labels`) hoặc dataset hành vi tách pool như benchmark này.

### Sink / burn address

`0x000...000` và `0x000...dead` nhận giao dịch rất nhiều theo thiết kế. Chúng **không được chấm điểm** (tránh false HIGH) và **không được persist**; API trả `sink_address=true`, score 0, action MONITOR. Trong graph chúng vẫn là node `is_sink=true` và có toggle ẩn.

## Rollout an toàn

Scanner có 2 gate (mặc định **tắt** để tránh flood sau khi điểm số nhảy):

```bash
SCANNER_WRITE_ENABLED=false  # true: ghi alert/assessment + đổi status
AUTO_STATUS_ENABLED=false    # true: auto freeze/suspend/under_review
```

Quy trình: chạy `--dry-run` → xem phân bố → backup DB → chạy `--apply` → chỉ khi đó mới
bật `SCANNER_WRITE_ENABLED=true` (và `AUTO_STATUS_ENABLED=true` nếu muốn tự động đổi trạng thái).
Khi tắt, scanner vẫn chạy và log điểm nhưng không ghi DB, không đổi trạng thái.

Backfill (dry-run mặc định, không ghi DB):

```bash
docker exec -it blockchain-ai python /app/scripts/backfill_wallet_scores.py --dry-run --limit 100
docker exec -it blockchain-ai python /app/scripts/backfill_wallet_scores.py --apply --limit 100
```

Tùy chọn: `--min-tx`, `--address`, `--chain`, `--top`. Script dùng đúng `scan_wallet` + `persist_scan_result` của API nên score/lịch sử nhất quán với UI. Nên backup DB trước `--apply`; 24 ví mẫu sau fix cho 19 HIGH + 1 CRITICAL nên đây là bước bắt buộc.

## UI

- **Workbench layout**: nền sáng 60% / ink 30% / cam 10%, card bo lớn, shadow mềm, motion mạnh (stagger + lift). Wallet score, KPI row and tabs form a clear hierarchy.
- **Transactions**: filter in/out/flagged, search, link counterparty đúng, risk badge, mở case nếu flagged.
- **Flow Graph**: SVG thuần, zoom/pan/FIT, tooltip, keyboard, depth 1–3, min value, hide sinks, risky only; tìm findings (cluster/cycle/hub/bridge/pass-through) và highlight.
- **Counterparty Mix**: tổng vào/ra/net, top-1/top-5 share, HHI, risk exposure, composition, top in/out, bảng sort/filter/search/phân trang.
- **AI Deep Scan**: radar lấy trực tiếp từ agent confidence / ML score và graph thật (risky-node share, cycles, hubs, bridges, pass-through, blacklisted); card model/ML; cycles + trace-back; lịch sử assessment.
- **Neural Verdict**: banner, ranked factors (HEURISTIC/ML/NETWORK/STORED/BLACKLIST), narrative tiếng Anh, action MONITOR/ESCALATE/BLOCK có confirm.
- **Raw Chain Data**: snapshot thật từ DB API (balance, stats, risk, network, transactions). Không có external RPC trong project.

Hành động ESCALATE/BLOCK gọi `PUT /wallet/{address}/status` (`under_review` / `frozen`) nên có AuditLog + alert. Endpoint scan **không** tự đổi account status.

## Kiểm thử

```bash
# frontend
cd web
cargo test -p ui
cd ui && trunk build --release --dist ../dist

# backend (unit, không cần DB)
cd backend
PYTHONPATH=.:.. .venv_verify/bin/python -m pytest tests/test_wallet_intelligence.py -q
```

Kiểm tra hợp đồng API (chỉ cổng 3000 được expose; web tier gắn service token):

```bash
curl -s "http://localhost:3000/api/wallets/<addr>/risk" | jq '.data | {headline_score,headline_level,model}'
curl -s -X POST "http://localhost:3000/api/wallets/<addr>/scan" -H 'content-type: application/json' -d '{"force":true}' | jq '.data | {risk_score,risk_level,model}'
curl -s "http://localhost:3000/api/wallets/<addr>/network?depth=2" | jq '.data.stats'
curl -s "http://localhost:3000/api/wallet/<addr>/transactions?limit=2" | jq '.data.transactions[0] | {direction,counterparty}'
```

## Hạn chế đã biết

- Artifact RandomForest và runtime đều là scikit-learn 1.9.1 → `model_health.version_mismatch=false`. Vấn đề còn lại là **giá trị**: model train trên dataset tổng hợp, `non_leak_auc=0.4792` dưới ngưỡng 0.7, nên `ml_decision_eligible=false` và ML **không** tham gia quyết định (shadow). Điểm đến từ heuristic + graph.
- 490 địa chỉ blacklist và các entity rủi ro (Smurf Mule, Mixer Gateway, …) hiện **không có giao dịch** trong DB mặc định, nên muốn thấy blacklist override phải nạp scenario (`/ops/lab/scenarios/mixer-gateway/load`) hoặc seed blacklist.
- Có một địa chỉ sai định dạng `0x5f4f...` (38 ký tự): graph gắn `invalid_address`, UI không tạo link điều hướng.
- Frontend bake vào Docker image: đổi UI phải `docker compose up --build` (compose dựng lại image); backend/ai mount volume nên chỉ cần restart container.