"use client";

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
  countBy,
} from "../dashboard-utils";

export default function AlertChartPanel({ alerts, alertsSummary }: { alerts: Alert[]; alertsSummary: AlertsSummary | null }) {
  const severityCounts = countBy(alerts, (entry) => entry.severity);
  const chartData = [
    { name: "CRITICAL", value: alertsSummary?.critical ?? severityCounts.CRITICAL ?? 0 },
    { name: "HIGH", value: alertsSummary?.high ?? severityCounts.HIGH ?? 0 },
    { name: "MEDIUM", value: alertsSummary?.medium ?? severityCounts.MEDIUM ?? 0 },
    { name: "LOW", value: alertsSummary?.low ?? severityCounts.LOW ?? 0 },
  ];

  return (
    <div className="h-[320px] rounded-none border border-border-weak bg-bg-panel p-4">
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
  );
}
