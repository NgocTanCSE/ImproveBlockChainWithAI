"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
} from "recharts";
import type { Alert } from "@/lib/api";
import type { AlertsSummary } from "../dashboard-utils";
import {
  SEVERITY_COLORS,
  CHART_THEME,
  ROLE_COLORS,
  countBy,
  MetricBlock,
  formatCompact,
} from "../dashboard-utils";
import { ShieldAlert, Activity, AlertOctagon, Layers } from "lucide-react";

export default function AlertChartPanel({ alerts, alertsSummary }: { alerts: Alert[]; alertsSummary: AlertsSummary | null }) {
  const [activeTab, setActiveTab] = useState<"severity" | "threat_type">("severity");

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

  // Aggregate by threat type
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
      .slice(0, 8); // Top 8 attack categories
  }, [alerts]);

  const topThreat = threatTypeData.length > 0 ? threatTypeData[0].name : "None";
  const criticalPct = totalAlerts > 0 ? Math.round((counts.CRITICAL / totalAlerts) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Top Threat KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock
          label="Total Threat Alerts"
          value={formatCompact(totalAlerts)}
          helper="All monitored signals"
          tone="teal"
        />
        <MetricBlock
          label="Critical Severity"
          value={`${counts.CRITICAL} (${criticalPct}%)`}
          helper="Requires immediate action"
          tone="amber"
        />
        <MetricBlock
          label="Top Attack Vector"
          value={topThreat}
          helper={`${threatTypeData[0]?.value ?? 0} instances identified`}
          tone="slate"
        />
        <MetricBlock
          label="Attack Categories"
          value={formatCompact(threatTypeData.length)}
          helper="Distinct threat patterns"
          tone="teal"
        />
      </div>

      {/* Main Charts Hub */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Severity Impact Chart */}
        <div className="xl:col-span-5 rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-400" />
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

        {/* Top Threat Vectors Horizontal Chart */}
        <div className="xl:col-span-7 rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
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
      </div>
    </div>
  );
}
