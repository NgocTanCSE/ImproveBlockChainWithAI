# Remediation Plan — Blockchain AI Sentinel (audit findings)

Nguồn: báo cáo kiểm toán 2.1–2.4 + phụ lục S1–S4/A/B/Bug/pipeline. Không xoá/ghi đè
`tasks/plan.md` và `tasks/todo.md` (phạm vi Unified Console khác; đã hoàn tất).

## Nguyên tắc

1. Không "làm đẹp" số liệu. Không có mainnet grant → hạ cấp sản phẩm thành **synthetic
   benchmark / PoC**, gắn nhãn provenance mọi nơi, cấm dùng cho quyết định thật.
2. Với AML: **fail-closed** là mặc định. Lỗi DB/AI/audit → từ chối giao dịch (503),
   không trả risk 0.
3. Một ngưỡng quyết định, một thang điểm. ML chỉ được ghi đè heuristic khi
   `ML_SCORING_MODE=shadow|live` được cấu hình và model đã đạt validation tối thiểu;
   mặc định `shadow` (không tác động chặn).
4. Audit log là **bằng chứng**: hash chain + append-only + actor lấy từ token +
   retention cấu hình. Không có xoá cứng bằng endpoint thường.
5. Auth mặc định **bật**. Không secret fallback. Không role từ payload.
6. Sửa xong phải có test tái lập được lỗi cũ, và test phải chạy trong CI.

## Phân vùng sở hữu (tránh conflict)

| Agent | Vùng | Không chạm |
|---|---|---|
| Dev A (AI/ML) | `ai/**` | `backend/**`, `frontend/**`, `README.md` |
| Dev B (Backend security) | `backend/**`, `.env.example`, `docker-compose.yml` | `ai/**`, `frontend/**`, `README.md` |
| Dev C (Frontend + CI + repo hygiene) | `frontend/**`, `.github/workflows/**`, `.gitignore`, `.dockerignore`, root `HEAD/config/description/hooks/info` | `backend/**`, `ai/**`, `README.md` |
| Manager (tôi) | `scripts/verify_*`, `tests/**`, `README.md`, `docs/**`, review/fix cuối | — |

## Hợp đồng giữa các vùng

- `MLRiskPredictor.predict_risk()` trả: `ml_score` (0–100), `ml_probability` (0–1),
  `ml_threshold`, `ml_confidence` (độ chắc của *quyết định*, không phải rủi ro),
  `ml_direction` (`fraud|legit`), `ml_available`, `ml_decision_eligible`,
  `ml_validation` (AUC non-leak, lý do).
- `MultiAgentDetectionEngine.aggregate_risk()` trả `total_score` 0–99 theo **một**
  policy; mọi score ≥50 phải tương ứng quyết định nghi vấn. ML không đóng góp khi
  `ML_SCORING_MODE=shadow` hoặc validation fail.
- `/send`, `/send-with-warning`, `/transfer/protected`, `/transfers/batch` dùng
  chung `screen_transfer()`. Lỗi DB khi đọc blacklist/risk ⇒ HTTP 503, không ghi tx.
- Mọi audit ghi qua `append_audit()`: actor từ `current_user`, `prev_hash`, `hash`,
  `seq`; DB trigger chặn UPDATE/DELETE.
- Login web: `POST /auth/login` (OAuth2 form) → `access_token`; FE lưu cookie
  httpOnly qua route handler và proxy đổi cookie thành `Authorization: Bearer`.

## Phases

### Phase 0 — Baseline tái lập
- [x] Đọc code, xác nhận các điểm yếu P0/Bug.
- [x] Đo lại model: 200 cây/depth 15/43 feat/thr 0,44/AUC 12,5% = 0,8742.
- [x] Đo nhóm cột: 13 cột AUC 0,8745; 30 cột AUC 0,4792.
- [ ] Lưu baseline vào `ai/reports/baseline.json` + log lệnh.

### Phase heat 1 — AI (Dev A)
- [ ] `make_dataset.py`: bắt buộc `ALLOW_SYNTHETIC_DATASET=1`, ghi `ai/DATASET_PROVENANCE.json`
      (synthetic, seed, generator hash, không mainnet), in cảnh báo.
- [ ] `train_model.py`: bỏ hard-code 500/20; dùng config 200/15; split **trước** scale;
      CV chỉ trên train; lưu metrics thật + `validation` nhóm 13/30 + permutation.
- [ ] Regenerate `ai/model_metrics.json`, `ai/v_.../model_metrics.json` từ lần chạy thật.
- [ ] `ai/model_card.md`: mục đích, dữ liệu synthetic, AUC thật, **không dùng để chặn**,
      hạn chế, cách tái lập.
- [ ] `ai_engine.py` bugs Holland:
      confidence = margin quanh threshold (không floor 0.35, không đọc ngược),
      structuring theo cùng người nhận + cửa sổ trượt,
      cycle so giá trị (tolerance) + bỏ self/dust,
      honeypot chuẩn hoá wei/ETH theo ngưỡng,
      `wallet_age_days is None` ≠ 0,
      chain hopping theo **giá trị + thời gian + nhiều chain** không phải >5 tx,
      mixer lấy DB category trước, hardcode chỉ fallback; không gán nhãn pháp lý.
- [ ] ML gate: `ML_SCORING_MODE=shadow` mặc định; chỉ `live` khi validation đạt; score map
      1 policy sao cho p≥threshold ⇔ score≥50 band.
- [ ] `ai/tests/` cho detector + gate; chạy pytest.

### Phase 2 — Backend security/governance (Dev B)
- [ ] Auth fail-closed: bỏ `_system_user` fallback; `require_auth` 401; `require_admin` 403;
      `AUTH_DISABLED` default false; JWT secret bắt buộc (không fallback); `.env.example`
      + compose an toàn; `/auth/usersancelled` cần admin; `register` không nhận role.
- [ ] `POST /auth/bootstrap`/script tạo admin đầu tiên bằng env một lần (không hardcode).
- [ ] `_read_wallet_risk` lỗi DB ⇒ raise `RiskServiceUnavailable` 503; không trả 0.
- [ ] `screen_transfer()` dùng chung cho send/batch/protected; batch không bypass.
- [ ] `HISTORY_KEEP=0` = không giới hạn; bỏ delete cứng mặc định; retention env + audit.
- [ ] Audit hash chain + append-only trigger + verify script/endpoint; actor từ token;
      old→new cho policy; org từ token (bỏ tin `X-Org-Id`).
- [ ] Case 4-eyes: CONFIRM_FRAUD cần 2 người khác nhau; lưu cả hai; state machine khóa.
- [ ] Compliance export: dòng case + hash file + chữ ký + chain head.
- [ ] Diagnostics: DB là nguồn, không xoá cứng; `clear` thành archive + admin.
- [ ] `backend/tests/` (Postgres) + `pytest.ini`; chạy.

### Phase 3 — Frontend/CI/repo (Dev C)
- [ ] Bỏ `DEFAULT_API_KEYS`, `DEFAULT_ENTERPRISE_ORGS`, fallback demo giả; empty state thật.
- [ ] `Math.random()` alert id → `crypto.randomUUID()`.
- [ ] Login page + cookie httpOnly + proxy Bearer + middleware chặn route; logout.
- [ ] CI `.github/workflows/ci.yml`: backend pytest (Postgres service), frontend lint/tsc/test/build Rev
      (nếu cài được), secret scan (gitleaks), Python compile.
- [ ] `.gitignore`/`.dockerignore`: `.venv_verify`, `.next`, `.pytest_cache`, `backend/.venv_verify`.
- [ ] Xoá file git nội bộ bị track ở root (`HEAD`, `config`, `description`, `hooks/`, `info/`);
      đảm bảo `.git` không bare; clone/status kiểm tra.
- [ ] requirements: giữ `scikit-learn==1.9.1` (PyPI xác nhận), thêm dev requirements tách biệt.

### Phase 4 — Manager: test, review, report
- [ ] `scripts/verify_model.py` (đo và in baseline, exit≠0 nếu numbers lệch model card).
- [ ] `tests/test_audit_chain.py`, `tests/test_security_flows.py`, `tests/test_repo_integrity.py`,
      `tests/test_docs_truth.py`.
- [ ] Chạy toàn bộ; sửa lỗi tích hợp trực tiếp.
- [ ] README + docs: bảng known limitations, số thật, xoá claim 0,94/500/XGBoost/5-fold/
      air-gapped; provenance synthetic; hướng dẫn bootstrap.
- [ ] Báo cáo cuối: mapping ID → trạng thái → file → test; residual risk.

## Checkpoints

- C1: Dev A + B + C báo xong, chỉ syntax/unit cục bộ.
- C2: Manager chạy test hợp đồng (AI + backend + repo).
- C3: Chạy E2E Docker nếu khả thi: login → dashboard → send → batch → audit verify.
- C4: README khớp số thật; report cuối.

## Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Auth bật làm demo không đăng nhập được | bootstrap admin + login page + cookie proxy; test E2E |
| Audit trigger chặn seed/update cũ | trigger chỉ UPDATE/DELETE; insert chain qua helper; migration idempotent |
| ML tắt làm demo "kém" | shadow mode: vẫn hiện số, gắn nhãn experimental, không chặn |
| Không có mainnet | ghi rõ synthetic, không claim AML production; đề xuất nguồn dữ liệu thật |
| 3 agent sửa chồng | ownership + contract ở trên; manager review diff |
