# Kế hoạch nâng cấp Agent — Blockchain Sentinel AI

> **Tinh thần:** offline-first. Cloud LLM (Cloudflare Workers AI `@cf/meta/llama-3.1-8b-instruct`) là *enhancement*, **không phải hard dependency**.
> Mỗi thay đổi chạm BE/ai/scripts **live-edit** (bind-mount); **FE (port 3000) là server.js cache — cần rebuild nếu đụng, đang BLOCK**. Schema `/assistant/chat` phải **ổn định**.

## 1. Mục tiêu
- **Phase 1 (ngắn hạn):** thêm **1 agent** `RiskAnalystAgent` — trả lời câu hỏi ví/metrics bằng **local ML + local insight**, chỉ dùng **1 lời gọi CF LLM** để *diễn đạt NLG* cuối cùng. Không tự động giao dịch/block.
- **Phase 5 (dài hạn, optional):** mở rộng thành crew (trading, reporting, monitoring) — **chỉ sau khi 1 agent ổn định 2–4 tuần**.

## 2. Nguyên tắc thiết kế
1. **Agent = orchestration, không LLM quyết định.** LLM chỉ NLG; mọi quyết định rủi ro do `ai_engine.MLRiskPredictor` (local).
2. **Mỗi hành động agent ≤ 1–2 LLM call** (tránh CF quota).
3. **Guardrail cứng:** `max_steps=3`, `token_budget`, **approval gate** cho mọi thao tác destructive (block/tx).
4. **FE schema `/assistant/chat` không đổi**; agent route mới riêng.

## 3. Kiến trúc (Phase 1)

```
POST /assistant/chat (router)
  ├── intent == account_support / dashboard_analytics / operational_guidance → HFSecurityAnalyst (Q&A LLM, đã có)
  └── intent == risk_action | "ví X rủi ro?", "scan ví Y", "đề xuất block giao dịch Z"
        └→ RiskAnalystAgent.plan(message, context)
               ├── Planner (rule + intent detect) → chọn tool
               ├── Tool (LOCAL, 0 LLM):
               │     • scanner.scan_wallet(session, addr) -> risk metrics  (scanner.py:191)
               │     • ai_engine.MLRiskPredictor.score(addr) -> ml_score (local scikit)
               │     • ai_engine._build_local_insight(...) -> NLG insight (offline)
               │     • stress_service.run(...) -> stress status (optional)
               ├── Critic (rule: score<ngưỡng, anomalies) -> verdict
               └── 1 LLM call (CF Llama-3.1-8b) -> diễn đạt kết quả + hành động đề xuất
                     (trả về cùng schema: answer, context, sources, model_enabled, model)
```

### Tool surface (reuse, không LLM)
| Tool | File:fn | trả về | dùng cho agent gì |
|---|---|---|---|
| `scan_wallet` | `backend/scanner.py:191` | risk metrics dict | số liệu ví |
| ML score | `ai/ai_engine.py` (MLRiskPredictor) | score 0–100 | xếp hạng rủi ro |
| Local insight | `ai/ai_engine.py:_build_local_insight` | NLG offline string | tóm tắt threat |
| Stress test | `backend/app/services/stress_service.py` | status dict | kiểm tra tải |
| KB snippets | `ai/assistant_knowledge_base.py` | KnowledgeSnippet[] | grounding câu trả lời |

Redis đã có trong hệ (`main.py:57 _redis_default = "redis://redis:6379/0"`) → dùng cho **session memory** Phase 4.

## 4. Phân chia phase (thin slices, incremental)

### Phase 0 — Scaffolding (1 slice, ~½ ngày)
- Tạo `backend/app/agent/` package:
  - `__init__.py`, `base.py` (`AgentAction`, `AgentResult` dataclass), `risk_agent.py` (stub), `tools.py` (`ToolRegistry` nhẹ wrapping `scan_wallet`/`ML score`/`insight`/`stress`).
- Schema mới `backend/app/models.py`: `AgentRequest`/`AgentResponse` (FE-friendly, có `requires_approval: bool`).
- Route sandbox: `POST /agent/risk` (không ăn vào `/assistant/chat`).
- Verify: `py_compile`, import OK, route 200 với stub.

### Phase 1 — RiskAnalystAgent v1 (read-only) (2–3 ngày)
- `RiskAnalystAgent.plan(msg, ctx) → AgentAction` (rule-based intent: scan/explain/summarize; max_steps=3).
- `act(action) → AgentResult` (gọi tools LOCAL → score + insight + metrics).
- `respond(result) → 1 LLM call` (CF Llama-3.1-8b, `result.response`) để sinh câu trả lời tự nhiên.
- **Offline fallback:** nếu `enabled=False` → dùng `_build_local_insight` + template (không LLM).
- Verify: ví thực 0x40492ee7 → trả lời có số score + link metrics; `model_enabled`/`model` trùng schema FE.

### Phase 2 — Router + tool thực tế (2 ngày)
- `/assistant/chat` router nhận `intent == risk_action` → gọi RiskAnalystAgent; intent khác → HFSecurityAnalyst.
- Kết nối `scan_wallet`/`MLRiskPredictor`/`stress_service` thực.
- Verify: câu hỏi "ví 0x... rủi ro?" → câu trả lời đúng số + score; Q&A thường → LLM bình thường.

### Phase 3 — Guardrails (1–2 ngày)
- Safety classifier: trước khi LLM đề xuất "block/transaction", rule check `risk_score >= SCANNER_MIN_RISK_THRESHOLD` và **luôn trả về `requires_approval: True`** (không thực thi tự động).
- `max_steps=3`, `token_budget` (giới hạn prompt LLM ≤ 2048 token).
- Log mọi tool call + quyết định (diagnostic).

### Phase 4 — Memory + tracing (tùy chọn, 1–2 ngày)
- Redis lưu conversation state (per session, TTL 1h).
- Trace mỗi bước (Cloudflare Logs / diagnostic_logger) cho LLM call + tool + verdict.

### Phase 5 — Multi-agent crew **(chỉ sau Phase 1–4 ổn định)**
- Tách nhỏ: `RiskAnalystAgent` + `TradingAgent` + `ReportingAgent` + `ComplianceAgent`.
- Orchestrator (LangGraph-style state machine) — **chỉ khi quota/latency chấp nhận được**.
- Mỗi agent 1 LLM call/action; quota CF free-tier cần theo dõi.

## 5. Rủi ro & mitigation
| Rủi ro | Impact | Mitigation |
|---|---|---|
| Agent "hallucinate" → block ví sai | Cao | ML score (local) làm nguồn quyền; LLM chỉ NLG |
| Prompt injection ("block ví A") | Cao | Rule: chỉ block khi `ml_score >= 80` + luôn `requires_approval=True` |
| CF quota hết | Trung bình | Fallback local (0 LLM); log `429` |
| main.py đang 1361 dòng | Cao | Agent **tách package `agent/`** riêng, không thêm main.py |
| Latency agent × steps | Trung bình | max_steps=3, cache scanner/ML (Redis) |

## 6. Tiêu chí verify (từng phase)
- **Phase 1:** `POST /agent/risk` → 200, trả lời có số score thực (không LLM khi token trống).
- **Phase 2:** `/assistant/chat` intent hỗn hợp → Q&A→LLM(khi có token)/fallback-local; risk→agent(local score + 1 LLM).
- **Phase 3:** action `block/tx` luôn `requires_approval: True`.
- **Phase 4:** Redis session state + trace log.
- **Chung:** `grep -c "has 43 features"` = 0; `43-feature/ML-failed errors` = 0; `scans>0, errors=0`; `current/` scaler==features.

## 7. Out of scope hiện tại
- Crew đa agent (Phase 5).
- Local LLM server (cpu-only, Llama-3.1-8b nặng → dùng CF).
- FE rebuild (cache server.js).
- Auto-trading (approval gate obar).
