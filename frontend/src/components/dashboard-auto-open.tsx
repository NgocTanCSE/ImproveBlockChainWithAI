"use client";

import { useEffect } from "react";

/**
 * Operator cockpit auto-opener.
 *
 * Khi người vận hành mở /reporting/dashboard, tự động mở thêm 2 tab đi kèm:
 *   - /trade   (Trade Terminal)
 *   - /stress  (Traffic / Stress Test Control)
 * để thành 3 tab monitoring đồng thời.
 *
 * Lưu ý: trình duyệt chặn `window.open()` gọi không từ một user gesture (ví dụ
 * gõ trựng URL / reload). Do đó auto-open ở đây là *best-effort*; luôn có
 * nút fallback để người dùng 1-click mở 2 tab phụ trợ khi bị popup-blocker
 * ngăn. `sessionStorage` flag tránh tình trạng mở nhiều tab khi reload lại.
 */
const COMPANION_TABS = ["/trade", "/stress"];

function openCompanionTabs() {
  COMPANION_TABS.forEach((href) => {
    // '_blank' + noopener để các tab chạy độc lập, không giữ tham chiếu tab cha.
    window.open(href, "_blank", "noopener,noreferrer");
  });
}

export default function DashboardAutoOpen() {
  useEffect(() => {
    if (sessionStorage.getItem("sentinelDashboardOpened") === "1") return;
    openCompanionTabs();
    sessionStorage.setItem("sentinelDashboardOpened", "1");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <button
      type="button"
      onClick={openCompanionTabs}
      className="fixed top-4 right-4 z-[1000] rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90"
      title="Mở tab Trade + Stress (fallback nếu popup bị trình duyệt chặn)"
    >
      Mở 3 tab (Trade + Stress)
    </button>
  );
}
