"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { MessageSquare, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Readout } from "@/components/ui/readout";
import { ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { fetchDashboardStats } from "@/lib/api";

function AssistantPanel({ context }: { context: { overview: Record<string, number> } }) {
  const overview: Record<string, number> = context?.overview ?? {};
  const stats = [
    { label: "Wallets", value: overview?.total_wallets ?? 0, tone: "default" as const },
    { label: "Alerts", value: overview?.total_alerts ?? 0, tone: "default" as const },
    { label: "Critical", value: overview?.critical_alerts ?? 0, tone: "hazard" as const },
    { label: "Blocked", value: overview?.total_blocked ?? 0, tone: "hazard" as const },
  ];

  return (
    <div className="flex flex-col gap-3">
      <ZoneGrid cols={4} className="grid-cols-2 sm:grid-cols-4">
        {stats.map((stat) => (
          <ZoneCell key={stat.label} className="p-2.5">
            <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
              {stat.label}
            </span>
            <Readout value={stat.value} tone={stat.tone} className="mt-1.5" />
          </ZoneCell>
        ))}
      </ZoneGrid>

      <div className="border border-frame bg-panel">
        <div className="border-b border-frame px-3 py-2">
          <p className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-ghost">
            Assistant channel
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-4">
          <span className="h-1.5 w-1.5 shrink-0 bg-hazard" />
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.05em] text-dim">
            Ask anything about the console — query the operator channel.
          </p>
        </div>
        <div className="border-t border-frame px-3 py-2 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
          Model: sentinel-ops // read-only telemetry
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
        className="fixed bottom-5 right-5 z-[60] inline-flex h-12 w-12 items-center justify-center border border-hazard-hair bg-hazard-glass text-hazard transition-colors hover:bg-hazard hover:text-canvas"
        aria-label="Open assistant"
      >
        <MessageSquare className="h-5 w-5" strokeWidth={1.75} />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto border-frame bg-panel text-phosphor">
          <div className="mb-3 flex items-start justify-between gap-3 border-b border-frame pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Badge variant="live">Online</Badge>
                <p className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-ghost">
                  Global
                </p>
              </div>
              <h2 className="mt-1.5 text-phosphor">Operator Assistant</h2>
              <p className="mt-1 truncate font-mono text-[0.6rem] text-ghost">
                Context: {pathname}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setOpen(false)}
              className="shrink-0 text-ghost hover:text-phosphor"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <AssistantPanel context={{ overview: dashboardStats?.overview || {} }} />
        </DialogContent>
      </Dialog>
    </>
  );
}