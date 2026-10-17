"use client";

import { useState } from "react";

/**
 * Operations-Console quick-action dropdown (Trade / Stress tabs).
 *
 * Previously this was a floating "Mở 3 tab" button that fired `window.open` on
 * mount (always popup-blocked -> only /trade ever opened) and spammed a silent
 * 1-tab popup on every reload. This version is a plain dropdown on the header:
 * each item opens its tab with a real click gesture, so popup-blockers can't
 * stop it. There is no auto-open on mount.
 *
 * To relocate this into the live-dashboard header bar itself (next to
 * Threat-Posture), swap the JSX return into the header right-section in
 * live-dashboard.tsx — kept as a standalone top-right dropdown to avoid editing
 * the 2.6k-line cockpit file blind.
 */

const COMPANION_TABS: { label: string; href: string }[] = [
  { label: "Trade Terminal", href: "/trade" },
  { label: "Stress Test", href: "/stress" },
];

function tryOpenTab(href: string): void {
  // '_blank' + noopener keeps companion tabs independent of the cockpit tab.
  window.open(href, "_blank", "noopener,noreferrer");
}

export default function DashboardAutoOpen() {
  const [open, setOpen] = useState(false);

  return (
    <div className="fixed top-4 right-4 z-[1000]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90"
        title="Mở tab Trade / Stress (Operations Console quick actions)"
      >
        Mở 3 tab (Trade + Stress)
      </button>

      {open && (
        <div className="mt-1 w-48 rounded-md border border-slate-600 bg-slate-800 text-slate-100 shadow-lg">
          {COMPANION_TABS.map((t) => (
            <button
              key={t.href}
              type="button"
              onClick={() => {
                tryOpenTab(t.href);
                setOpen(false);
              }}
              className="block w-full px-3 py-2 text-left text-xs hover:bg-slate-700 first:rounded-t-md last:rounded-b-md"
            >
              Mở {t.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              COMPANION_TABS.forEach((t) => tryOpenTab(t.href));
              setOpen(false);
            }}
            className="block w-full px-3 py-2 text-left text-xs font-semibold hover:bg-slate-700 border-t border-slate-600"
          >
            Mở cả 3 tab
          </button>
        </div>
      )}
    </div>
  );
}
