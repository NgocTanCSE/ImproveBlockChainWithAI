"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Alert } from "@/lib/api";
import type { AlertsSummary } from "../dashboard-utils";
import { cn } from "@/lib/utils";
import { SEVERITY_COLORS, CHART_THEME, TablePager, formatAddress, formatDateTime, SeverityPill, countBy, MetricBlock, formatCompact } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ShieldAlert, Activity, ListFilter, Search } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";
import Link from "next/link";

export default function AlertQueuePanel({
  alerts,
  totalCount,
  alertsSummary,
  contextQuery,
}: {
  alerts: Alert[];
  totalCount: number;
  alertsSummary: AlertsSummary | null;
  contextQuery: string;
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
    { name: "CRITICAL", label: "Critical", value: counts.CRITICAL, color: SEVERITY_COLORS.CRITICAL },
    { name: "HIGH", label: "High", value: counts.HIGH, color: SEVERITY_COLORS.HIGH },
    { name: "MEDIUM", label: "Medium", value: counts.MEDIUM, color: SEVERITY_COLORS.MEDIUM },
    { name: "LOW", label: "Low", value: counts.LOW, color: SEVERITY_COLORS.LOW },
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

  const [activeTab, setActiveTab] = useState<"severity" | "threat_type">("severity");

  return (
    <>
    <Zone label="ALERT QUEUE">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5">
            <MetricBlock label="Total Threat Alerts" value={formatCompact(totalAlerts)} helper="All monitored signals" tone="teal" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Critical Severity" value={`${counts.CRITICAL} (${criticalPct}%)`} helper="Requires immediate action" tone="amber" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Top Attack Vector" value={topThreat} helper={`${threatTypeData[0]?.value ?? 0} instances identified`} tone="slate" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Attack Categories" value={formatCompact(threatTypeData.length)} helper="Distinct threat patterns" tone="teal" />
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
          <div className="inline-flex items-center rounded-none border border-frame">
            <Button
              type="button"
              onClick={() => setActiveTab("severity")}
              variant={activeTab === "severity" ? "outline" : "ghost"}
              size="sm"
              className={cn("rounded-none px-3 py-1.5 text-xs font-mono font-bold uppercase", activeTab === "severity" ? "border-frame bg-elev text-phosphor" : "border-transparent text-dim hover:text-phosphor")}
            >
              SEVERITY
            </Button>
            <Button
              type="button"
              onClick={() => setActiveTab("threat_type")}
              variant={activeTab === "threat_type" ? "outline" : "ghost"}
              size="sm"
              className={cn("rounded-none px-3 py-1.5 text-xs font-mono font-bold uppercase", activeTab === "threat_type" ? "border-frame bg-elev text-phosphor" : "border-transparent text-dim hover:text-phosphor")}
            >
              THREAT TYPES
            </Button>
          </div>
        </div>

        {/* — Charts — */}
        <div className="grid shrink-0 gap-[var(--zone-gap)] xl:grid-cols-12">
          {activeTab === "severity" && (
            <div className="xl:col-span-7 flex flex-col min-h-0">
              <Zone framed={false} className="flex flex-col min-h-0">
                <ZoneBody className="min-h-0">
                  <div className="flex items-center justify-between pb-3 border-b border-hair">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-dim" />
                      <h3 className="text-sm font-semibold text-phosphor">Severity Breakdown</h3>
                    </div>
                    <span className="text-xs text-ghost font-mono">4 IMPACT TIERS</span>
                  </div>
                  <div className="h-[280px] w-full pt-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={severityData} margin={{ top: 20, right: 10, left: -20, bottom: 5 }}>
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
                        <Bar dataKey="value" radius={[0, 0, 0, 0]} label={{ position: "top", fill: CHART_THEME.text, fontSize: 11 }}>
                          {severityData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </ZoneBody>
              </Zone>
            </div>
          )}

          {activeTab === "threat_type" && (
            <div className="xl:col-span-7 flex flex-col min-h-0">
              <Zone framed={false} className="flex flex-col min-h-0">
                <ZoneBody className="min-h-0">
                  <div className="flex items-center justify-between pb-3 border-b border-hair">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-dim" />
                      <h3 className="text-sm font-semibold text-phosphor">Top Attack Vectors &amp; Exploits</h3>
                    </div>
                    <span className="text-xs text-ghost font-mono">BY ALERT VOLUME</span>
                  </div>
                  <div className="h-[280px] w-full pt-4">
                    {threatTypeData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={threatTypeData} layout="vertical" margin={{ top: 5, right: 30, left: 90, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} horizontal={false} />
                          <XAxis type="number" tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: CHART_THEME.grid }} allowDecimals={false} />
                          <YAxis type="category" dataKey="name" tick={{ fill: CHART_THEME.text, fontSize: 11 }} tickLine={false} axisLine={false} width={90} />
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
                          <Bar dataKey="value" radius={[0, 0, 0, 0]} label={{ position: "right", fill: CHART_THEME.text, fontSize: 11 }}>
                            {threatTypeData.map((_, index) => (
                              <Cell key={`cell-${index}`} fill={threatTypeColors[index % threatTypeColors.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex h-full items-center justify-center text-ghost text-sm font-mono">NO THREAT CLASSIFICATION DATA AVAILABLE</div>
                    )}
                  </div>
                </ZoneBody>
              </Zone>
            </div>
          )}
        </div>

        {/* — Alert table — */}
        <div className="shrink-0 border border-frame rounded-none">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" onClick={() => onSort("wallet")} className="hover:text-phosphor">WALLET</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("severity")} className="hover:text-phosphor">SEVERITY</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("type")} className="hover:text-phosphor">TYPE</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("time")} className="hover:text-phosphor">TIME</button></TableHead>
                <TableHead>DETAIL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedAlerts.map((alert) => (
                <tr key={alert.alert_id} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[0.65rem]">{formatAddress(alert.wallet_address)}</TableCell>
                  <TableCell><SeverityPill severity={alert.severity} /></TableCell>
                  <TableCell className="font-mono text-[0.65rem] uppercase text-ghost">{alert.alert_type}</TableCell>
                  <TableCell className="font-mono text-[0.65rem] text-dim">{formatDateTime(alert.detected_at)}</TableCell>
                  <TableCell>
                    <button type="button" onClick={() => setSelectedAlert(alert)} className="text-dim hover:text-hazard text-[0.65rem] font-mono uppercase tracking-wider">DETAILS</button>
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
        title={selectedAlert ? `ALERT ${selectedAlert.alert_id}` : "ALERT"}
        subtitle={selectedAlert ? `${selectedAlert.severity.toUpperCase()} · ${selectedAlert.alert_type}` : undefined}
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
              className="mt-3 inline-flex items-center gap-1.5 border border-hair px-3 py-1.5 font-mono text-[0.65rem] uppercase tracking-wider text-dim transition-colors hover:bg-elev/40 hover:text-phosphor"
            >
              Open Wallet Intelligence
            </Link>
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}