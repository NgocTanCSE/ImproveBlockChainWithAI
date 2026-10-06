"use client";

import { useMemo } from "react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from "recharts";
import { MetricBlock, formatCompact, formatPercent, CHART_THEME } from "../dashboard-utils";
import type { FeatureConfigItem } from "../dashboard-utils";
import { Sparkles, SlidersHorizontal, CheckCircle2, Ban } from "lucide-react";

export default function FeatureOperationsPanel({ features }: { features: FeatureConfigItem[] }) {
  const enabled = features.filter((item) => item.enabled).length;
  const disabled = Math.max(0, features.length - enabled);
  const total = features.length;
  const enabledPct = total > 0 ? (enabled / total) * 100 : 0;

  const data = useMemo(() => [
    { name: "Active / Enabled", value: enabled, color: "#10B981" },
    { name: "Standby / Disabled", value: disabled, color: "#475569" },
  ], [enabled, disabled]);

  const uniqueOwners = new Set(features.map((item) => item.owner_user_id).filter(Boolean)).size;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
        <div className="flex items-center justify-between pb-3 border-b border-border-weak">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
            <h4 className="text-sm font-semibold text-text-primary">Feature Store Enablement Ratio</h4>
          </div>
          <span className="text-xs font-mono text-emerald-400 font-semibold">{formatPercent(enabledPct)} Active</span>
        </div>

        <div className="relative mt-2 h-[230px] w-full flex items-center justify-center">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="name"
                innerRadius={65}
                outerRadius={92}
                paddingAngle={4}
                stroke="transparent"
              >
                {data.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: CHART_THEME.tooltipBg,
                  borderColor: CHART_THEME.tooltipBorder,
                  borderRadius: "8px",
                  color: CHART_THEME.text,
                  fontSize: "12px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                }}
                formatter={(val: number) => [`${val} features (${total > 0 ? Math.round((val / total) * 100) : 0}%)`]}
              />
              <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} />
            </PieChart>
          </ResponsiveContainer>
          {/* Center ratio */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center mb-6">
            <span className="text-2xl font-bold tracking-tight text-text-primary">{enabled}/{total}</span>
            <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-medium">Serving Flags</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col justify-between rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
        <div>
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-400" />
              <h4 className="text-sm font-semibold text-text-primary">Model Feature Governance</h4>
            </div>
            <span className="text-xs text-text-muted">Live Inventory</span>
          </div>

          <div className="space-y-3">
            <MetricBlock
              label="Active Pipeline Features"
              value={formatCompact(enabled)}
              helper="In-memory feature extraction"
              tone="teal"
            />
            <MetricBlock
              label="Standby Features"
              value={formatCompact(disabled)}
              helper="Non-disruptive feature toggles"
              tone="slate"
            />
            <MetricBlock
              label="Author & Owner Coverage"
              value={formatCompact(uniqueOwners)}
              helper="Unique engineering owners"
              tone="teal"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
