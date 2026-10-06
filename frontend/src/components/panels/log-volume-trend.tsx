"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { CHART_THEME } from "../dashboard-utils";
import { Activity } from "lucide-react";

export default function LogVolumeTrend({ logs }: { logs: any[] }) {
  const data = useMemo(() => {
    const minuteCounts: Record<string, number> = {};
    const now = new Date();
    // 15 minute sliding window
    for (let i = 14; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 60000);
      const key = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      minuteCounts[key] = 0;
    }

    logs.forEach((log) => {
      if (!log.timestamp) return;
      const key = new Date(log.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (minuteCounts[key] !== undefined) minuteCounts[key]++;
    });

    return Object.entries(minuteCounts).map(([time, count]) => ({ time, count }));
  }, [logs]);

  const totalInWindow = data.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="mb-6 rounded-lg border border-border-weak bg-bg-panel/80 p-3 shadow-sm">
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak">
        <div className="flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-xs font-semibold text-text-primary tracking-wide">
            Telemetry Stream Volume (Last 15m)
          </span>
        </div>
        <span className="font-mono text-xs text-cyan-400 font-semibold">
          {totalInWindow} events
        </span>
      </div>

      <div className="h-[120px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fill: CHART_THEME.axis, fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: CHART_THEME.grid }}
            />
            <YAxis
              tick={{ fill: CHART_THEME.axis, fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: CHART_THEME.tooltipBg,
                borderColor: CHART_THEME.tooltipBorder,
                borderRadius: "6px",
                color: CHART_THEME.text,
                fontSize: "11px",
              }}
              formatter={(val: number) => [`${val} requests`, "Traffic"]}
              labelFormatter={(label) => `Time: ${label}`}
            />
            <Area
              type="monotone"
              dataKey="count"
              stroke="#06B6D4"
              strokeWidth={1.5}
              fill="#06B6D4"
              fillOpacity={0.06}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
