# Plan: Workspace 2 tab (Quan sát / Test) + tự động hoá vòng retrain

## Mục tiêu
1. Bỏ UI trade (`/user/*`) — vốn chỉ là chỗ nhập tay để test.
2. Gộp phần "nhập ví thủ công để test" vào workspace Test, tách **2 tab**
   Quan sát / Test, chuyển bằng một nút.
3. Tự động hoá vòng: analyst xác nhận fraud/safe → nhãn → retrain → promote.
4. Dashboard quan sát rõ ràng, dễ dùng, có đủ trạng thái loading/empty/error.

## Lỗi vận hành phát hiện khi khảo sát (phải sửa)

`ai/retrain_from_feedback.py::retrain()` hiện:
- Train lại trên `transaction_dataset.csv` — **dataset leak** có `non_leak_auc=0.479`,
  tức là quay ngược về model mà ta vừa loại bỏ.
- Ghi `current` symlink vào `model_dir = ai/<MODEL_DIRECTORY>` → symlink lồng trong
  chính thư mục artifact version, và trỏ tới thư mục con `v_<timestamp>`.
- Metrics mới **không có** `benchmark_validation` → `validation_status()` trả
  `ok=False`, ML âm thầm bị hạ xuống advisory dù vừa "promote". Không ai biết.
- Promote trước khi kiểm gate: một lần retrain kém là mất model tốt đang chạy.

## Kiến trúc quyết định

**Tab**: giữ nguyên route `/reporting/dashboard` và hợp đồng `?feature=<id>`.
Thêm segmented control 1 click `[Quan sát] [Test]`:
- Quan sát → `?feature=0`
- Test → `?feature=22`
Panel nào thuộc Test: 22 (scan), 9 (batch), 3 (lab), 20 (stress).
Sidebar lọc theo tab đang mở. URL vẫn là nguồn sự thật.

**Automation** (backend):
- `POST /feedback/decision` — analyst xác nhận `fraud|safe` cho một ví, ghi
  `FeedbackLabel` (actor lấy từ token, không lấy từ body).
- `GET /feedback/labels` — đếm nhãn chưa dùng, trạng thái lần retrain gần nhất.
- `retrain()` mới: train từ **behaviour benchmark** (không phải dataset leak),
  tính `benchmark_validation`, **chỉ promote nếu đạt gate** (AUC ≥ 0.85,
  FP ≤ budget). Promote atomic: ghi thư mục version mới, kiểm tra, rồi mới đổi
  symlink; giữ model cũ nếu fail.
- Worker chỉ retrain khi có ≥ N nhãn mới.

## Chia việc cho 3 subagent (file không chồng lấn)

### Agent 1 — Backend automation + retrain correctness
Files: `ai/retrain_from_feedback.py`, `ai/feedback_retrain_worker.py`,
`backend/app/assistant_feedback.py`, `backend/app/main.py`,
`backend/tests/test_retrain_automation.py` (mới), `ai/tests/test_retrain_labels.py` (mới).

### Agent 2 — Workspace 2 tab + bỏ trade UI
Files: `web/ui/src/lib.rs`, `web/ui/src/components/shell.rs`,
`web/ui/src/features.rs`, `web/ui/src/pages/user.rs`, `web/ui/src/pages/mod.rs`,
`scripts/e2e_web.sh`, `web/ui/tests/workspace_tabs.rs` (mới).

### Agent 3 — Test workspace + dashboard clarity
Files: `web/ui/src/pages/lab.rs`, `web/ui/src/pages/dashboard.rs`,
`web/ui/src/components/panels/mod.rs`,
`web/ui/src/components/test_workspace/mod.rs` (mới),
`web/ui/tests/panel_registry.rs` (mới).

## Checkpoint
- [ ] `cargo test -p ui` xanh
- [ ] backend tests xanh trên PG tạm :55434
- [ ] `scripts/e2e_web.sh` xanh (đã bỏ /user/*)
- [ ] Playwright: chuyển tab 1 click, scan tay, batch, eval, không tràn ngang
- [ ] `check_no_nextjs.sh` xanh
