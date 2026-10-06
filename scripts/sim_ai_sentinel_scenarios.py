"""Demo scenarios for the Blockchain AI Sentinel (no-auth mode).

Runs three AI-detection scenarios against the local backend API:
  1. Scam prevention  -> POST /protected-transfer to a HIGH-RISK/FROZEN wallet
                         (expect status=blocked, blocked by the risk engine).
  2. AI risk warning  -> POST /protected-transfer to a MEDIUM-RISK wallet
                         (expect status=warning), then re-POST with
                         confirm_risk=true to exercise the 3-strike flow.
  3. AI analysis      -> GET /analyze/<address> for a deep threat report.

Auth flow was removed from the backend (no-auth mode), so this demo no longer
logs in / registers a bot. The sender is a real funded wallet (fetched from
GET /accounts), and the receivers are real DB wallets picked by risk tier.

Aligned with the current /protected-transfer schema:
  ProtectedTransferRequest = from_wallet_id / to_wallet_id / to_address /
                              amount_eth / confirm_risk / chain / asset
and the real response shape (HTTP 200 + status = blocked | warning | success).
"""

import os
import json
import time
import random
import requests

API_URL = os.getenv("API_URL", "http://127.0.0.1:8000")

# An unknown-ish address used only for the free-form AI analysis scenario.
UNKNOWN_WALLET = "0x1111111111111111111111111111111111111111"


class Colors:
    HEADER = '\033[95m'
    OKBLUE = '\033[94m'
    OKCYAN = '\033[96m'
    OKGREEN = '\033[92m'
    WARNING = '\033[93m'
    FAIL = '\033[91m'
    ENDC = '\033[0m'
    BOLD = '\033[1m'


def print_step(msg):
    print(f"\n{Colors.OKCYAN}{Colors.BOLD}▶ {msg}{Colors.ENDC}")


def print_result(data, success=True):
    color = Colors.OKGREEN if success else Colors.FAIL
    print(f"{color}{json.dumps(data, indent=2, ensure_ascii=False)}{Colors.ENDC}")


def wait(seconds=3):
    print(f"{Colors.WARNING}Wait {seconds}s...{Colors.ENDC}")
    time.sleep(seconds)


def load_wallet_pool():
    """Merge funded accounts (/accounts, has balance+risk) with high-risk wallets
    (/wallets, exposes frozen/blacklisted). Deduplicated by address (lower-cased).
    Each entry: {address, balance_eth, risk_score, account_status}."""
    pool = {}
    try:
        r = requests.get(f"{API_URL}/accounts?limit=100", timeout=10)
        for w in r.json():
            if isinstance(w, dict) and w.get("address"):
                pool[w["address"].lower()] = {
                    "address": w.get("address"),
                    "balance_eth": float(w.get("balance_eth", 0) or 0),
                    "risk_score": float(w.get("risk_score", 0) or 0),
                    "account_status": w.get("account_status", "active"),
                }
    except Exception as e:
        print(f"{Colors.WARNING}Cảnh báo: GET /accounts thất bại: {e}{Colors.ENDC}")
    try:
        r = requests.get(f"{API_URL}/wallets?limit=200", timeout=10)
        for w in r.json().get("wallets", []):
            if not isinstance(w, dict) or not w.get("address"):
                continue
            key = w["address"].lower()
            entry = pool.setdefault(key, {"address": w.get("address"),
                                          "balance_eth": 0.0,
                                          "risk_score": 0.0,
                                          "account_status": w.get("account_status", "unknown")})
            entry["risk_score"] = max(entry["risk_score"], float(w.get("risk_score", 0) or 0))
            if w.get("account_status") in ("frozen", "suspended", "blacklisted"):
                entry["account_status"] = w["account_status"]
    except Exception as e:
        print(f"{Colors.WARNING}Cảnh báo: GET /wallets thất bại: {e}{Colors.ENDC}")
    return list(pool.values())


def _transfer(sender_wallet, to_address, amount_eth, confirm_risk=False):
    """POST /protected-transfer (no-auth). Returns (status_code, json|text)."""
    payload = {
        "from_wallet_id": sender_wallet,
        "to_wallet_id": to_address,            # find_wallet() resolves by address
        "to_address": to_address,
        "amount_eth": amount_eth,
        "confirm_risk": confirm_risk,
        "chain": "ethereum",
        "asset": "ETH",
    }
    resp = requests.post(f"{API_URL}/protected-transfer", json=payload,
                         headers={}, timeout=20)
    try:
        return resp.status_code, resp.json()
    except ValueError:
        return resp.status_code, {"text": resp.text}


def pick_sender(pool):
    candidates = [w for w in pool
                  if w["account_status"] not in ("suspended", "frozen")
                  and w["balance_eth"] > 5]
    return random.choice(candidates)["address"] if candidates else None


def pick_high_risk_receiver(pool):
    risky = [w for w in pool
             if w["risk_score"] >= 80
             or w["account_status"] in ("frozen", "suspended", "blacklisted")]
    return random.choice(risky)["address"] if risky else None


def pick_medium_risk_receiver(pool):
    medium = [w for w in pool
              if 50 <= w["risk_score"] < 80
              and w["account_status"] not in ("frozen", "suspended")]
    return random.choice(medium)["address"] if medium else None


def demo_scam_prevention(sender_wallet, malicious_receiver):
    print_step("KỊCH BẢN 1: Ngăn chặn chuyển khoản đến ví đã biết rủi ro cao / bị blacklist")
    print(f"Người gửi: {sender_wallet} | Người nhận: {malicious_receiver}")
    print("Đang gọi POST /protected-transfer... (Blacklist + AI đang phân tích...)")
    code, data = _transfer(sender_wallet, malicious_receiver, 1.5, confirm_risk=False)
    status = data.get("status") if isinstance(data, dict) else None
    if code == 200 and status == "blocked":
        print_result(data, success=True)
        print(f"{Colors.OKGREEN}✓ THÀNH CÔNG: Hệ thống đã CHẶN giao dịch tới ví rủi ro cao.{Colors.ENDC}")
    else:
        print_result(data, success=False)
        print(f"{Colors.FAIL}❌ Nhận status={status} (HTTP {code}); ví nhận có thể chưa bị blacklist.{Colors.ENDC}")


def demo_ai_risk_warning(sender_wallet, medium_risk_receiver):
    print_step("KỊCH BẢN 2: Cảnh báo rủi ro AI & hệ thống 3-strike")
    print(f"Người gửi: {sender_wallet} | Người nhận: {medium_risk_receiver} (rủi ro 50-80%)")
    print("Đang gọi POST /protected-transfer... (AI đang phân tích...)")
    code, data = _transfer(sender_wallet, medium_risk_receiver, 5.0, confirm_risk=False)
    status = data.get("status") if isinstance(data, dict) else None

    if code == 200 and status == "warning":
        print_result(data, success=True)
        print(f"{Colors.OKGREEN}✓ THÀNH CÔNG: AI phát hiện rủi ro -> đưa cảnh báo (3-strike).{Colors.ENDC}")
        wait(4)
        print("Mô phỏng người dùng xác nhận nguy cơ (confirm_risk=true)...")
        code2, data2 = _transfer(sender_wallet, medium_risk_receiver, 5.0, confirm_risk=True)
        print_result(data2, success=True)
        status2 = data2.get("status") if isinstance(data2, dict) else None
        if status2 == "success":
            print(f"{Colors.OKGREEN}✓ Giao dịch đã tiến hành; cảnh báo đã ghi nhận (Warning #{data2.get('warning_count')}).{Colors.ENDC}")
        elif status2 == "blocked":
            print(f"{Colors.WARNING}→ Tài khoản bị tạm khóa sau 3 cảnh báo (auto-suspend).{Colors.ENDC}")
        else:
            print(f"{Colors.FAIL}❌ Trạng thái không mong đợi sau xác nhận: {status2}.{Colors.ENDC}")
    else:
        print_result(data, success=False)
        print(f"{Colors.WARNING}→ Không nhận được 'warning' (status={status}, HTTP {code}); "
              f"wallets rủi ro trung bình chưa có trong DB lúc này.{Colors.ENDC}")


def demo_ai_analysis_report():
    print_step("KỊCH BẢN 3: Báo cáo phân tích mối đe dọa AI chuyên sâu")
    print(f"Mục tiêu: {UNKNOWN_WALLET}")
    print("Đang gọi GET /analyze/<address>... (AI đang tạo báo cáo...)")
    try:
        resp = requests.get(f"{API_URL}/analyze/{UNKNOWN_WALLET}", headers={}, timeout=60)
        data = resp.json()
        print_result(data, success=True)
        print(f"{Colors.OKGREEN}✓ THÀNH CÔNG: Công cụ AI đã cung cấp thông tin phân tích chi tiết.{Colors.ENDC}")
    except Exception as e:
        print(f"{Colors.FAIL}Lỗi: {e}{Colors.ENDC}")


def main():
    print(f"{Colors.HEADER}{Colors.BOLD}===================================================={Colors.ENDC}")
    print(f"{Colors.HEADER}{Colors.BOLD}   BLOCKCHAIN AI SENTINEL - TRÌNH CHẠY DEMO TỰ ĐỘNG  {Colors.ENDC}")
    print(f"{Colors.HEADER}{Colors.BOLD}===================================================={Colors.ENDC}")

    while True:
        try:
            pool = load_wallet_pool()
            if not pool:
                print(f"{Colors.FAIL}Không tải được danh sách ví từ API. Thử lại sau 10s...{Colors.ENDC}")
                time.sleep(10)
                continue

            sender = pick_sender(pool)
            malicious = pick_high_risk_receiver(pool)
            medium = pick_medium_risk_receiver(pool)

            if not sender:
                print(f"{Colors.FAIL}Không có ví được funding để làm người gửi.{Colors.ENDC}")
            else:
                print(f"\n[{time.strftime('%H:%M:%S')}] --- Chu kỳ demo (sender={sender[:10]}...) ---")
                if malicious:
                    demo_scam_prevention(sender, malicious)
                else:
                    print(f"{Colors.WARNING}(thiếu ví rủi ro cao trong DB -> bỏ qua Kịch bản 1){Colors.ENDC}")
                wait(5)

                if medium:
                    demo_ai_risk_warning(sender, medium)
                else:
                    print(f"{Colors.WARNING}(thiếu ví rủi ro trung bình trong DB -> bỏ qua Kịch bản 2){Colors.ENDC}")
                wait(5)

            demo_ai_analysis_report()
            print(f"{Colors.OKGREEN}Chu kỳ demo hoàn thành.{Colors.ENDC}")
        except Exception as e:
            print(f"{Colors.FAIL}Lỗi chu kỳ demo: {e}{Colors.ENDC}")

        print(f"{Colors.OKCYAN}Nghỉ 60s trước chu kỳ tiếp theo...{Colors.ENDC}")
        time.sleep(60)


if __name__ == "__main__":
    main()
