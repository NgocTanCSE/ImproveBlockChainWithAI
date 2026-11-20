"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Alert, BlockedTransfer, DashboardStats, FlowStats } from "@/lib/api";
import { cn } from "@/lib/utils";
import { KpiCell, KpiStrip, Panel, SkeletonRows } from "@/components/dashboard/dash-primitives";
import { Empty } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type SloMetrics,
  SeverityPill,
  formatAddress,
  formatCompact,
  formatDateTime,
  formatEth,
} from "../dashboard-utils";

/*
 * Live Overview — feature 0.
 *
 * One KPI strip, then a 8/4 split: the live stream on the left and two
 * equal-height operational panels on the right. Nothing is stretched to
 * fill the viewport; every panel ends where its content ends.
 */

type Props = {
  dashboardStats: DashboardStats | null;
  flowStats: FlowStats[];
  recentAlerts: Alert[];
  totalAlertCount: number;
  blockedTransfers: BlockedTransfer[];
  totalBlockedCount: number;
  pipelineSummary: { total_points: number; avg_throughput_tps: number | null; avg_ingestion_latency_ms: number | null; avg_decode_latency_ms: number | null; last_block_number: number | null } | null;
  sloMetrics: SloMetrics | null;
};

function titleCase(value: string | null | undefined): string {
  if (!value) return "Unknown";
  return value
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function Meter({ value, max, tone = "default" }: { value: number; max: number; tone?: "default" | "hazard" }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-1.5 w-full bg-hair" role="presentation">
      <div
        className={cn("h-full", tone === "hazard" ? "bg-hazard" : "bg-phosphor")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export default function OverviewPanel({
  flowStats,
  recentAlerts,
  totalAlertCount,
  blockedTransfers,
  totalBlockedCount,
  pipelineSummary,
  sloMetrics,
  dashboardStats,
}: Props) {
  const overview = (dashboardStats?.overview ?? {}) as {
    total_wallets?: number;
    total_alerts?: number;
    critical_alerts?: number;
    alerts_today?: number;
    total_blocked?: number;
  };

  const tps = pipelineSummary?.avg_throughput_tps ?? null;
  const decodeP95 = sloMetrics?.latency_slo.decode_p95_ms ?? null;
  const availability = sloMetrics?.endpoint_health.availability_pct ?? null;
  const burn = Math.min(100, sloMetrics?.endpoint_health.error_budget_burn_pct ?? 0);
  const ingestP95 = sloMetrics?.latency_slo.ingest_p95_ms ?? 0;
  const ingestTarget = sloMetrics?.latency_slo.ingest_target_ms ?? 500;
  const decodeTarget = sloMetrics?.latency_slo.decode_target_ms ?? 200;

  const stream = useMemo(
    () =>
      [...recentAlerts]
        .sort((a, b) => new Date(b.detected_at).getTime() - new Date(a.detected_at).getTime())
        .slice(0, 9),
    [recentAlerts],
  );

  const categories = useMemo(() => {
    const cats: Array<{ key: keyof Omit<DashboardStats, "overview">; label: string }> = [
      { key: "money_laundering", label: "Money laundering" },
      { key: "manipulation", label: "Market manipulation" },
      { key: "scam", label: "Scam / honeypot" },
    ];
    const rows = cats.map((c) => {
      const d = dashboardStats?.[c.key];
      return { label: c.label, wallets: d?.wallet_count ?? 0, alerts: d?.alert_count ?? 0 };
    });
    const max = Math.max(1, ...rows.map((r) => r.wallets));
    return { rows, max };
  }, [dashboardStats]);

  const blockedValue = useMemo(
    () => blockedTransfers.reduce((sum, t) => sum + Number(t.amount_eth || 0), 0),
    [blockedTransfers],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Population and intervention counters — one surface, divided. */}
      <KpiStrip>
        <KpiCell label="Total wallets" value={formatCompact(overview.total_wallets ?? 0)} hint="Monitored addresses" />
        <KpiCell label="Active alerts" value={formatCompact(totalAlertCount)} hint="All open signals" />
        <KpiCell
          label="Critical alerts"
          value={formatCompact(overview.critical_alerts ?? 0)}
          tone={(overview.critical_alerts ?? 0) > 0 ? "hazard" : "default"}
          hint="Requires immediate action"
        />
        <KpiCell
          label="Blocked transfers"
          value={formatCompact(totalBlockedCount)}
          tone={totalBlockedCount > 0 ? "hazard" : "default"}
          hint={`${formatEth(blockedValue)} held back`}
        />
        <KpiCell label="Pipeline throughput" value={tps != null ? tps.toFixed(0) : "—"} unit="TPS" hint="Average ingest rate" />
        <KpiCell
          label="Decode latency"
          value={decodeP95 != null ? String(Math.round(decodeP95)) : "—"}
          unit="ms"
          hint="p95 end-to-end"
        />
      </KpiStrip>

      {/* Live stream + operational posture. */}
      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <Panel
          title="Live threat stream"
          meta={`${formatCompact(totalAlertCount)} open`}
          className="xl:col-span-8"
          padded={false}
          bodyClassName="min-h-[360px]"
          actions={
            <Link
              href="/reporting/dashboard?feature=4"
              aria-label="Open alert queue"
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-dim transition-colors hover:text-phosphor"
            >
              <span className="hidden sm:inline">Open alert queue</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {stream.length === 0 && dashboardStats == null ? (
            <SkeletonRows rows={9} table />
          ) : stream.length === 0 ? (
            <Empty message="No alerts have been raised in the current window." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Wallet</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Risk</TableHead>
                  <TableHead className="text-right">Detected</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stream.map((alert) => (
                  <TableRow key={alert.alert_id}>
                    <TableCell className="font-mono text-[12.5px] text-phosphor">
                      {formatAddress(alert.wallet_address)}
                    </TableCell>
                    <TableCell>
                      <SeverityPill severity={alert.severity} />
                    </TableCell>
                    <TableCell className="text-[13px] text-dim">{titleCase(alert.alert_type)}</TableCell>
                    <TableCell className="text-right font-mono text-[12.5px] text-phosphor">
                      {Number(alert.risk_score || 0).toFixed(0)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] text-ghost">
                      {formatDateTime(alert.detected_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>

        <div className="flex flex-col gap-4 xl:col-span-4">
          <Panel title="Risk posture by category" className="flex-1">
            <div className="flex flex-col gap-5">
              {categories.rows.map((row) => (
                <div key={row.label} className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] text-phosphor">{row.label}</span>
                    <span className="font-mono text-[12px] text-dim">
                      {formatCompact(row.wallets)} wallets
                      <span className="mx-2 text-hair">/</span>
                      <span className={row.alerts > 0 ? "text-hazard" : "text-ghost"}>
                        {formatCompact(row.alerts)} alerts
                      </span>
                    </span>
                  </div>
                  <Meter value={row.wallets} max={categories.max} />
                </div>
              ))}
              {flowStats.length > 0 && (
                <div className="flex items-center justify-between border-t border-hair pt-3 text-[12px] text-dim">
                  <span>Flow samples (5 min)</span>
                  <span className="font-mono text-phosphor">{flowStats.length}</span>
                </div>
              )}
            </div>
          </Panel>

          <Panel title="Pipeline health" className="flex-1">
            <div className="grid grid-cols-2 gap-px bg-frame">
              <div className="bg-panel pr-4">
                <p className="kpi-label">Endpoint availability</p>
                <p className="mt-1.5 font-mono text-[24px] font-bold leading-none tracking-[-0.03em] text-phosphor">
                  {availability != null ? availability.toFixed(1) : "—"}
                  <span className="ml-1 font-sans text-[11.5px] font-normal text-ghost">%</span>
                </p>
              </div>
              <div className="bg-panel pl-4">
                <p className="kpi-label">Error budget burn</p>
                <p
                  className={cn(
                    "mt-1.5 font-mono text-[24px] font-bold leading-none tracking-[-0.03em]",
                    burn > 80 ? "text-hazard" : "text-phosphor",
                  )}
                >
                  {burn.toFixed(1)}
                  <span className="ml-1 font-sans text-[11.5px] font-normal text-ghost">%</span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="text-dim">Ingest latency (p95)</span>
                  <span className="font-mono text-phosphor">
                    {ingestP95} <span className="text-ghost">/ {ingestTarget} ms</span>
                  </span>
                </div>
                <Meter value={ingestP95} max={ingestTarget} tone={ingestP95 > ingestTarget ? "hazard" : "default"} />
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="text-dim">Decode latency (p95)</span>
                  <span className="font-mono text-phosphor">
                    {decodeP95 ?? 0} <span className="text-ghost">/ {decodeTarget} ms</span>
                  </span>
                </div>
                <Meter
                  value={decodeP95 ?? 0}
                  max={decodeTarget}
                  tone={(decodeP95 ?? 0) > decodeTarget ? "hazard" : "default"}
                />
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {/* Interventions are only a section when there is something to show. */}
      {blockedTransfers.length > 0 && (
        <Panel title="Blocked interventions" meta={`${formatCompact(totalBlockedCount)} this session`} padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead className="text-right">Risk</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {blockedTransfers.slice(0, 6).map((transfer) => (
                <TableRow key={transfer.id}>
                  <TableCell className="font-mono text-[12.5px] text-dim">
                    {formatAddress(transfer.sender_address)}
                  </TableCell>
                  <TableCell className="font-mono text-[12.5px] text-dim">
                    {formatAddress(transfer.receiver_address)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Badge variant={Number(transfer.risk_score || 0) >= 90 ? "critical" : "high"}>
                      {Number(transfer.risk_score || 0).toFixed(0)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-[12.5px] text-hazard">
                    {formatEth(transfer.amount_eth)}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-dim">
                    {titleCase(transfer.block_reason)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}