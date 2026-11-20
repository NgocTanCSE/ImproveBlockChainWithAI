# Tasks: Wallet Intelligence v2

Nguồn kế hoạch: `/home/ngoctan/.opencode/plan/wallet-intelligence-v2.md`.

## P0 — Bug nền

- [x] `_num()` xử lý `Decimal` / numpy / string trong AI engine.
- [x] `_normalize_value()` xử lý `Decimal` trong feature extractor.
- [x] Fix structuring + honeypot (không còn bị `isinstance` loại bỏ).
- [x] Fix insight `ml_score * 100` (không còn 3069%).
- [x] `suggested_actions` luôn có giá trị (MONITOR mặc định).
- [x] `_check_blacklist` lọc `is_active`.
- [x] Mixer check dùng DB category (mixer/tornado), fallback hardcode.
- [x] Aggregate v2.1: 55/45 + ML standalone, weights 95/85/78/72.
- [x] ML confidence floor 0.35, `ml_probability`/`ml_threshold` trả về.
- [x] `model_health()` + capture `InconsistentVersionWarning`.
- [x] `_fetch_transactions` lấy cả in + out, 500 tx, lower-case, float.
- [x] `/wallet/{addr}/transactions` thêm direction/counterparty/label/risk.
- [x] `/wallet/{addr}/connections` merge + chain filter.
- [x] `/wallet/{addr}/stats` thêm `net_flow_eth`.
- [x] Risk bands thống nhất 90/70/50.

## P1 — Risk API + persistence

- [x] `wallet_intelligence.py` với `GET /risk`, `POST /scan`, `GET /risk/history`.
- [x] Lưu `RiskAssessment`, trim 50 bản/ví.
- [x] Cache TTL 10 phút + lock theo address.
- [x] `wallet.risk_score = max(old, new)`, không tự đổi account status.
- [x] Scanner persist assessment + `SCANNER_WRITE_ENABLED` / `AUTO_STATUS_ENABLED` (mặc định tắt, compose set false).
- [x] Sink/burn address không chấm điểm (tránh false HIGH).

## P2 — Network API

- [x] BFS 1–3 hop, direction both/in/out, chain filter, node cap, row cap.
- [x] Edge aggregation (count/value/first/last/flagged).
- [x] Bulk enrich wallet + blacklist + `invalid_address` + `is_sink`.
- [x] Clusters (union-find), cycles ≤3, hubs, bridges, pass-through.
- [x] JSON-safe (Decimal/numpy/datetime).

## P3 — Flow graph

- [x] `wallet-graph-layout.ts` deterministic, test được.
- [x] `wallet-flow-graph.tsx` SVG thuần: zoom/pan/FIT, tooltip, keyboard, legend.
- [x] Filter: depth, min value, hide sinks, risky only.
- [x] Findings panel + highlight node/cạnh; truncated notice.
- [x] Empty/loading/error states.

## P4 — Counterparty mix

- [x] Dedupe, totals, top-1/top-5 share, HHI.
- [x] Risk exposure (value %, blacklist/invalid/sink).
- [x] Composition entity, top inflow/outflow.
- [x] Bảng sort/filter/search/pagination; sink + invalid badge.
- [x] Pure aggregation tests.

## P5 — AI deep scan

- [x] Radar thật (agent confidence, ML score, graph risk: risky share/cycles/hubs/bridges/pass-through/blacklist), ghi rõ công thức.
- [x] Model card, ML card, version drift badge.
- [x] Cycles, trace-back, indicators, summary.
- [x] History sparkline.
- [x] Re-scan + auto-scan lần đầu; không auto-scan mỗi tab.

## P6 — Neural verdict

- [x] Banner headline/model/stored/Δ/confidence/model/time.
- [x] Blacklist override + DATA DIVERGENCE banner.
- [x] Ranked factors với source badge.
- [x] Narrative tiếng Anh từ backend; raw insight giữ trong details.
- [x] MONITOR/ESCALATE/BLOCK confirm; ESCALATE/BLOCK gọi API status (AuditLog).

## P7 — Tests, backfill, docs, verify

- [x] Frontend tests: layout, analytics, graph, counterparty, verdict, deep scan (48 tests; full suite 84).
- [x] Backend unit tests: typing, scoring, graph analysis (19 tests).
- [x] `scripts/backfill_wallet_scores.py` (`--dry-run` mặc định).
- [x] `docs/wallet-intelligence.md` + README section.
- [x] `npx tsc --noEmit`, `next lint`, `jest`, `next build` (84 test pass, build OK).
- [x] Docker build + curl checklist + hard refresh.

## P8 — UI/UX workbench polish

- [x] Max-width 1440px shell + 14px grid; wallet page no longer edge-to-edge.
- [x] Bỏ tab nhãn `[ ZONE ]`, dùng panel title sentence-case 15px.
- [x] Typography lớn hơn: address 20px, score 48px, KPI 22px, table 12.5px; bỏ phần lớn micro-label 8–9px.
- [x] Palette ổn định: hazard chỉ dùng cho risk ≥70, blacklist, phá huỷ; filter/tab active dùng neutral.
- [x] Tắt CRT scanline trên trang wallet (`no-grain`) để dữ liệu rõ hơn.
- [x] Controls 34px, focus ring, hover/active; tabs wrap trên mobile.
- [x] Chart/graph dùng label 10–11px; node radius tăng nhẹ.
- [x] Screenshot kiểm tra desktop + mobile bằng Chromium headless.