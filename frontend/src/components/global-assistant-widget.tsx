"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { fetchDashboardStats } from "@/lib/api";

function AssistantPanel({ context }: { context: { overview: Record<string, number> } }) {
  const overview: Record<string, number> = context?.overview ?? {};
  const stats = [
    { label: "Wallets", value: overview?.total_wallets ?? 0 },
    { label: "Alerts", value: overview?.total_alerts ?? 0 },
    { label: "Critical", value: overview?.critical_alerts ?? 0 },
    { label: "Blocked", value: overview?.total_blocked ?? 0 },
  ];

  return (
    <div className="flex flex-col gap-3 rounded-none border border-hair bg-panel p-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-[0.2em] text-ghost">Live channel</p>
        <p className="text-sm text-phosphor">Unified console assistant</p>
      </div>

      <div className="grid grid-cols-4 gap-3 mt-2">
        {stats.map((stat) => (
          <div key={stat.label} className="flex flex-col items-center gap-1 rounded-none bg-elev border border-hair px-2 py-2">
            <span className="text-lg font-bold text-phosphor">{stat.value}</span>
            <span className="text-[10px] uppercase tracking-wider text-ghost">{stat.label}</span>
          </div>
        ))}
      </div>

      <div className="mt-2 pt-3 border-t border-hair">
        <p className="text-[11px] uppercase tracking-[0.2em] text-ghost mb-2">Assistant</p>
        <div className="flex items-center gap-2 rounded-none bg-deck border border-frame px-3 py-2">
          <span className="text-xs text-dim">Ask anything about the console</span>
        </div>
      </div>
    </div>
  );
}

export default function GlobalAssistantWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const { data: dashboardStats } = useQuery({
    queryKey: ["assistant-dashboard-stats"],
    queryFn: () => fetchDashboardStats(),
    enabled: open,
    staleTime: 30_000,
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-[60] inline-flex h-14 w-14 items-center justify-center rounded-none border border-hair bg-elev text-phosphor transition"
        aria-label="Open assistant"
      >
        <MessageCircle className="h-6 w-6" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto border-hair bg-panel text-phosphor">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.28em] text-ghost">Assistant</p>
              <h2 className="mt-1 text-xl font-semibold text-phosphor">Global Operator Assistant</h2>
              <p className="mt-1 text-sm text-ghost">Available across the whole app · {pathname}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setOpen(false)}
              className="text-ghost hover:bg-elev hover:text-phosphor"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          <AssistantPanel context={{ overview: dashboardStats?.overview || {} }} />
        </DialogContent>
      </Dialog>
    </>
  );
}
