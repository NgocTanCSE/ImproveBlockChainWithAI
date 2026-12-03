# Fix Plan 2 — Ship the evidence layer (sau báo cáo audit + E2E xanh)

Quyết định đã chốt (2026-12-03):
- **Định vị: evidence layer** (audit chain + signature + export). KHÔNG claim KYT;
  sanctions/entity là best-effort, ghi rõ limitation.
- **LICENSE: Apache-2.0.**
- **dataset.csv + .pkl GIỮ track git** (verify_model.py đo đúng artifact trong repo).

Vai trò: Manager (tôi) = review, test tổng, docs positioning, commit. Subagent =
chỉ code/test, model `IFM/K2-Horizon-375B-A23B`.

## Scope & ngoài scope

Trong scope lần này:
- M0 (manager): hygiene (.gitignore pycache, LICENSE Apache-2.0, dọn rác), 4 commit atomic.
- E1 (agent): verify + fix trên **Python 3.11** (CI runtime) — docker python:3.11.
- E2 (agent): **STR filing template** (báo cáo đáng ngờ VASP) + test; part của evidence layer.

Ngoài scope (ghi rõ, không làm nay — code-review-and-quality: không tự tiện cải trang):
- `main.py` 3396 dòng → tách module (chỉ làm nếu E1/E2 đụng vào và phải tách mới sửa được).
- Feature-store/model-registry panel giả + "4 vai trò SOC" UI → chuyển sang backlog ADR.
- Entity attribution / OFAC ingestion thật → **rơi khỏi định vị evidence layer**;
  viết vào README "Known limitations" + `docs/decisions/ADR-001` bổ sung vị trí.
- A5 base-rate threshold → cần dữ liệu thật, giữ nguyên ghi nhận.

## Tasks

### M0 — Manager hygiene (trước khi commit)
- [x] .gitignore: `__pycache__/` đã có (xác nhận); thêm `**/__pycache__/` nếu cần, `.pytest_cache/`
- [x] `git clean -fdX` (CHỈ ignored) để dọn pyc — KHÔNG `-fd` (sẽ mất file untracked cần commit)
- [x] LICENSE = Apache-2.0 chuẩn + dòng Copyright
- [x] 4 commit atomic theo git-workflow:
      c1 test+harness (ai/tests, backend/tests, tests/, conftest, pytest.ini, gitleaks)
      c2 backend fail-closed + audit + screening + 4-eyes + export
      c3 frontend login/cookie/middleware + CI + .gitignore
      c4 docs: README, ADR-001/002, model_card, provenance, baseline, LICENSE, scripts
- [x] Ghi commit SHA vào báo cáo cuối

### E1 (agent, model K2) — Python 3.11 parity
- [x] `docker run python:3.11-slim`: pip install -r backend/requirements.txt
- [x] Chạy `compileall backend ai` + `pytest backend/tests` (kết PG test 55434) +
      `pytest tests ai/tests` trên 3.11
- [x] Sửa mọi incompat (typing `X | Y` ở chỗ cần `from __future__`, ...)
- [x] Backend dùng `scikit-learn==1.9.1` — xác nhận cài được trên 3.11 (PyPI: có wheel 3.11?)
- [x] Nếu CI step thiếu gì → sửa `.github/workflows/ci.yml`
- BÁO: lệnh + kết quả từng suite trên 3.11; file sửa.

### E2 (agent, model K2) — STR filing template
- [x] `backend/app/phase4_reporting.py`: `GET /ops/compliance/reporting/str?tx_hash=`
      hoặc export theo case range → JSON (khớp cấu trúc báo cáo đáng ngờ cho VASP:
      reporter, subject(s), transaction info, narrative, date, reference id).
      Dùng dữ liệu DB thật (case, audit chain head, file_hash như export evidence).
- [x] CSV + JSON; require_admin; có disclaimer synthetic.
- [x] Test trong `backend/tests/test_governance.py` hoặc `test_str_export.py`:
      đủ field bắt buộc, file_hash khớp, anon 401, admin 200.
- [x] README: thêm mục STR template + hướng dẫn.
- KHÔNG claim "đủ điều kiện gửi cơ quan nhà nước" — ghi rõ template tham chiếu.

### M1 — Manager verify + đóng
- [x] Chạy lại TOÀN BỘ (tôi): model verify, pytest ×3, tsc/jest/lint/build, E2E delta
- [x] review diff của 2 agent (5 axis, ngắn)
- [x] README/ADR-001: định vị "evidence layer" nhất quán (grep không còn "AML product")
- [x] Báo cáo cuối: mapping → trạng thái, commit SHA, residual

## Rủi ro
| Rủi ro | Giảm |
|---|---|
| Agent K2 code-only sửa sai logic | Tôi review diff + chạy test; contract test viết trước (E2) hoặc script verify (E1) |
| Py3.11 thiếu wheel | E1 báo cáo trước khi đổi pin; không tự ý bump version |
| commit nhầm rác | `git clean -fdX` trước, `git status` từng nhóm khi add |

## Kết quả cuối (2026-12-03)

- M0: LICENSE Apache-2.0 + NOTICE; 0 file `__pycache__` trong status; 5 commit atomic
  (`b4b8389` repo, `e9f7c40` backend, `d9d61a9` FE+CI, `353e2bc` AI, `11fe802` docs).
  File git nội bộ (HEAD/config/description/hooks/info) untrack trong `b4b8389`.
- E1: Python 3.11.18 (container) — pip install OK (sklearn 1.9.1 có wheel),
  `py_compile` OK, `backend/tests` 42 + `tests` 24 + `ai/tests` 37 = **103 pass**.
  Không file nào phải sửa. Yêu cầu `git config --global --add safe.directory /repo`
  trong container (git không tin repo uid khác) — môi trường, không phải repo.
- E2: `GET /ops/compliance/reporting/str?tx_hash=` + 4 test (401/404/hash/not-legal-advice).
- M1 verify cuối: 103 pytest (3.11 và 3.14) · tsc 0 · 121 jest · lint 0 · build OK ·
  `scripts/verify_model.py` exit 0 · E2E Docker 0 FAIL · `docker compose config` OK.
- Ngoài scope đã ghi nhận ở phần trên (main.py monolith, panel giả, entity/sanctions).
