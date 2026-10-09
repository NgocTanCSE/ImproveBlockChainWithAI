# AI Sentinel — Multi-Agent Architecture (Phase 0 → 5b)

> **Tinh thần:** *offline-first*. Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`) là
> **enhancement** cho NLG duy nhất; mọi quyết định rủi ro do **local ML/scikit** + rule heuristics.
> CF quota được theo dõi per-agent; khi hết → tự động **fallback `local_offline`** (0 LLM).

---

## 1. Tổng quan hệ thống

```
                        ┌──────────────────────────────────────────────┐
                        │  Frontend (Next.js, :3000) — build cache      │
                        │  /reporting/dashboard  /mock-app/test-env   │
                        │  (gửi REST tới BE :8000; FE không còn route /stress — stress console qua BE /admin/stress) │
                        │   trực tiếp — stress là BE console dưới đây)  │
                        └──────────────────┬───────────────────────────┘
                                           │  curl / HTTP
                ┌──────────────────────────┴─────────────────────────┐
                │            Backend FastAPI (:8000)                 │
                │  main.py  —  router gộp: stress_router + agent    │
                │                                                       │
                │  POST /assistant/chat ──┐                          │
                │  POST /agent/risk       │  intent=risk → RiskAnalystAgent │
                │  POST /agent/crew       │  intent khác → crew dispatch     │
                │  POST /agent/crew/graph │  → State Machine (risk→…→reporting)│
                │  GET  /agent/crew/status│  → diagnostic (LLM quota)        │
                │  POST /admin/stress │ GET /admin/stress/status │ /events │
                │  GET  /accounts │ GET /accounts/risky                          │
                └────┬────────────┬──────────────┬───────────┬──────────────────┘
                     │            │              │           │
            ┌────────┘            │              │           └──────────┐
            ▼                     ▼              ▼                      ▼
   ┌────────────────┐   ┌─────────────────┐   ┌──────────────┐   ┌────────────────┐
   │  scanner.py    │   │  ai/ai_engine   │   │ stress_service│  │ PostgreSQL      │
   │  scan_wallet():│   │  MLRiskPredictor│   │ .py (thread)  │  │ wallets,        │
   │  on-demand re- │   │  MultiAgentDet. │   │ StressInjector│  │ transactions,   │
   │  score (ML+rules)  └────────┬────────┘  └───────┬──────┘  │ alerts, risk_* │
   │                            │                   │         └────────────────┘
   │              ┌────────────┴────────┐    ┌─────┴──────┐
   │              │ ai/hf_security_     │    │ scripts/   │
   │              │ analyst.py          │    │ onchain_   │
   │              │ HFSecurityAnalyst   │    │ traffic_   │
   │              │ (1 LLM CF call NLG) │    │ injector   │
   │              └─────────────────────┘    │ .py (10K   │
   │                                         │  TXs)      │
   ┌─────────────────────────────────────────┐└────────────┘
   │  Redis (agent:trace:{sid}, agent:llm_quota:{a}|{m})     │
   │  (no-op-safe khi Redis down → in-memory fallback)       │
   └─────────────────────────────────────────────────────────┘
```

---

## 2. Phased implementation (đã verify)

| Phase | Mục tiêu | Files chính | Route(s) | Verify |
|---|---|---|---|---|
| **0** | Scaffold agent package + schema | `app/agent/{__init__,base,tools,risk_agent}.py`, `schemas.py` | `POST /agent/risk` | py_compile + 200 |
| **1** | RiskAnalystAgent: **1 LLM call** NLG (CF Llama-3.1-8b) + offline fallback | `risk_agent.py:_nlg_summary` + `ai/hf_security_analyst.py:HFSecurityAnalyst` | `/agent/risk`, `/assistant/chat` | `provider=cloudflare_workers_ai` |
| **2** | Router `/assistant/chat` → risk intent → `run_risk_agent` | `main.py:_detect_risk_intent`, `_risk_agent_to_chat_response` | `POST /assistant/chat` | 200 + `context.agent` |
| **3** | Guardrails: `_approval_gate` (HIGH≥70/CRITICAL≥90 → `requires_approval=True`) + `_budget`≤1500 + `max_steps=3` | `risk_agent.py:_approval_gate/_budget` | (inline) | unit: 95→True, 10→False |
| **4** | Redis session memory + trace logging | `app/agent/trace.py`; `BaseAgent.run(session_id/trace_id)` | 4 route có `session_id` | `trace_id` trong metadata (no-op khi Redis down) |
| **5** | Multi-agent crew dispatcher + 4 agent | `app/agent/crew.py` (Trading/Reporting/Compliance/Risk) | `POST /agent/crew` | 4 intents routing đúng |
| **5b** | State machine + per-agent LLM quota | `app/agent/{graph.py,llm_quota.py}` | `POST /agent/crew/graph`, `GET /agent/crew/status` | `risk→compliance→reporting` (3 node) |

### On-demand scan (re-compute score)
`POST /agent/risk` / `crew/graph` → `RiskToolRegistry.analyze_wallet` → **`scanner.scan_wallet`** (`backend/scanner.py:191`).
- Chạy **ML** (`MLRiskPredictor`, model `current→v_20261009_025204`, **43 features = scaler 43**) + **heuristic rules**.
- **Re-score trên data hiện tại** → thường thấp hơn `risk_score` seed trong DB ví dĩ nghĩa (ví dụ seed 99.9 nhưng on-demand 4.98). → `graph.py` (Phase 5b) đã fix: `RiskAgentNode` lấy thêm `db_risk_score` để `compliance edge` bắn trên DB score >= 70.

### Trạng thái dữ liệu demo hiện tại
- `wallets`: ~20.574 ví; `accounts/risky` → 2.334 ví `risk_score >= 60`; có **3 ví HIGH-risk 99.9** (Wallet_76, Mixer Gateway #114, #93).
- `StressOrchestrator` (thread): `POST /admin/stress {action:start,case_mix:threats}` → inject TX thực (10K/startup mặc định).

---

## 3. State Machine (Phase 5b) — `app/agent/graph.py`

`build_default_graph()` = `sentinel_crew`:
```
entry: risk (RiskAgentNode → run_risk_agent, + lấy db_risk_score từ DB)
   │
   ├── score>=70 (on-demand OR db_risk_score) → compliance (Phase 3 gate: requires_approval=True)
   │       └── reporting (DB count high-risk wallets)    → END
   └── score<70 → reporting                               → END
```
- `State.update(node, result)` cộng dồn `analysis[]` + `metadata` + `risk{total_score,risk_level,db_risk_score}`.
- Mỗi node ghi `trace_event` (`graph.start`/`graph.done`) vào `agent:trace:{sid}`.
- Adapter pattern: khi `langgraph` pip-available → `Graph.run` swap sang `CompiledGraph` mà không thay đổi node contract (`respond(msg, ctx, session)->AgentResult`).

### Quy tắc intent (0 LLM) — `crew.py:_intent`
`thorough → reporting → trading → risk`. Ví dụ: `"block ví"` → compliance; `"báo cáo"` → reporting; `"mua bán"` → trading; `"ví 0x.. rủi ro"` → risk.

---

## 4. Quota tracking (Phase 5b) — `app/agent/llm_quota.py`

- `LLMQuota(per_minute=30)` — **per-agent, per-model**, 60s rolling window.
- Backend: **Redis** (`agent:llm_quota:{agent}|{model}`, TTL 60s) khi có; **in-memory** (thread-safe) khi Redis down.
- Hook: `risk_agent.py:_nlg_summary` gọi `get_quota().consume(agent="RiskAnalystAgent", model=CLOUDFLARE_MODEL)` **TRƯỚC** mỗi CF LLM call → trả về `False` → fallback `local_offline` (không gọi LLM).
- Diagnostic: `GET /agent/crew/status` → `{quota:{per_minute,remaining,used,backend}, ...}`.

```
# trạng thái quota (Redis down → memory, vẫn đếm chính xác)
{"per_minute":30,"remaining":28,"used":2,"backend":"memory","redis_backend":false}
```

---

## 5. Redis & trace (Phase 4) — `app/agent/trace.py`

| Key Redis | TTL | Nội dung |
|---|---|---|
| `agent:trace:{session_id}` | — (LIST cap 200, `LPUSH`+`LTRIM`) | trace events `start/plan/act/respond/crew.start/graph.done` |
| `agent:session:{session_id}` | 86400s (24h) | session summary (wallet, provider, trace_id, score) |
| `agent:llm_quota:{agent}|{model}` | 60s | quota counter (Phase 5b) |

> `trace_id` xuất hiện ở **metadata** (`result.metadata.trace_id`) + `context.agent.trace_id` (chat) ngay cả khi Redis **down** (hệ thống vẫn sống → no-op).

---

## 6. Cách chạy / test nhanh

```bash
# (1) CF token thật → .env (CLOUDFLARE_API_TOKEN / CF_ACCOUNT_ID) → docker compose up -d app
docker restart blockchain-ai && sleep 24

# (2) Risk agent (1 LLM NLG)
curl -s -X POST "http://localhost:8000/agent/risk?session_id=demo" \
  -H 'Content-Type: application/json' \
  -d '{"wallet_address":"0x68d82de69518045562708ee4367c6bfb72a7fa53","message":"check risk"}'

# (3) State machine 3-node (dùng ví DB high-risk 0x70f880… score 99.9)
curl -s -X POST "http://localhost:8000/agent/crew/graph?session_id=demo3" \
  -H 'Content-Type: application/json' \
  -d '{"wallet_address":"0x70f880e7d47e7f01b7909193711776e42b0e70a7","message":"0x70f880e7d47e7f01b7909193711776e42b0e70a7"}'
# → intent_order: ["risk","compliance","reporting"] (3 node)

# (4) Quota diagnostic
curl -s "http://localhost:8000/agent/crew/status?session_id=demo"

# (5) Bật stress injector (seed THREAT lên chain → DB risk_score tăng)
curl -s -X POST http://localhost:8000/admin/stress \
  -H 'Content-Type: application/json' -d '{"action":"start","rate":5.0,"case_mix":"threats"}'
curl -s http://localhost:8000/admin/stress/status
```

---

## 7. File map (agent layer)

```
backend/app/agent/
├── __init__.py        # exports: RiskAnalystAgent, AgentCrew, LLMQuota, Graph, ... (Phase 0,5,5b)
├── base.py            # AgentAction, AgentResult, BaseAgent (plan/act/respond) + max_steps + trace hooks
├── tools.py           # RiskToolRegistry (analyze_wallet/scan/ml/insight), extract_wallet, _detect_wallet
├── risk_agent.py      # RiskAnalystAgent + _nlg_summary(1 LLM) + _approval_gate + _budget + run_risk_agent
├── trace.py           # trace_event/save_session/load_session (no-op-safe Redis)
├── crew.py            # AgentCrew dispatcher + Trading/Reporting/Compliance agents + _intent
├── llm_quota.py       # LLMQuota + get_quota() (per-agent CF quota, Redis|memory)
└── graph.py           # State + Graph (LangGraph-style DAG) + build_default_graph + RiskAgentNode

backend/app/
├── main.py            # routes: /assistant/chat, /agent/risk, /agent/crew, /agent/crew/graph, /agent/crew/status,
│                      #         /accounts, /accounts/risky, /admin/stress*
├── schemas.py         # AgentRequest/Response (requires_approval, metadata), AssistantChatRequest
└── services/stress_service.py  # StressOrchestrator + stress_router (/admin/stress*, /accounts*, /accounts/risky)

backend/
├── scanner.py         # scan_wallet (on-demand ML+heuristic re-score)
└── chain_ingestion_worker.py  # background RPC → DB sync
scripts/
└── onchain_traffic_injector.py  # 10K TXs seed (STEP-8, entrypoint.sh:199)
ai/
├── ai_engine.py       # MultiAgentDetectionEngine, MLRiskPredictor (current→v_20261009_025204)
└── hf_security_analyst.py  # HFSecurityAnalyst (1 CF Workers AI LLM call / analyze_threat)
```

---

## 8. Env notes (đã biết)

- **CF token**: dán vào host `.env` (CLOUDFLARE_API_TOKEN/CF_ACCOUNT_ID) → `docker-compose.yml` `env_file` đã bao gồm `.env` → token tới container (verified: `CLOUDFLARE_API_TOKEN=SET`).
- **Redis**: **không chạy** trong env này (`redis:7-alpine` chưa cache + `docker pull` bị gpg Timeout) → dùng in-memory fallback (quota + trace vẫn hoạt động). Để Redis thật: `docker compose up -d redis` (trên env có pull image).
- **FE**: build cache `server.js` → **không live-edit**; BE/scripts/ai/entrypoint bind-mount live.
- **Model**: `current → v_20261009_025204` (don't retrain GridSearchCV — F1 0.5174 < 0.5566).
