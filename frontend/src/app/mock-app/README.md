# Mock App — Giả ứng dụng để test tính năng

Thư mục này chứa ứng dụng **giả lập (mock)** dùng để **test nhanh các tính năng** của
backend mà không cần backend thực. Hiện tại bao gồm:

- `test-env/` — trang môi trường test (`/mock-app/test-env`): giao diện mock gọi trực tiếp
  tới FastAPI backend (cổng 8000), dùng để kiểm tra `fetchTestUsers`,
  `fetchWalletBalance`, `fetchWalletStats`, v.v.

> Chạy riêng lẻ bằng `npm run dev` (không cần Docker). Route được tách ra khỏi `user/`
> để dễ quản lý tooling test.
