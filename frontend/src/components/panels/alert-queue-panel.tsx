"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Alert } from "@/lib/api";
import type { AlertsSummary } from "../dashboard-utils";
import {
  ROLE_COLORS,
  SEVERITY_COLORS,
  CHART_THEME,
  TablePager,
  formatAddress,
  formatDateTime,
  SeverityPill,
  countBy,
  MetricBlock,
  formatCompact,
} from "../dashboard-utils";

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

  const sortedAlerts = useMemo(() => {
    const filtered = alerts.filter((alert) => {
      const matchesSeverity = severityFilter === "all" || alert.severity === severityFilter;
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

  const filteredAlerts = sortedAlerts;

  const [activeTab, setActiveTab] = useState<"severity" | "threat_type">("severity");

  return (
    <div className="space-y-4">
      {}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock label="Total Threat Alerts" value={formatCompact(totalAlerts)} helper="All monitored signals" tone="teal" />
        <MetricBlock label="Critical Severity" value={`${counts.CRITICAL} (${criticalPct}%)`} helper="Requires immediate action" tone="amber" />
        <MetricBlock label="Top Attack Vector" value={topThreat} helper={`${threatTypeData[0]?.value ?? 0} instances identified`} tone="slate" />
        <MetricBlock label="Attack Categories" value={formatCompact(threatTypeData.length)} helper="Distinct threat patterns" tone="teal" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search alert type, wallet or text"
            className="h-10 w-full rounded-none border border-border-weak bg-bg-panel px-3 text-sm text-text-primary outline-none transition focus:border-border-weak"
          />
        </div>
        <select
          value={severityFilter}
          onChange={(event) => {
            setSeverityFilter(event.target.value);
            setPage(1);
          }}
          className="h-10 rounded-none border border-border-weak bg-bg-panel px-3 text-sm text-text-primary outline-none"
        >
          <option value="all">All severity</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <div className="inline-flex items-center rounded-none border border-border-weak">
          <button
            type="button"
            onClick={() => setActiveTab("severity")}
            className={`h-10 px-3 text-xs font-medium transition ${activeTab === "severity" ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary"}`}
          >
            Severity
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("threat_type")}
            className={`h-10 px-3 text-xs font-medium transition ${activeTab === "threat_type" ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary"}`}
          >
            Threat Types
          </button>
        </div>
      </div>

      {}
      <div className="grid gap-4 xl:grid-cols-12">
        {activeTab === "severity" && (
          <div className="xl:col-span-5 rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-border-weak">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-text-primary">Severity Breakdown</h3>
              </div>
              <span className="text-xs text-text-muted">4 Impact Tiers</span>
            </div>

            <div className="h-[280px] w-full pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={severityData} margin={{ top: 20, right: 10, left: -20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: CHART_THEME.axis, fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: CHART_THEME.grid }}
                  />
                  <YAxis
                    tick={{ fill: CHART_THEME.axis, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                    contentStyle={{
                      backgroundColor: CHART_THEME.tooltipBg,
                      borderColor: CHART_THEME.tooltipBorder,
                      borderRadius: "8px",
                      color: CHART_THEME.text,
                      fontSize: "12px",
                      boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                    }}
                    formatter={(value: number, name: string) => [
                      `${value} alerts (${totalAlerts > 0 ? Math.round((value / totalAlerts) * 100) : 0}%)`,
                      name,
                    ]}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]} label={{ position: "top", fill: CHART_THEME.text, fontSize: 11 }}>
                    {severityData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {activeTab === "threat_type" && (
          <div className="xl:col-span-7 rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-border-weak">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-text-primary">Top Attack Vectors & Exploits</h3>
              </div>
              <span className="text-xs text-text-muted">By Alert Volume</span>
            </div>

            <div className="h-[280px] w-full pt-4">
              {threatTypeData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={threatTypeData}
                    layout="vertical"
                    margin={{ top: 5, right: 30, left: 90, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fill: CHART_THEME.axis, fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: CHART_THEME.grid }}
                      allowDecimals={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      tick={{ fill: CHART_THEME.text, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={90}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                      contentStyle={{
                        backgroundColor: CHART_THEME.tooltipBg,
                        borderColor: CHART_THEME.tooltipBorder,
                        borderRadius: "8px",
                        color: CHART_THEME.text,
                        fontSize: "12px",
                        boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                      }}
                      formatter={(value: number) => [`${value} detections`, "Volume"]}
                    />
                    <Bar
                      dataKey="value"
                      radius={[0, 4, 4, 0]}
                      label={{ position: "right", fill: CHART_THEME.text, fontSize: 11 }}
                    >
                      {threatTypeData.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={ROLE_COLORS.security_analyst[index % ROLE_COLORS.security_analyst.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-text-muted text-sm">
                  No threat classification data available
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-none border border-border-weak">
        <table className="min-w-full border-t-2 border-border-weak text-sm">
          <thead className="bg-bg-panel text-text-muted">
            <tr>
              <th className="px-4 py-3 text-left font-medium"><button type="button" onClick={() => onSort("wallet")} className="hover:text-text-primary">Wallet</button></th>
              <th className="px-4 py-3 text-left font-medium"><button type="button" onClick={() => onSort("severity")} className="hover:text-text-primary">Severity</button></th>
              <th className="px-4 py-3 text-left font-medium"><button type="button" onClick={() => onSort("type")} className="hover:text-text-primary">Type</button></th>
              <th className="px-4 py-3 text-left font-medium"><button type="button" onClick={() => onSort("time")} className="hover:text-text-primary">Time</button></th>
              <th className="px-4 py-3 text-left font-medium">Detail</th>
            </tr>
          </thead>
          <tbody className="border-t-2 border-border-weak bg-bg-panel text-text-primary">
            {pagedAlerts.map((alert) => (
              <tr key={alert.alert_id}>
                <td className="px-4 py-3">{formatAddress(alert.wallet_address)}</td>
                <td className="px-4 py-3"><SeverityPill severity={alert.severity} /></td>
                <td className="px-4 py-3">{alert.alert_type}</td>
                <td className="px-4 py-3">{formatDateTime(alert.detected_at)}</td>
                <td className="px-4 py-3">
                  <Link href={`/insights/wallet/${encodeURIComponent(alert.wallet_address)}${contextQuery}`} className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
                    Wallet
                    </Link>
                </td>
              </tr>
            ))}
            {pagedAlerts.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-sm text-text-primary">No alerts match current filters.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <TablePager
        page={page}
        totalPages={totalPages}
        onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
        onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
        itemCount={Math.max(totalCount, sortedAlerts.length)}
        pageSize={pageSize}
        pageSizeOptions={pageSizeOptions}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </div>
  );
}
