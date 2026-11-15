"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import {
  LiveIndicator, MetricCard, SLOBar, StatPill, formatPercent,
} from "../../dashboard-utils";
import type { FlowStats } from "@/lib/api";
import type {
  RoleDefinition, NodeEndpointItem, PipelineMetricItem, SloMetrics, DataIntegrityReport,
} from "../../dashboard-utils";

export interface SysAdminZoneProps {
  role: RoleDefinition;
  roleMetricCards: Array<{ label: string; value: string; hint: string; tone: string }>;
  flowChartData: Array<{ date: string; inflow: number; outflow: number; net: number }>;
  flowStats: FlowStats[];
  pipelineSummary: { total_points: number; avg_throughput_tps: number | null; avg_ingestion_latency_ms: number | null; avg_decode_latency_ms: number | null; last_block_number: number | null; } | null;
  sloMetrics: SloMetrics | null;
  pipelineMetrics: PipelineMetricItem[];
  diagnosticsLogs: Array<{ id?: string; timestamp: string; log_type: string; message: string; status_code?: number; endpoint?: string; details?: Record<string, unknown>; }>;
  dataIntegrity: DataIntegrityReport | null;
  nodeEndpoints: NodeEndpointItem[];
}

export default function SysAdminZone({
  role, roleMetricCards, flowChartData, flowStats, pipelineSummary, sloMetrics,
  pipelineMetrics, diagnosticsLogs, dataIntegrity, nodeEndpoints,
}: SysAdminZoneProps) {
  const [sysLogFilter, setSysLogFilter] = useState<string>("all");
  const [sysLogSearch, setSysLogSearch] = useState<string>("");

  const sysNodesList = useMemo(() => {
    if (nodeEndpoints.length === 0) return [];
    const sorted = [...nodeEndpoints].sort((a, b) => {
      const aIsAnvil = a.provider_name === "anvil_local" || a.endpoint_url?.includes("8545");
      const bIsAnvil = b.provider_name === "anvil_local" || b.endpoint_url?.includes("8545");
      if (aIsAnvil && !bIsAnvil) return -1;
      if (!aIsAnvil && bIsAnvil) return 1;
      return (a.priority || 0) - (b.priority || 0);
    });
    const seen = new Set<string>();
    const deduped: NodeEndpointItem[] = [];
    for (const ep of sorted) {
      const key = `${ep.provider_name}_${ep.chain}`;
      if (!seen.has(key)) { seen.add(key); deduped.push(ep); }
    }
    return deduped.slice(0, 6).map((n) => {
      const isAnvil = n.provider_name === "anvil_local" || n.endpoint_url?.includes("8545");
      return {
        name: isAnvil ? "Anvil Node (EVM Core)" : (n.provider_name || `Sentinel-${n.id.slice(0, 6)}`),
        protocol: isAnvil ? "JSON-RPC (8545)" : (n.protocol?.toUpperCase() || "WSS/RPC"),
        latency: typeof n.latency_ms === "number" ? `${n.latency_ms}ms` : "—",
        status: n.health_status?.toUpperCase() || "HEALTHY",
      };
    });
  }, [nodeEndpoints]);

  const sysPipelineSamples = useMemo(() => {
    if (pipelineMetrics.length === 0) return [];
    return pipelineMetrics.slice(0, 5);
  }, [pipelineMetrics]);

  const sysFilteredLogs = useMemo(() => {
    if (diagnosticsLogs.length === 0) return [];
    return diagnosticsLogs.filter((l) => {
      const matchesType = sysLogFilter === "all"
        || (sysLogFilter === "warn" && l.log_type.toLowerCase().includes("warn"))
        || (sysLogFilter === "error" && l.log_type.toLowerCase().includes("error"))
        || (sysLogFilter === "info" && l.log_type.toLowerCase().includes("info"));
      const matchesSearch = !sysLogSearch
        || l.message.toLowerCase().includes(sysLogSearch.toLowerCase())
        || (l.endpoint && l.endpoint.toLowerCase().includes(sysLogSearch.toLowerCase()));
      return matchesType && matchesSearch;
    });
  }, [diagnosticsLogs, sysLogFilter, sysLogSearch]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4 shrink-0">
        {roleMetricCards.map((card) => (
          <MetricCard key={card.label} label={card.label} value={card.value} hint={card.hint} accentClass={card.tone} />
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
        <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel shadow-sm flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak flex-wrap gap-2 shrink-0">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">Network Liquidity Flow</h4>
              <p className="text-xs text-text-muted">Inflow vs Outflow stream • Live telemetry window</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20 font-mono">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {flowStats.length > 0 ? "Live Snapshots" : "Pipeline Telemetry"} —
            </span>
          </div>
          <div className="flex-1 min-h-[180px] w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={flowChartData} margin={{ top: 10, right: 15, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.08)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ backgroundColor: "#12131A", borderColor: "rgba(255, 255, 255, 0.12)", borderRadius: "8px", color: "#E4E4E7", fontSize: "12px", boxShadow: "0 8px 24px rgba(0,0,0,0.5)" }} formatter={(value: number, name: string) => [`${value} ETH`, name]} />
                <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: "10px", fontSize: "11px" }} iconType="circle" />
                <Area type="monotone" dataKey="inflow" stroke="#6B7685" strokeWidth={1.5} fill="#6B7685" fillOpacity={0.06} name="Inflow" isAnimationActive={false} />
                <Area type="monotone" dataKey="outflow" stroke="#F0F3F6" strokeWidth={1.5} fill="#F0F3F6" fillOpacity={0.06} name="Outflow" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel shadow-sm flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">SLO & Latency Performance</h4>
              <p className="text-xs text-text-muted">Service level objectives & error budget burn</p>
            </div>
            <StatPill label="SLO" value={sloMetrics ? (sloMetrics.endpoint_health.error_budget_burn_pct < 30 ? "PASS" : "AT RISK") : "—"} tone={sloMetrics ? "success" : "warning"} />
          </div>
          <div className="space-y-3 pt-1">
            <div className="bg-bg-elevated/70 border border-border-weak p-2.5 rounded-md">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-medium text-text-muted">Ingest Latency (p95)</span>
                <StatPill label="ingest p95" value={`${sloMetrics ? sloMetrics.latency_slo.ingest_p95_ms.toFixed(0) : "—"}ms`} tone="up" />
              </div>
              <SLOBar label="Ingest p95" value={sloMetrics ? sloMetrics.latency_slo.ingest_p95_ms : 431} target={sloMetrics ? sloMetrics.latency_slo.ingest_target_ms : 500} />
            </div>
            <div className="bg-bg-elevated/70 border border-border-weak p-2.5 rounded-md">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-medium text-text-muted">Decode Latency (p95)</span>
                <StatPill label="decode p95" value={`${sloMetrics ? sloMetrics.latency_slo.decode_p95_ms.toFixed(0) : "—"}ms`} tone="up" />
              </div>
              <SLOBar label="Decode p95" value={sloMetrics ? sloMetrics.latency_slo.decode_p95_ms : 177} target={sloMetrics ? sloMetrics.latency_slo.decode_target_ms : 200} />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="bg-bg-elevated/70 border border-border-weak p-2 rounded-md">
                <div className="flex items-center gap-1 mb-1">
                  <LiveIndicator status={sloMetrics ? "success" : "info"} />
                  <span className="text-[10px] text-text-muted block">Error Budget Burn</span>
                </div>
                <span className="text-sm font-bold text-accent-green">{sloMetrics ? formatPercent(sloMetrics.endpoint_health.error_budget_burn_pct) : "0.0%"}</span>
              </div>
              <div className="bg-bg-elevated/70 border border-border-weak p-2 rounded-md">
                <div className="flex items-center gap-1 mb-1">
                  <LiveIndicator status={dataIntegrity ? "success" : "info"} />
                  <span className="text-[10px] text-text-muted block">Data Integrity</span>
                </div>
                <span className="text-sm font-bold text-accent-green">{dataIntegrity ? (dataIntegrity.overall_ok ? "ALL OK" : `${dataIntegrity.missing_controls.length} GAPs`) : "—"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-0">
        <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col gap-3">
          <div className="flex items-center justify-between pb-2 border-b border-border-weak mb-2">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">Node Topology</h4>
              <p className="text-[11px] text-text-muted">Bias detection • pipeline health • anomaly signals</p>
            </div>
            <StatPill label="nodes" value={`${nodeEndpoints?.length ?? 0}`} tone="up" />
          </div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {sysNodesList && sysNodesList.length === 0 ? (
              <div className="p-6 text-center text-text-muted text-xs">No live node topology detected.</div>
            ) : (
              <div className="space-y-2.5">
                {sysNodesList.map((node, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-all flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-text-primary truncate">{node.name}</span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">{node.status}</span>
                      </div>
                      <div className="text-text-primary truncate">{node.protocol}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <StatPill label="latency" value={node.latency} tone={node.latency === "—" ? "info" : "up"} />
                      <div className="text-[10px] text-text-muted flex items-center justify-between">
                        <span>{node.protocol}</span>
                        <span className={node.latency === "—" ? "text-text-muted font-bold" : "text-risk-orange font-bold"}>{node.latency}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between border-b border-border-weak mb-2 shrink-0">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">Live Pipeline Samples</h4>
              <p className="text-[11px] text-text-muted">Ingestion / decode / desync windows</p>
            </div>
            <StatPill label="drift" value={pipelineSummary ? `${pipelineSummary.avg_ingestion_latency_ms?.toFixed(0) ?? 0}ms` : "—"} tone="up" />
          </div>
          <div className="border border-border-weak rounded overflow-hidden mt-auto flex-1 min-h-0 flex flex-col">
            <div className="bg-bg-elevated/60 px-3 py-1.5 border-b border-border-weak text-[11px] font-mono font-semibold text-text-secondary flex items-center justify-between shrink-0">
              <span>LATEST PIPELINE SAMPLES</span>
              <span className="text-text-muted text-[10px]">Avg TPS: {pipelineSummary?.avg_throughput_tps != null ? pipelineSummary.avg_throughput_tps.toFixed(1) : "—"} APR</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
              {sysPipelineSamples.map((m: PipelineMetricItem, i: number) => (
                <div key={i} className="grid grid-cols-1 px-3 py-2.5 border-b border-border-weak text-[11px] font-mono">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-text-primary">{m.chain}</span>
                    <span className="text-text-muted">{m.block_number ?? "-"}</span>
                  </div>
                  <div className="flex items-center justify-between text-text-secondary">
                    <span>avg throughput: <strong>{m.throughput_tps?.toFixed(1) ?? "0.0"}</strong> tps</span>
                    <span className="text-[10px] text-text-muted shrink-0">{m.inserted_at ? new Date(m.inserted_at).toLocaleTimeString() : "—"}</span>
                  </div>
                </div>
              ))}
              {sysPipelineSamples.length === 0 && (<div className="p-6 text-center text-text-muted text-xs">No pipeline telemetry available.</div>)}
            </div>
          </div>
          <div className="flex items-center justify-start gap-3 mt-3 lg:mt-4">
            <div className="text-[11px] text-text-muted">
              <span className="text-accent-green mr-1">—</span>Drift
              <span className="ml-2 text-accent-amber mr-1">—</span>Cross-Validate
            </div>
          </div>
          <div className="overflow-y-auto flex-1 min-h-0 pr-1 mt-3">
            <div className="w-full px-3 py-2.5 text-[10px] font-mono text-text-secondary border border-border-weak rounded-lg bg-bg-elevated/30">
              <pre className="font-mono">{sloMetrics ? JSON.stringify(sloMetrics.latency_slo) : "{}"}</pre>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between pb-2">
              <h5 className="text-[11px] font-medium text-text-muted">Diagnostics Log</h5>
              <div className="flex items-center gap-2">
                <select value={sysLogFilter} onChange={(e) => setSysLogFilter(e.target.value)} className="h-7 w-auto rounded px-1.5 text-[10px] font-mono text-text-secondary border border-border-weak bg-bg-panel cursor-pointer">
                  <option value="all">ALL</option>
                  <option value="warn">WARN</option>
                  <option value="error">ERROR</option>
                  <option value="info">INFO</option>
                </select>
                <div className="relative min-w-[200px]">
                  <input type="text" value={sysLogSearch} onChange={(e) => setSysLogSearch(e.target.value)} placeholder="Search logs" className="h-7 w-full rounded-none border border-border-weak bg-bg-panel px-3 text-[11px] text-text-primary outline-none focus:border-border-weak" />
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 font-mono text-xs pr-1">
              {sysFilteredLogs.length === 0 ? (
                <div className="p-6 text-center text-text-muted text-xs">No diagnostics events matching filter criteria.</div>
              ) : (
                sysFilteredLogs.map((log, idx) => {
                  const isWarn = log.log_type?.toLowerCase().includes("warn");
                  const isError = log.log_type?.toLowerCase().includes("error");
                  return (
                    <div key={idx} className="p-2 rounded bg-bg-elevated/70 border border-border-weak hover:border-border-weak/80 transition-colors flex items-start justify-between gap-2 text-[11px]">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 mt-0.5", isError ? "bg-red-900/60 text-red-300 border border-red-600/80" : isWarn ? "bg-amber-900/60 text-amber-300 border border-amber-600/80" : "bg-info/60 text-info-300 border border-info-600/80")}>{(log.log_type ?? "log").toUpperCase()}</span>
                        <div className="min-w-0">
                          <div className="truncate">{log.message}</div>
                          {log.endpoint && (<div className="text-[10px] text-text-muted truncate">{log.endpoint}</div>)}
                        </div>
                      </div>
                      <span className="text-[10px] text-text-muted shrink-0">{new Date(log.timestamp || Date.now()).toLocaleTimeString()}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

