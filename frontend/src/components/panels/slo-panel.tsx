"use client";

import { EmptyState, MetricBlock, formatPercent } from "../dashboard-utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { cn } from "@/lib/utils";
import type { SloMetrics } from "../dashboard-utils";

function SloMeter({ label, value, target }: { label: string; value: number; target: number }) {
  const pct = target > 0 ? Math.min(100, Math.max(0, (value / target) * 100)) : 0;
  const over = value > target;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="text-dim">{label}</span>
        <span className="font-mono text-phosphor">
          {value.toFixed(0)} <span className="text-ghost">/ {target.toFixed(0)} ms</span>
        </span>
      </div>
      <div className="h-1.5 w-full bg-hair">
        <div className={cn("h-full", over ? "bg-hazard" : "bg-phosphor")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function SloPanel({ sloMetrics }: { sloMetrics: SloMetrics | null }) {
  if (!sloMetrics) {
    return <Zone><ZoneBody><EmptyState message="SLO metrics are not available from the backend right now." /></ZoneBody></Zone>;
  }

  const { endpoint_health: health, latency_slo: latency } = sloMetrics;

  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-5">
        <ZoneGrid cols={4} className="grid-cols-2 md:grid-cols-4">
          <ZoneCell><MetricBlock label="Availability" value={formatPercent(health.availability_pct)} helper={`${health.healthy_active}/${health.active} active endpoints healthy`} tone="teal" /></ZoneCell>
          <ZoneCell><MetricBlock label="Error budget burn" value={formatPercent(health.error_budget_burn_pct)} helper="Current window" tone="teal" /></ZoneCell>
          <ZoneCell><MetricBlock label="Ingest p95" value={`${latency.ingest_p95_ms.toFixed(0)} ms`} helper={`Target ${latency.ingest_target_ms.toFixed(0)} ms`} tone="teal" /></ZoneCell>
          <ZoneCell><MetricBlock label="Decode p95" value={`${latency.decode_p95_ms.toFixed(0)} ms`} helper={`Target ${latency.decode_target_ms.toFixed(0)} ms`} tone="teal" /></ZoneCell>
        </ZoneGrid>

        <div className="grid gap-5 md:grid-cols-2">
          <SloMeter label="Ingest latency (p95)" value={latency.ingest_p95_ms} target={latency.ingest_target_ms} />
          <SloMeter label="Decode latency (p95)" value={latency.decode_p95_ms} target={latency.decode_target_ms} />
        </div>

        <p className="border-t border-hair pt-3 text-[12px] text-ghost">
          {health.healthy_active} of {health.active} endpoints healthy · error budget burn {formatPercent(health.error_budget_burn_pct)}
        </p>
      </ZoneBody>
    </Zone>
  );
}

export default SloPanel;