"use client";

import { useEffect, useState } from "react";

/**
 * Operator-cockpit tab opener.
 *
 * Khi người vận hành mở /reporting/dashboard, component này cố gắng tự động mở
 * thêm 2 tab kèm để thành 3 cửa sổ monitoring đồng thời:
 *   - /trade   (Trade Terminal)
 *   - /stress  (Traffic / Stress Test Control)
 *
 * Giới hạn trình duyệt: `window.open()` gọi ra BÊN NGOÀI một user gesture (mount
 * trang / reload) thường bị popup-blocker cản — nên phần auto chỉ là best-effort.
 * Luôn có nút "Mở 3 tab" + modal dự phòng: nếu popup bị chặn, người dùng mở từng
 * tab bằng một cú click thự sự (gesture) nên luôn mở được. `sessionStorage`
 * tránh gọi auto lại khi reload trong cùng một session.
 */

const COMPANION_TABS: { label: string; href: string }[] = [
  { label: "Trade", href: "/trade" },
  { label: "Stress", href: "/stress" },
];

function tryOpenTab(href: string): Window | null {
  // '_blank' + noopener để các tab chạy độc lập, không giữ tham chiếu tab cha.
  return window.open(href, "_blank", "noopener,noreferrer");
}

function openAllCompanions(): boolean {
  // Trả về true chỉ khi MỌP các tab đều mở được (không bị popup-blocker).
  return COMPANION_TABS.every((t) => tryOpenTab(t.href) !== null);
}

export default function DashboardAutoOpen() {
  const [showFallback, setShowFallback] = useState(false);

  // Best-effort auto-open một lần mỗi session. Popup-blocker thường ngăn nên
  // đây chỉ là phương án dự phòng; người dùng dùng nút "Mở 3 tab" để chắc chắn.
  useEffect(() => {
    if (sessionStorage.getItem("sentinelDashboardOpened") === "1") return;
    openAllCompanions();
    sessionStorage.setItem("sentinelDashboardOpened", "1");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenAll = () => {
    const ok = openAllCompanions();
    if (!ok) setShowFallback(true); // popup-blocked -> hiện modal dự phòng
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpenAll}
        className="fixed top-4 right-4 z-[1000] rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90"
        title="Mở tab Trade + Stress (nếu bị popup-blocker chặn, sẽ hiện modal dự phòng)"
      >
        Mở 3 tab (Trade + Stress)
      </button>

      {showFallback && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-80 rounded-lg border border-slate-600 bg-slate-800 p-5 text-slate-100 shadow-xl">
            <h3 className="mb-1 text-sm font-semibold">Trình duyệt đã chặn popup</h3>
            <p className="mb-4 text-xs opacity-75">
              Nhấn từng nút dưới đây để mở tab — mỗi nút là một thao tác người
              dùng nên luôn mở được dù có popup-blocker.
            </p>
            <div className="flex flex-col gap-2">
              {COMPANION_TABS.map((t) => (
                <button
                  key={t.href}
                  type="button"
                  onClick={() => {
                    tryOpenTab(t.href);
                    setShowFallback(false);
                  }}
                  className="rounded border border-slate-600 px-3 py-2 text-left text-sm hover:bg-slate-700"
                >
                  Mở {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowFallback(false)}
                className="mt-1 text-xs underline opacity-70 hover:opacity-100"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
