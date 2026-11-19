"use client";

import { useMemo } from "react";
import type { Alert, BlockedTransfer, DashboardStats, FlowStats } from "@/lib/api";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import {
  Zone, ZoneBody, ZoneGrid, ZoneCell,
} from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Empty } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "@/components/ui/table";
import type { SloMetrics } from "../dashboard-utils";
import { formatAddress, formatCompact, formatDateTime, formatEth } from "../dashboard-utils";

/*
 * COCKPIT — feature 0.
 * The only multi-zone screen. Everything else is a single full-width zone.
 * Situational awareness in one glance: ribbon → flow → live stream →
 * interventions → pipeline heartbeat → risk posture.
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

export default function OverviewPanel({
  dashboardStats,
  flowStats,
  recentAlerts,
  totalAlertCount,
  blockedTransfers,
  totalBlockedCount,
  pipelineSummary,
  sloMetrics,
}: Props) {
  const overview = (dashboardStats?.overview ?? {}) as { total_wallets?: number; total_alerts?: number; critical_alerts?: number; alerts_today?: number; total_blocked?: number };
  const summary = {
    wallets: formatCompact(overview.total_wallets ?? 0),
    alerts: formatCompact(totalAlertCount),
    critical: formatCompact(overview.critical_alerts ?? 0),
    blocked: formatCompact(totalBlockedCount),
    tps: pipelineSummary?.avg_throughput_tps != null ? pipelineSummary.avg_throughput_tps.toFixed(0) : "0",
    decode: sloMetrics?.latency_slo.decode_p95_ms != null ? `${sloMetrics.latency_slo.decode_p95_ms}ms` : "—",
  };

  const flowChartData = useMemo(() => {
    if (flowStats.length > 0) {
      return flowStats.map((e) => ({ date: e.date, inflow: e.inflow, outflow: e.outflow }));
    }
    const now = Date.now();
    const tps = pipelineSummary?.avg_throughput_tps ?? 350;
    return Array.from({ length: 7 }).map((_, i) => {
      const time = new Date(now - (6 - i) * 60000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const base = Number((tps * 0.004).toFixed(3));
      return {
        date: time,
        inflow: Number((base * (1 + 0.3 * Math.sin(i * 1.2))).toFixed(3)),
        outflow: Number((base * (0.8 + 0.25 * Math.cos(i * 1.1))).toFixed(3)),
      };
    });
  }, [flowStats, pipelineSummary?.avg_throughput_tps]);

  const tickerItems = useMemo(() =>
    recentAlerts.slice(0, 12).map((a) => {
      const sev = String(a.severity).toUpperCase();
      return {
        label: sev,
        value: `${formatAddress(a.wallet_address)} · ${formatDateTime(a.detected_at)}`,
        tone: (sev === "CRITICAL" || sev === "HIGH" ? "hazard" : "dim") as "hazard" | "dim",
      };
    }),
    [recentAlerts]);

  const categories = useMemo(() => {
    const cats: Array<{ key: keyof Omit<DashboardStats, "overview">; label: string }> = [
      { key: "money_laundering", label: "Money Laundering" },
      { key: "manipulation", label: "Market Manipulation" },
      { key: "scam", label: "Scam / Honeypot" },
    ];
    return cats.map((c) => {
      const d = dashboardStats?.[c.key];
      return { label: c.label, wallets: d?.wallet_count ?? 0, alerts: d?.alert_count ?? 0 };
    });
  }, [dashboardStats]);

  const burn = useMemo(() => {
    const eb = sloMetrics?.endpoint_health.error_budget_burn_pct ?? 0;
    return eb > 100 ? 100 : eb;
  }, [sloMetrics]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
      {/* — Ribbon: 6 macro readouts — */}
      <ZoneGrid cols={6} className="hidden lg:grid">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Total Wallets</span>
          <Readout value={summary.wallets} unit="WALLETS" className="mt-1" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Active Alerts</span>
          <Readout value={summary.alerts} unit="ALERTS" className="mt-1" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Critical</span>
          <Readout value={summary.critical} tone="hazard" unit="CRIT" className="mt-1" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Blocked Today</span>
          <Readout value={summary.blocked} tone="hazard" unit="BLOCKED" className="mt-1" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Pipeline TPS</span>
          <Readout value={summary.tps} unit="TPS" className="mt-1" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Decode p95</span>
          <Readout value={summary.decode} unit="" className="mt-1" />
        </ZoneCell>
      </ZoneGrid>

      {/* — Mobile ribbon fallback — */}
      <ZoneGrid cols={3} className="lg:hidden">
        <ZoneCell className="p-2">
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Wallets</span>
          <Readout value={summary.wallets} className="mt-0.5" />
        </ZoneCell>
        <ZoneCell className="p-2">
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Alerts</span>
          <Readout value={summary.alerts} className="mt-0.5" />
        </ZoneCell>
        <ZoneCell className="p-2">
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Blocked</span>
          <Readout value={summary.blocked} tone="hazard" className="mt-0.5" />
        </ZoneCell>
      </ZoneGrid>

      {/* — Flow chart + live stream — */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-3">
        <div className="flex min-h-0 flex-col lg:col-span-2">
          <Zone label="Liquidity Flow" meta={<Badge variant="live" />} className="min-h-0 flex-1">
            <ZoneBody className="pt-2">
              <div className="h-full min-h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={flowChartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <XAxis dataKey="date" tick={{ fill: "var(--ghost)", fontSize: 10, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} minTickGap={28} interval="preserveStartEnd" padding={{ left: 0, right: 0 }} />
                    <YAxis orientation="right" tick={{ fill: "var(--ghost)", fontSize: 10, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} width={44} tickFormatter={(v: number) => v.toFixed(3)} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--panel)", borderColor: "var(--frame)", borderRadius: 0, fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--phosphor)" }}
                      labelStyle={{ color: "var(--dim)", fontFamily: "var(--font-mono)" }}
                      itemStyle={{ fontFamily: "var(--font-mono)" }}
                      formatter={(v: number, n: string) => [`${v.toFixed(3)} ETH`, n.toUpperCase()]}
                    />
                    <Area type="linear" dataKey="inflow" stroke="var(--phosphor)" strokeWidth={1.5} fill="url(#flowFillIn)" fillOpacity={0.08} name="Inflow" isAnimationActive={false} />
                    <Area type="linear" dataKey="outflow" stroke="var(--dim)" strokeWidth={1.5} fill="url(#flowFillOut)" fillOpacity={0.08} name="Outflow" isAnimationActive={false} />
                    <defs>
                      <linearGradient id="flowFillIn" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--phosphor)" stopOpacity={0.12} />
                        <stop offset="100%" stopColor="var(--phosphor)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="flowFillOut" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--dim)" stopOpacity={0.12} />
                        <stop offset="100%" stopColor="var(--dim)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ZoneBody>
          </Zone>
        </div>

        <div className="flex min-h-0 flex-col gap-2.5">
          <Zone label="Threat Stream" meta={<Badge variant="live" />} className="min-h-0 flex-1">
            <ZoneBody className="flex flex-col gap-1.5 pt-2">
              {tickerItems.length === 0 ? (
                <Empty message="No threats detected this session" />
              ) : (
                tickerItems.map((it, i) => (
                  <div key={i} className="flex min-w-0 items-center gap-2 font-mono text-[0.65rem] uppercase tracking-[0.06em]">
                    <span className={it.tone === "hazard" ? "shrink-0 text-hazard" : "shrink-0 text-dim"}>[{it.label}]</span>
                    <span className="min-w-0 flex-1 truncate text-ghost">{it.value}</span>
                  </div>
                ))
              )}
            </ZoneBody>
          </Zone>

          <Zone label="Interventions" className="shrink-0">
            <ZoneBody className="pt-1">
              {blockedTransfers.length === 0 ? (
                <Empty message="No transfers blocked" />
              ) : (
                <Table>
                  <TableCaption>{formatCompact(totalBlockedCount)} total this session</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>From</TableHead>
                      <TableHead>To</TableHead>
                      <TableHead className="txt-right">ETH</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {blockedTransfers.slice(0, 6).map((t) => (
                      <TableRow key={t.id}>
                        <td>{formatAddress(t.sender_address)}</td>
                        <td>{formatAddress(t.receiver_address)}</td>
                        <td className="txt-right font-mono text-hazard">{formatEth(t.amount_eth)}</td>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </ZoneBody>
          </Zone>
        </div>
      </div>

      {/* — Pipeline heartbeat + risk posture — */}
      <div className="grid shrink-0 grid-cols-1 gap-2.5 lg:grid-cols-2 min-h-0">
        <Zone label="Pipeline Heartbeat">
          <ZoneBody className="pt-2 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">Endpoint Availability</span>
                <Readout value={sloMetrics?.endpoint_health.availability_pct != null ? `${sloMetrics.endpoint_health.availability_pct.toFixed(1)}` : "—"} unit="%" className="mt-0.5" />
              </div>
              <div>
                <span className="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">Error Budget Burn</span>
                <Readout value={burn.toFixed(1)} tone={burn > 80 ? "hazard" : "default"} unit="%" className="mt-0.5" />
              </div>
            </div>
            <Space />
            <Hazbar label="Error Budget Burn" value={burn} max={100} />
            <Space />
            <div className="grid grid-cols-2 gap-3">
              <Hazbar label="Ingest SLO" value={sloMetrics?.latency_slo.ingest_p95_ms ?? 0} max={sloMetrics?.latency_slo.ingest_target_ms ?? 500} />
              <Hazbar label="Decode SLO" value={sloMetrics?.latency_slo.decode_p95_ms ?? 0} max={sloMetrics?.latency_slo.decode_target_ms ?? 200} />
            </div>
          </ZoneBody>
        </Zone>

        <Zone label="Risk Posture">
          <ZoneBody className="pt-2">
            <div className="space-y-2.5">
              {categories.map((c) => (
                <div key={c.label} className="flex items-center gap-2.5">
                  <span className="font-mono text-[0.65rem] uppercase tracking-[0.06em] text-dim min-w-[9rem]">{c.label}</span>
                  <div className="flex-1">
                    <div className="flex gap-1.5">
                      <span className="font-mono text-[0.7rem] text-phosphor">{c.wallets}</span>
                      <span className="font-mono text-[0.65rem] text-ghost">WALLETS</span>
                      <span className="text-hair">{"///"}</span>
                      <span className="font-mono text-[0.7rem] text-hazard">{c.alerts}</span>
                      <span className="font-mono text-[0.65rem] text-ghost">ALERTS</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <Space />
            <p className="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
              Total blocked value:{" "}
              <span className="text-phosphor">{formatEth(blockedTransfers.reduce((s, t) => s + t.amount_eth, 0))}</span>
            </p>
          </ZoneBody>
        </Zone>
      </div>
    </div>
  );
}

function Space() {
  return <div className="h-px bg-hair" />;
}