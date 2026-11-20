# Wallet Intelligence v2

Trang `/insights/wallet/[address]` là công cụ điều tra ví: điểm rủi ro từ model thật, đồ thị luồng tiền nhiều hop, phân tích counterparty, deep scan và verdict có thể hành động.

## Kiến trúc

| Lớp | File | Vai trò |
|---|---|---|
| Backend router/service | `backend/app/wallet_intelligence.py` | risk scan, persistence, lịch sử, BFS graph, phân tích mạng |
| Engine | `ai/ai_engine.py` | heuristics + RandomForest + deep scan; scoring v2.1 |
| Feature extractor | `ai/feature_extractor.py` | chuẩn hoá `Decimal` / numpy / hex |
| Scanner nền | `backend/scanner.py` | ghi `RiskAssessment`, gate vận hành |
| Frontend | `frontend/src/components/wallet/*` | graph, counterparty mix, deep scan, verdict, transactions |
| Trang | `frontend/src/app/insights/wallet/[address]/page.tsx` | orchestration + auto-scan + tabs |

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

```
model_score   = engine.total_score
stored_score  = wallets.risk_score
headline      = max(model_score, stored_score)
score_delta   = stored_score - model_score
|delta| > 20  → badge DATA DIVERGENCE
```

`recommended_action` tính server-side: blacklist hoặc headline HIGH/CRITICAL → `BLOCK_WALLET`; MEDIUM → `ESCALATE`; LOW → `MONITOR`.

Scoring v2.1 trong `ai/ai_engine.py`:

- Heuristic: mixer 95, scam 85, structuring 78, wash trading 72; cộng 5 nếu ≥2 tín hiệu (cap 99).
- ML available: `max(0.55*ML + 0.45*heuristic, 0.9*ML nếu ML ≥ 60, heuristic)`.
- Blacklist override 99.
- `_num()` chuẩn hoá `Decimal`/numpy trước mọi detector; `ML confidence` có floor 0.35.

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

- **Workbench layout**: max-width 1440px, 14px grid gap, sentence-case section titles, no bracketed micro-labels. Wallet score, KPI row and tabs form a clear hierarchy; the global CRT scanline overlay is disabled on this page for legibility.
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
cd frontend
npx tsc --noEmit
npx next lint
npx jest --runInBand

# backend (unit, không cần DB)
cd backend
PYTHONPATH=.:.. .venv_verify/bin/python -m pytest tests/test_wallet_intelligence.py -q
```

Kiểm tra hợp đồng API:

```bash
curl -s "http://localhost:8000/wallets/<addr>/risk" | jq '.data | {headline_score,headline_level,model}'
curl -s -X POST "http://localhost:8000/wallets/<addr>/scan" -H 'content-type: application/json' -d '{"force":true}' | jq '.data | {risk_score,risk_level,model}'
curl -s "http://localhost:8000/wallets/<addr>/network?depth=2" | jq '.data.stats'
curl -s "http://localhost:8000/wallet/<addr>/transactions?limit=2" | jq '.data.transactions[0] | {direction,counterparty}'
```

## Hạn chế đã biết

- Artifact RandomForest train bằng scikit-learn 1.9.1, runtime 1.8.0 → `model_health.version_mismatch=true`; UI hiện badge **MODEL DRIFT**. Cần retrain bằng runtime hiện tại hoặc pin version.
- 490 địa chỉ blacklist và các entity rủi ro (Smurf Mule, Mixer Gateway, …) hiện **không có giao dịch** trong DB, nên không thể demo blacklist override bằng dữ liệu thật.
- Có một địa chỉ sai định dạng `0x5f4f...` (38 ký tự): graph gắn `invalid_address`, UI không tạo link điều hướng.
- Frontend bake vào Docker image: đổi UI phải `docker compose build app && docker compose up -d app`; backend/ai mount volume nên chỉ cần restart container.