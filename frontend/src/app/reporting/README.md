# Reporting — Phần giao diện để báo cáo

Thư mục này chứa **giao diện báo cáo / vận hành (operations console)** cho admin,
được tách thành route riêng `/reporting/*`. Các trang:

- `/reporting/dashboard` — bảng điều khiển tổng quan.
- `/reporting/diagnostics` — chẩn đoán hệ thống.
- `/reporting/tracking` — theo dõi giao dịch.
- `/reporting/history` — lịch sử giao dịch/wallet.
- `/reporting/organizations` — quản lý tổ chức.
- `/reporting/reports` — báo cáo tổng hợp.

> Các thành phần UI dùng chung (`dashboard-utils.tsx`, `panels/`, `live-dashboard.tsx`)
> vẫn ở `src/components/` và được chia sẻ giữa cả `reporting/` và `user/`. Các gọi API
> `/api/admin/*` (qua proxy) **không thay đổi**.
