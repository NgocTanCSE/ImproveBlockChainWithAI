# Kế hoạch tái cấu trúc repo `blockchain-ai-project`

Mục tiêu: chạy **docker deploy trên Hugging Face** (không chạy cục bản). Tách FE/BE/AI/API
ra thư mục rõ ràng, cập nhật path tham chiếu, gom docs+scripts, xóa build artifacts.
**Không xóa bất kỳ source file nào** — chỉ xóa node_modules/.next/venv/__pycache__/build output.

## Slice 1 — Tách `ai/` (RISK HIGHEST)
Tạo `ai/` package, di chuyển module AI runtime + router + training scripts + artifacts:
- Từ `backend/app/services/`: `ai_engine.py`, `ai_agent_improvements.py`,
  `hf_security_analyst.py`, `feature_extractor.py`, `deep_scan_service.py`,
  `assistant_knowledge_base.py`, `ai_persona.txt`, `model_metrics.json`, và các `.pkl`
  (`risk_model.pkl`, `scaler.pkl`, `model_features.pkl`, `decision_threshold.pkl`).
- Từ `backend/app/`: `ai_router.py`.
- Từ `backend/` (root): `train_model.py`, `retrain_from_feedback.py`, `generate_dataset.py`,
  `transaction_dataset.csv`.
- Thêm `ai/__init__.py`.

Cập nhật import (đổi `from app.services.<ai>` → `from ai.<ai>`, `from app.ai_router` → `from ai.ai_router`):
- `backend/app/main.py` (L79,81,85,86,381,669)
- `backend/app/services/ai_engine.py` chính (di chuyển)
- `backend/app/services/hf_security_analyst.py` (di chuyển)
- `backend/scanner.py` L25
- `backend/retrain_from_feedback.py` (di chuyển)
- `backend/tests/test_ai_engine.py`, `test_feature_extractor.py`, `test_deep_scan.py`

Path artifact (MUST-FIX):
- `config.py:65` MODEL_DIRECTORY `"app/services"` → `"ai"`.
- `ai_engine.py` base_dir: 3-lần dirname → 2-lần dirname (để `join(base_dir,"ai")` = `/app/ai`).
- `train_model.py` base_dir (param) + dataset_path → dùng dirname×2, dataset_path = join(model_dir, DATASET_PATH).
- `retrain_from_feedback.py` base_dir 1-lần → 2-lần; dataset_path = join(model_dir,"transaction_dataset.csv").
- `seed_model_registry.py:41` artifact_uri `/app/services/risk_model.pkl` → `/app/ai/risk_model.pkl`.
- `hf_security_analyst.py` persona path: `Path(__file__).parent/"ai_persona.txt"` — vẫn đúng vì file di chuyển theo.

Giữ nguyên (không thay đổi): `from app.services.persistence`, `partition_manager`,
`rate_limiter`, `etherscan_service`, `from app.core/config/models/admin`.

## Slice 2 — Tách `api/` (đổi tên `services/` → `api/`)
`git mv services/ api/` (giữ nguyên nội dung). Cập nhật:
- `Dockerfile`: `COPY services/...` → `COPY api/...`.
- `entrypoint.sh`: `cd /app/services/event-service` → `cd /app/event-service`
  (container path = `/app/event-service` sau khi COPY api/event-service /app/event-service).
  => `COPY api/event-service /app/event-service`, `COPY api/shared /app/shared`,
  `COPY api/dlqHelper.js /app/dlqHelper.js`.
- `.dockerignore`: `services/**` → `api/**`.

## Slice 3 — Frontend: `mock-app/` + `reporting/` trong `frontend/`
- Di chuyển `src/app/admin/` → `src/app/reporting/` (route `/admin/*` → `/reporting/*`).
- Di chuyển `src/app/user/test-env/` → `src/app/mock-app/test-env/` (route
  `/user/test-env` → `/mock-app/test-env`).
- `frontend/.env`: `NEXT_PUBLIC_SOCKET_URL` → `http://127.0.0.1:3007`.
- Cập nhật page-route string refs (KHÔNG chạm `/api/admin/*` API calls):
  - `src/app/page.tsx` redirect → `/reporting/dashboard`
  - `login/page.tsx` push → `/reporting/dashboard`
  - `admin`(now reporting)/`layout.tsx` navItems href + label
  - `insights/{wallet,case,policy}/page.tsx` back-links
  - `components/global-assistant-widget.tsx` pathname checks `/admin/`→`/reporting/`
  - `components/dashboard-utils.tsx` basePath `/admin/dashboard`→`/reporting/dashboard`
  - `user/layout.tsx` test-env link `/user/test-env`→`/mock-app/test-env`
- Di chuyển build logs + DESIGN_SYSTEM.md vào `frontend/mock-app/`.
- `page.tsx` ở `frontend/src/app/` (redirect root): page.tsx:4.

## Slice 4 — Gom scripts → `scripts/`
- Di chuyển root loose scripts (*.py, *.sh): `clean_main.py`, `fix_api_keys.py`,
  `fix_main_duplicates.py`, `fix_orgs.py`, `fix_orgs2.py`, `temp_fix.py`,
  `update_fix.py`, `enable_ai_router.py` → `scripts/`.
- Di chuyển `demo-scripts/*` → `scripts/`.
- Cập nhật `entrypoint.sh` STEP8/9: `demo-scripts/sim_generate_traffic.py`
  → `scripts/sim_generate_traffic.py` (+ `COPY scripts/ /app/scripts/` trong Dockerfile).
- `figures/*.py` (generate_all_charts, generate_docx, generate_pdf,
  run_enhanced_analysis, run_production_evaluation): kiểm tra path output; nếu dính
  đường dẫn tương đối tới figures/ thì giữ lại (ghi chú). 
- Giữ nguyên: `backend/seed_*.py`, `scanner.py`, `blockchain_client.py` (thuộc BE runtime).

## Slice 5 — Gom docs (.md/.docx) → `docs/`
- Root: `BÁO_CÁO_PHÂN_TÍCH_DỰ_ÁP_HF.md`, `PLAN_FIX_HF.md`, `PROJECT_ASSESSMENT.md` → `docs/`.
- `legacy_archive/*.md` + `legacy_archive/docs_backup/*.docx` → `docs/legacy-archive/`.
- `backend/README.md`, `frontend/README.md`, `frontend/DESIGN_SYSTEM.md`,
  `services`(→`api`)/`README.md`, `local-only/README.md` → `docs/`.
- Giữ nguyên: `README.md` (root HF space readme), `.hf/hf_config.json`, `.kilo/plans/*`,
  `session_summary/*` (làm việc agent, không phải docs dự án).
- Cập nhật `docs/INDEX.md` links nếu tham chiếu file đã di chuyển.

## Slice 6 — Xóa build artifacts (có sẵn, không xóa source)
- `frontend/node_modules`, `frontend/.next`, `frontend/tsconfig.tsbuildinfo`,
  `frontend/build*.txt`/`.log`.
- `backend/.venv_test`, `backend/.venv_test2`, `backend/.pytest_cache`.
- Toàn bộ `__pycache__`, `*.pyc`, `*.tsbuildinfo`.
- Thư mục rác: `./-p` (empty), `./app/` (empty stub), `./app/services` (empty).

## Slice 7 — Verification cuối
- `grep` không còn `from app.services.ai_engine|from app.services.feature_extractor|from app.services.deep_scan|from app.services.hf_security_analyst|from app.services.assistant_knowledge_base|from app.services.ai_agent_improvements|from app.ai_router`.
- `grep` không còn `services/event-service|services/shared|services/dlqHelper` trong Dockerfile/entrypoint/.dockerignore.
- `grep` không còn page-route `/admin/` / `/user/test-env` (trừ `/api/admin/` API calls).
- Dockerfile COPY paths + entrypoint paths + PYTHONPATH=`/app/backend:/app/ai` đồng bộ.
- `python -m py_compile` trên các file backend .py đã sửa.
- Commit từng slice (atomic).

## Risk mitigation
- AI extraction: ML optional (graceful disable) nên blast radius thấp; nhưng phải chắc
  `ai_engine.py` model path load đúng `/app/ai`.
- FE route rename: chỉ đổi route folder + string refs; `@/...` imports không đổi.
- KHÔNG xóa node_modules cục bản cho đến khi chắc chắn không cần `npm install`/`npx tsc`
  để verify (repo không có lock file? có package-lock.json → dùng sau khi setup).

## Trạng thái (đã hoàn thành — commit 47572d4)
- Slice 1–6 + Slice 7 verification hoàn tất; commit reorg 47572d4 (clean tree, 0 duplicate
  old-path, 0 junk).
- `PYTHONPATH=/app/backend:/app`; `py_compile` clean: `ai/`, `backend/app`, `backend/tests`,
  `scripts/*`.
- Không còn stale `from app.services.<ai>` / `from app.ai_router` trong code.
- Không còn page-route `/admin/` hay `/user/test-env`; `/reporting/*`, `/mock-app/test-env`
  dùng; `/api/admin/*` API calls giữ nguyên (11).
- `services/` refs trong Dockerfile/.dockerignore/entrypoint = 0.
- `.pkl` models gitignored → ML graceful-disable trên HF clone (hành vi gác default, không
  phải regression).
```
