"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Alert } from "@/lib/api";
import type { AlertsSummary } from "../dashboard-utils";
import { CHART_THEME, TablePager, formatAddress, formatDateTime, SeverityPill, countBy, MetricBlock, formatCompact } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { ShieldAlert, Activity, Search } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";
import { SkeletonRows } from "@/components/dashboard/dash-primitives";
import Link from "next/link";

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function AlertQueuePanel({
  alerts,
  totalCount,
  alertsSummary,
  contextQuery,
  isLoading = false,
}: {
  alerts: Alert[];
  totalCount: number;
  alertsSummary: AlertsSummary | null;
  contextQuery: string;
  isLoading?: boolean;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"time" | "severity" | "wallet" | "type">("time");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const pageSizeOptions = [10, 20, 50];
  const [selectedAlert, setSelectedAlert] = useState<Alert | null>(null);

  const sortedAlerts = useMemo(() => {
    const filtered = alerts.filter((alert) => {
      const matchesSeverity = severityFilter === "all" || String(alert.severity).toLowerCase() === severityFilter.toLowerCase();
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        alert.alert_type.toLowerCase().includes(keyword) ||
        alert.wallet_address.toLowerCase().includes(keyword) ||
        alert.message.toLowerCase().includes(keyword);
      return matchesSeverity && matchesKeyword;
    });

    return [...filtered].sort((left, right) => {
      const multiplier = sortDir === "asc" ? 1 : -1;
      if (sortBy === "severity") return left.severity.localeCompare(right.severity) * multiplier;
      if (sortBy === "wallet") return left.wallet_address.localeCompare(right.wallet_address) * multiplier;
      if (sortBy === "type") return left.alert_type.localeCompare(right.alert_type) * multiplier;
      return (new Date(left.detected_at).getTime() - new Date(right.detected_at).getTime()) * multiplier;
    });
  }, [alerts, searchTerm, severityFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(Math.max(totalCount, sortedAlerts.length) / pageSize));
  const pagedAlerts = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return sortedAlerts.slice(startIndex, startIndex + pageSize);
  }, [page, sortedAlerts, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function onSort(column: "time" | "severity" | "wallet" | "type") {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(column);
    setSortDir(column === "time" ? "desc" : "asc");
  }

  const severityCounts = countBy(alerts, (entry) => entry.severity);
  const counts = {
    CRITICAL: alertsSummary?.critical ?? severityCounts.CRITICAL ?? 0,
    HIGH: alertsSummary?.high ?? severityCounts.HIGH ?? 0,
    MEDIUM: alertsSummary?.medium ?? severityCounts.MEDIUM ?? 0,
    LOW: alertsSummary?.low ?? severityCounts.LOW ?? 0,
  };

  const totalAlerts = counts.CRITICAL + counts.HIGH + counts.MEDIUM + counts.LOW;

  const severityData = useMemo(() => [
    { name: "CRITICAL", label: "Critical", value: counts.CRITICAL, color: "var(--hazard)" },
    { name: "HIGH", label: "High", value: counts.HIGH, color: "var(--phosphor)" },
    { name: "MEDIUM", label: "Medium", value: counts.MEDIUM, color: "var(--dim)" },
    { name: "LOW", label: "Low", value: counts.LOW, color: "var(--ghost)" },
  ], [counts.CRITICAL, counts.HIGH, counts.MEDIUM, counts.LOW]);

  const threatTypeColors = ["var(--hazard)", "var(--phosphor)", "var(--dim)", "var(--dim)", "var(--dim)", "var(--dim)", "var(--dim)", "var(--hazard-dim)"];
  const threatTypeData = useMemo(() => {
    const typeMap: Record<string, number> = {};
    alerts.forEach((a) => {
      const formatted = (a.alert_type || "UNKNOWN")
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());
      typeMap[formatted] = (typeMap[formatted] || 0) + 1;
    });

    return Object.entries(typeMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [alerts]);

  const topThreat = threatTypeData.length > 0 ? threatTypeData[0].name : "None";
  const criticalPct = totalAlerts > 0 ? Math.round((counts.CRITICAL / totalAlerts) * 100) : 0;

  return (
    <>
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell>
            <MetricBlock label="Total threat alerts" value={formatCompact(totalAlerts)} helper="All monitored signals" tone="teal" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Critical severity" value={`${counts.CRITICAL} (${criticalPct}%)`} helper="Requires immediate action" tone="amber" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Top attack vector" value={titleCase(topThreat)} helper={`${threatTypeData[0]?.value ?? 0} instances identified`} tone="slate" compact />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Attack categories" value={formatCompact(threatTypeData.length)} helper="Distinct threat patterns" tone="teal" />
          </ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Input
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              placeholder="Search alert type, wallet or text"
              className="pl-7"
            />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <select
            value={severityFilter}
            onChange={(event) => { setSeverityFilter(event.target.value); setPage(1); }}
            className="terminal-input w-auto"
          >
            <option value="all">All severity</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        {/* — Charts — distribution on the left, vectors on the right. */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <section className="min-w-0">
            <div className="flex items-center justify-between gap-3 border-b border-hair pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-dim" />
                <h3 className="text-[13.5px] font-semibold text-phosphor">Severity breakdown</h3>
              </div>
              <span className="font-mono text-[12px] text-ghost">{formatCompact(totalAlerts)} alerts</span>
            </div>
            <div className="h-[220px] w-full pt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={severityData} margin={{ top: 18, right: 8, left: -22, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: CHART_THEME.grid }} />
                  <YAxis tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                    contentStyle={{
                      backgroundColor: CHART_THEME.tooltipBg,
                      borderColor: CHART_THEME.tooltipBorder,
                      borderRadius: 0,
                      color: CHART_THEME.text,
                      fontSize: "12px",
                    }}
                    formatter={(value: number, name: string) => [`${value} alerts (${totalAlerts > 0 ? Math.round((value / totalAlerts) * 100) : 0}%)`, name]}
                  />
                  <Bar dataKey="value" radius={[0, 0, 0, 0]} maxBarSize={88} label={{ position: "top", fill: CHART_THEME.text, fontSize: 11 }}>
                    {severityData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="min-w-0">
            <div className="flex items-center justify-between gap-3 border-b border-hair pb-2.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-dim" />
                <h3 className="text-[13.5px] font-semibold text-phosphor">Top attack vectors</h3>
              </div>
              <span className="font-mono text-[12px] text-ghost">By alert volume</span>
            </div>
            <div className="h-[220px] w-full pt-3">
              {threatTypeData.length <= 1 ? (
                threatTypeData.length === 1 ? (
                  <div className="flex h-full flex-col items-start justify-center gap-3 pl-1">
                    <span className="font-mono text-[40px] font-bold leading-none tracking-[-0.04em] text-hazard">
                      {formatCompact(threatTypeData[0].value)}
                    </span>
                    <div className="flex flex-col gap-1">
                      <span className="text-[14px] font-medium text-phosphor">{titleCase(threatTypeData[0].name)}</span>
                      <span className="text-[12.5px] text-ghost">
                        All classified alerts share one vector in this window.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center font-mono text-[13px] text-ghost">No threat classification data available</div>
                )
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={threatTypeData} layout="vertical" margin={{ top: 4, right: 34, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} horizontal={false} />
                    <XAxis type="number" tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: CHART_THEME.grid }} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" tick={{ fill: CHART_THEME.text, fontSize: 11 }} tickLine={false} axisLine={false} width={120} />
                    <Tooltip
                      cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                      contentStyle={{
                        backgroundColor: CHART_THEME.tooltipBg,
                        borderColor: CHART_THEME.tooltipBorder,
                        borderRadius: 0,
                        color: CHART_THEME.text,
                        fontSize: "12px",
                      }}
                      formatter={(value: number) => [`${value} detections`, "Volume"]}
                    />
                    <Bar dataKey="value" radius={[0, 0, 0, 0]} maxBarSize={24} label={{ position: "right", fill: CHART_THEME.text, fontSize: 11 }}>
                      {threatTypeData.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={threatTypeColors[index % threatTypeColors.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        </div>

        {/* — Alert table — */}
        <div className="shrink-0 overflow-x-auto">
          {isLoading && pagedAlerts.length === 0 ? (
            <SkeletonRows rows={10} className="px-0 py-1" />
          ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" onClick={() => onSort("wallet")} className="hover:text-phosphor">Wallet</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("severity")} className="hover:text-phosphor">Severity</button></TableHead>
                <TableHead className="hidden sm:table-cell"><button type="button" onClick={() => onSort("type")} className="hover:text-phosphor">Type</button></TableHead>
                <TableHead className="hidden md:table-cell"><button type="button" onClick={() => onSort("time")} className="hover:text-phosphor">Time</button></TableHead>
                <TableHead className="text-right">Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedAlerts.map((alert) => (
                <tr key={alert.alert_id} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[12.5px]">{formatAddress(alert.wallet_address)}</TableCell>
                  <TableCell><SeverityPill severity={alert.severity} /></TableCell>
                  <TableCell className="hidden font-mono text-[12.5px] text-ghost sm:table-cell">{alert.alert_type.replace(/_/g, " ").toLowerCase()}</TableCell>
                  <TableCell className="hidden font-mono text-[12.5px] text-dim md:table-cell">{formatDateTime(alert.detected_at)}</TableCell>
                  <TableCell className="text-right">
                    <button type="button" onClick={() => setSelectedAlert(alert)} className="text-dim hover:text-phosphor text-[12.5px] font-mono">Details</button>
                  </TableCell>
                </tr>
              ))}
              {pagedAlerts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-ghost">No alerts match current filters.</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
          )}
        </div>

        <TablePager
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
          onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          itemCount={Math.max(totalCount, sortedAlerts.length)}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </ZoneBody>
    </Zone>

      <DetailDialog
        open={selectedAlert !== null}
        onClose={() => setSelectedAlert(null)}
        title={selectedAlert ? `Alert ${selectedAlert.alert_id}` : "Alert"}
        subtitle={selectedAlert ? `${titleCase(selectedAlert.severity)} · ${titleCase(selectedAlert.alert_type)}` : undefined}
      >
        {selectedAlert ? (
          <div>
            <DetailRow label="Wallet" value={selectedAlert.wallet_address} />
            <DetailRow label="Severity" value={selectedAlert.severity} hazard={selectedAlert.severity === "CRITICAL" || selectedAlert.severity === "HIGH"} />
            <DetailRow label="Type" value={selectedAlert.alert_type} />
            <DetailRow label="Detected" value={formatDateTime(selectedAlert.detected_at)} />
            <DetailRow label="Risk score" value={selectedAlert.risk_score != null ? `${selectedAlert.risk_score}` : "—"} />
            <DetailRow label="Message" value={selectedAlert.message} />
            <Link
              href={`/insights/wallet/${selectedAlert.wallet_address}${contextQuery}`}
              className="mt-3 inline-flex items-center gap-1.5 border border-hair px-3 py-1.5 font-mono text-[12.5px] tracking-wider text-dim transition-colors hover:bg-elev/40 hover:text-phosphor"
            >
              Open wallet intelligence
            </Link>
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}