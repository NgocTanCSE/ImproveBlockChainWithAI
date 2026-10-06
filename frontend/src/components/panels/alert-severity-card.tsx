"use client";

import { useMemo } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { countBy, SEVERITY_COLORS, CHART_THEME } from "../dashboard-utils";
import type { AlertsSummary } from "../dashboard-utils";
import type { Alert } from "@/lib/api";
import { AlertTriangle, ShieldAlert } from "lucide-react";

export default function AlertSeverityCard({ alertsSummary, alerts }: { alertsSummary: AlertsSummary | null; alerts: Alert[] }) {
  const derivedCounts = countBy(alerts, (entry) => entry.severity);
  const counts = {
    CRITICAL: alertsSummary?.critical ?? derivedCounts.CRITICAL ?? 0,
    HIGH: alertsSummary?.high ?? derivedCounts.HIGH ?? 0,
    MEDIUM: alertsSummary?.medium ?? derivedCounts.MEDIUM ?? 0,
    LOW: alertsSummary?.low ?? derivedCounts.LOW ?? 0,
  };

  const total = counts.CRITICAL + counts.HIGH + counts.MEDIUM + counts.LOW;

  const chartData = useMemo(() => [
    { name: "CRITICAL", label: "Critical", value: counts.CRITICAL, color: SEVERITY_COLORS.CRITICAL },
    { name: "HIGH", label: "High", value: counts.HIGH, color: SEVERITY_COLORS.HIGH },
    { name: "MEDIUM", label: "Medium", value: counts.MEDIUM, color: SEVERITY_COLORS.MEDIUM },
    { name: "LOW", label: "Low", value: counts.LOW, color: SEVERITY_COLORS.LOW },
  ], [counts.CRITICAL, counts.HIGH, counts.MEDIUM, counts.LOW]);

  return (
    <div className="rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm backdrop-blur-sm">
      <div className="flex items-center justify-between pb-3 border-b border-border-weak">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-red-400" />
          <h3 className="text-sm font-semibold text-text-primary tracking-wide">Threat Severity Mix</h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-0.5 text-xs font-semibold text-red-400 border border-red-500/20">
          <span className="h-1.5 w-1.5 rounded-full bg-red-400 animate-pulse" />
          {counts.CRITICAL} Critical
        </span>
      </div>

      {/* Visual Chart Section */}
      <div className="relative mt-2 h-[160px] w-full flex items-center justify-center">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              contentStyle={{
                backgroundColor: CHART_THEME.tooltipBg,
                borderColor: CHART_THEME.tooltipBorder,
                borderRadius: "8px",
                color: CHART_THEME.text,
                fontSize: "12px",
                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
              }}
              formatter={(value: number, name: string) => [
                `${value} alerts (${total > 0 ? Math.round((value / total) * 100) : 0}%)`,
                name,
              ]}
            />
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="label"
              innerRadius={50}
              outerRadius={72}
              paddingAngle={3}
              stroke="transparent"
            >
              {chartData.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        {/* Center Counter */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold tracking-tight text-text-primary">{total}</span>
          <span className="text-[10px] uppercase tracking-wider text-text-muted">Total Active</span>
        </div>
      </div>

      {/* Breakdown Progress Meters */}
      <div className="mt-2 space-y-2.5">
        {chartData.map((item) => {
          const pct = total > 0 ? (item.value / total) * 100 : 0;
          return (
            <div key={item.name} className="group">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="flex items-center gap-2 font-medium text-text-secondary group-hover:text-text-primary transition-colors">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
                <span className="font-mono text-text-primary font-semibold">
                  {item.value} <span className="text-[10px] text-text-muted font-normal">({pct.toFixed(0)}%)</span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{
                    width: `${Math.max(pct, item.value > 0 ? 3 : 0)}%`,
                    backgroundColor: item.color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
