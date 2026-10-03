"use client";

import { ResponsiveContainer, BarChart, Bar, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";
import { countBy, ROLE_COLORS } from "../dashboard-utils";
import type { AlertsSummary } from "../dashboard-utils";
import type { Alert } from "@/lib/api";

function AlertSeverityCard({ alertsSummary, alerts }: { alertsSummary: AlertsSummary | null; alerts: Alert[] }) {
  const derivedCounts = countBy(alerts, (entry) => entry.severity);
  const counts = {
    CRITICAL: alertsSummary?.critical ?? derivedCounts.CRITICAL ?? 0,
    HIGH: alertsSummary?.high ?? derivedCounts.HIGH ?? 0,
    MEDIUM: alertsSummary?.medium ?? derivedCounts.MEDIUM ?? 0,
    LOW: alertsSummary?.low ?? derivedCounts.LOW ?? 0,
  };

  const chartData = [
    { name: "CRITICAL", value: counts.CRITICAL },
    { name: "HIGH", value: counts.HIGH },
    { name: "MEDIUM", value: counts.MEDIUM },
    { name: "LOW", value: counts.LOW },
  ];

  return (
    <div className="rounded-none border border-border-weak bg-bg-panel p-4">
      <p className="text-sm font-semibold text-text-primary">Severity mix</p>
      <div className="mt-3 h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#525262" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: "#525262", fontSize: 11 }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fill: "#525262", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip cursor={{ stroke: "#8888A0", strokeWidth: 1 }} contentStyle={{ background: "#1A1A1A", border: "2px solid #525262", color: "#EAEAEA" }} />
            <Bar dataKey="value" radius={[10, 10, 0, 0]}>
              {chartData.map((entry, index) => (
                <Cell key={entry.name} fill={ROLE_COLORS.security_analyst[index]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default AlertSeverityCard;
