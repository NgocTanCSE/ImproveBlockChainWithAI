"""Dynamic intent detection + enriched dashboard context for /assistant/chat.

This module complements `ai.security_analyst.SecurityAnalyst` (which answers with
an LLM) by providing the deterministic, context-rich answers used when the LLM
returns a low-quality answer. Every function is offline-first: it reads only the
`context` dict produced by `_build_enhanced_dashboard_context`.
"""
from __future__ import annotations

import logging
import re
import sys
from typing import Any, Dict, List

# app package (backend) must be importable for the model refs
sys.path.insert(0, __import__("os").path.dirname(
    __import__("os").path.abspath(__file__)) + "/backend")

from app.models.models import Alert, BlockedTransfer, Transaction, Wallet  # noqa: E402

logger = logging.getLogger(__name__)

_ACCOUNT_KEYWORDS = [
    "tao tai khoan", "dang ky", "register", "signup", "sign up",
    "tai khoan", "account", "login", "dang nhap", "mat khau",
    "quen mat khau",
]

_DASHBOARD_KEYWORDS = [
    "dashboard", "canh bao", "alerts", "metadata", "metrics",
    "thong ke", "tong quan", "overview", "flow", "chi phi",
    "risk", "rui ro", "feature", "cơ chế", "khung",
]

_OPERATIONAL_KEYWORDS = [
    "cach", "huong dan", "lam the nao", "mo khua", "khóa",
    "whitelist", "blacklist", "phe duyet", "compliance", "xác nhận",
    "kiem tra", "audit", "van hanh", "phan hoi", "sua", "trinh tu",
]


def _build_enhanced_dashboard_context(
    database_session: Any,
    role: str = "operator",
    wallet_address: str | None = None,
    screen_scope: str = "dashboard",
    org_id: str | None = None,
) -> Dict[str, Any]:
    """Build the enriched dashboard context used by the /assistant/chat endpoint.

    Mirrors the legacy `_build_dashboard_assistant_context` from the monolith
    while always attaching `role`, `screen_scope`, `generated_at`, `overview`,
    `flow_7d`, `top_risky_wallets` and the optional `wallet_focus`.
    """
    from datetime import datetime, timedelta, timezone

    now = datetime.now(timezone.utc)
    seven_days_ago = now - timedelta(days=7)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    total_wallets = 0
    total_alerts = 0
    critical_alerts = 0
    alerts_today = 0
    total_blocked = 0
    flow_7d: List[Dict[str, Any]] = []
    top_risky_wallets_payload: List[Dict[str, Any]] = []

    if database_session is not None:
        try:
            total_wallets = database_session.query(Wallet).count()
            total_alerts = database_session.query(Alert).count()
            critical_alerts = database_session.query(Alert).filter(Alert.severity == "CRITICAL").count()
            alerts_today = database_session.query(Alert).filter(Alert.detected_at >= today_start).count()
            total_blocked = database_session.query(BlockedTransfer).count()
        except Exception as a_error:
            logger.warning(f"Assistant alert counts query failed: {a_error}")
        try:
            flow_rows = (
                database_session.query(
                    Transaction.timestamp.label("date"),
                    Transaction.value.label("gross_value"),
                )
                .filter(Transaction.timestamp >= seven_days_ago)
                .all()
            )
            flow_7d = [
                {"date": str(row.date) if row.date else None, "gross_value_eth": 0, "tx_count": 1}
                for row in flow_rows
            ]
        except Exception as flow_error:
            logger.warning(f"Assistant flow_7d query failed: {flow_error}")
        try:
            top_risky = database_session.query(Wallet).order_by(Wallet.risk_score.desc()).limit(5).all()
            top_risky_wallets_payload = [
                {"address": w.address, "label": w.label, "risk_score": float(w.risk_score or 0),
                 "account_status": w.account_status} for w in top_risky
            ]
        except Exception as risky_error:
            logger.warning(f"Assistant top_risky_wallets query failed: {risky_error}")

    context: Dict[str, Any] = {
        "role": role,
        "screen_scope": screen_scope,
        "generated_at": now.isoformat(),
        "overview": {
            "total_wallets": total_wallets,
            "total_alerts": total_alerts,
            "critical_alerts": critical_alerts,
            "alerts_today": alerts_today,
            "total_blocked": total_blocked,
        },
        "flow_7d": flow_7d,
        "top_risky_wallets": top_risky_wallets_payload,
    }

    normalized_wallet = (wallet_address or "").lower().strip()
    if normalized_wallet:
        try:
            wallet = database_session.query(Wallet).filter(Wallet.address == normalized_wallet).first()
            wallet_tx_count = (database_session.query(Transaction.id).filter(
                (Transaction.from_address == normalized_wallet) | (Transaction.to_address == normalized_wallet)
            ).count())
            wallet_alert_count = database_session.query(Alert.id).filter(Alert.wallet_address == normalized_wallet).count()
            context["wallet_focus"] = {
                "address": normalized_wallet,
                "exists": wallet is not None,
                "risk_score": float(wallet.risk_score or 0.0) if wallet else 0.0,
                "account_status": wallet.account_status if wallet else None,
                "label": wallet.label if wallet else None,
                "transaction_count": int(wallet_tx_count),
                "alert_count": int(wallet_alert_count),
            }
        except Exception as wallet_focus_error:
            logger.warning(f"Assistant wallet_focus query failed: {wallet_focus_error}")
            context["wallet_focus"] = {
                "address": normalized_wallet, "exists": False, "risk_score": 0.0,
                "account_status": None, "label": None, "transaction_count": 0, "alert_count": 0,
            }

    return context


def _keyword_hit(keywords: List[str], message: str) -> bool:
    """Return True when any keyword is present in the (lowercased) message."""
    lowered = (message or "").lower()
    return any(k in lowered for k in keywords)


def _detect_question_intent(message: str, context: Dict[str, Any] | None = None) -> str:
    """Detect the use intent so `/assistant/chat` can dispatch the message.

    Returns one of:
      ``account_support`` - login / register / password / account issues
      ``dashboard_analytics`` - dashboards, metrics, charts, flow, risk overview
      ``operational_guidance`` - how-to, process, compliance, alerts, transactions
      ``open_domain`` - anything else (handled by the LLM or the system answer)
    """
    message = (message or "").strip().lower()
    if not message:
        return "account_support"
    if _keyword_hit(_ACCOUNT_KEYWORDS, message):
        return "account_support"
    if _keyword_hit(_DASHBOARD_KEYWORDS, message):
        return "dashboard_analytics"
    if _keyword_hit(_OPERATIONAL_KEYWORDS, message):
        return "operational_guidance"
    return "open_domain"


def _build_dynamic_account_support_answer(
    message: str, context: Dict[str, Any] | None = None, database_session: Any = None
) -> str:
    """Best-effort deterministic answer for account-related questions (offline)."""
    wallet = re.search(r"\b0x[a-fA-F0-9]{40}\b", message or "")
    lines = ["Sentinel Prime — hỗ trợ tài khoản", ""]
    if wallet:
        lines.append(
            f"- Địa chỉ {wallet.group(0)} có trong hệ thống: "
            f"chưa xác nhận được (trực tiếp). Liên hệ admin qua `/agent/risk`"
        )
    else:
        lines.append("- Câu hỏi chưa xác định địa chỉ ví rõ ràng. Vui lòng thêm wallet_address.")
    lines += [
        "",
        "Các bước tự xử lý:",
        "- Đăng nhập: liên hệ admin qua `/agent/risk` với wallet_address",
        "- Quên mật khẩu: reset tại tài khoản đăng nhập",
        "- Tạo tài khoản mới: liên hệ admin phân quyền (admin_or_analyst / operator)",
    ]
    return "\n".join(lines)


def _build_dynamic_dashboard_answer(message: str, context: Dict[str, Any] | None = None) -> str:
    """Best-effort deterministic answer for dashboard/analytics questions (offline)."""
    lines = ["Sentinel Prime — báo cáo dashboard", ""]
    overview = context.get("overview") if isinstance(context, dict) else None
    if overview:
        lines.append(
            f"- Tổng ví đang theo dõi: {overview.get('total_wallets', 0)}\n"
            f"- Tổng cảnh báo: {overview.get('total_alerts', 0)} (Critical {overview.get('critical_alerts', 0)})\n"
            f"- Cảnh báo hôm nay: {overview.get('alerts_today', 0)}\n"
            f"- Đã chặn giao dịch: {overview.get('total_blocked', 0)}"
        )
    else:
        lines.append("- Chưa có dữ liệu dashboard sẵn có (trực tiếp); vui lòng chọn mặt dữ liệu hoặc lọc.")
    focus = context.get("wallet_focus") if isinstance(context, dict) else None
    if focus:
        lines.append(
            f"- Ví tập trung: {focus.get('address', 'n/a')} | "
            f"Trạng thái: {focus.get('account_status', 'n/a')} | "
            f"Rủi ro: {focus.get('risk_score', 0.0):.1f}%"
        )
    lines += [
        "",
        "Gợi ý:",
        "- Hỏi dữ liệu theo ví: `/agent/risk <wallet_address>`",
        "- Hỏi dữ liệu tổng thể: `/statistics/dashboard`",
        "- Hỏi quá khứ hoạt động: `/wallet-history <wallet_address>`",
    ]
    return "\n".join(lines)


def _build_operational_guidance_answer(message: str, context: Dict[str, Any] | None = None) -> str:
    """Best-effort deterministic answer for operational guidance questions (offline)."""
    lines = ["Sentinel Prime — hướng dẫn vận hành", ""]
    if message and ("blacklist" in message.lower() or "kiểm tra" in message.lower() or "audit" in message.lower()):
        lines.append(
            "- Trang bị blacklist: admin mở khóa trong `/admin` hoặc api `/blacklist`.\n"
            "- Kiểm tra ví: `/agent/risk <wallet_address>` (offline, ML heuristic + LLM optional).\n"
            "- Audit giao dịch: `/wallet-history <wallet_address>`."
        )
    else:
        lines.append(
            "- Gợi ý hành động theo mức rủi ro (CRITICAL/HIGH/MEDIUM/LOW):\n"
            "- Rủi ro cao: block + phê duyệt (Phase 3 approval gate)\n"
            "- Rủi ro thấp: cảnh báo giám sát\n"
            "- Trust flow: `_build_enhanced_dashboard_context` + `/assistant/chat`.\n"
            "- Không hành động thay mặt người dùng: tất cả hành động đều yêu cầu phê duyệt."
        )
    lines += [
        "",
        "Thông tin thêm:",
        "- Xem kiến trúc: `/components` hoặc tài liệu hệ thống",
        "- Liên hệ: `/agent/risk` cho phân tích tự động",
    ]
    return "\n".join(lines)
