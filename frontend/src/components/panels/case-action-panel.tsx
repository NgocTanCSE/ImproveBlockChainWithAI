"use client";

import { useMemo } from "react";
import {
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { CaseSummary } from "../dashboard-utils";
import {
  STATUS_COLORS,
  CHART_THEME,
  MetricBlock,
  formatCompact,
  formatPercent,
} from "../dashboard-utils";
import { Briefcase, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";

export default function CaseActionPanel({ caseSummary }: { caseSummary: CaseSummary | null }) {
  const totals = caseSummary?.totals ?? {};
  
  const pending = Number(totals.PENDING ?? 0);
  const verified = Number(totals.VERIFIED ?? 0);
  const fraud = Number(totals.FRAUD ?? 0);
  const ignored = Number(totals.IGNORED ?? totals.ignored ?? 0);
  const total = pending + verified + fraud + ignored;

  const chartData = useMemo(() => [
    { name: "Pending Review", key: "PENDING", value: pending, color: STATUS_COLORS.PENDING },
    { name: "Verified Safe", key: "VERIFIED", value: verified, color: STATUS_COLORS.VERIFIED },
    { name: "Confirmed Fraud", key: "FRAUD", value: fraud, color: STATUS_COLORS.FRAUD },
    { name: "Dismissed / Ignored", key: "IGNORED", value: ignored, color: STATUS_COLORS.IGNORED },
  ], [pending, verified, fraud, ignored]);

  const resolved = verified + fraud + ignored;
  const resolutionRate = total > 0 ? (resolved / total) * 100 : 0;
  const fraudRate = resolved > 0 ? (fraud / resolved) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* KPI Overview Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock
          label="Total Case Backlog"
          value={formatCompact(total)}
          helper="All recorded workflow cases"
          tone="teal"
        />
        <MetricBlock
          label="Pending Queue"
          value={formatCompact(pending)}
          helper="Awaiting analyst decision"
          tone="amber"
        />
        <MetricBlock
          label="Triage Resolution"
          value={formatPercent(resolutionRate)}
          helper={`${resolved} of ${total} closed`}
          tone="teal"
        />
        <MetricBlock
          label="Fraud Identification"
          value={formatPercent(fraudRate)}
          helper={`${fraud} malicious confirmed`}
          tone="amber"
        />
      </div>

      {/* Main Visuals Grid */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Donut Chart with Center KPI */}
        <div className="xl:col-span-6 rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-text-primary">Case Resolution Status</h3>
            </div>
            <span className="text-xs font-mono text-text-muted">{total} items total</span>
          </div>

          <div className="relative mt-2 h-[260px] w-full flex items-center justify-center">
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
                    `${value} cases (${total > 0 ? Math.round((value / total) * 100) : 0}%)`,
                    name,
                  ]}
                />
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={65}
                  outerRadius={95}
                  paddingAngle={3}
                  stroke="transparent"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Legend
                  verticalAlign="bottom"
                  iconType="circle"
                  wrapperStyle={{ fontSize: "11px", paddingTop: "12px" }}
                />
              </PieChart>
            </ResponsiveContainer>
            {/* Center Total Counter */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center mb-6">
              <span className="text-2xl font-bold tracking-tight text-text-primary">{pending}</span>
              <span className="text-[10px] uppercase tracking-wider text-amber-400 font-medium">Pending Action</span>
            </div>
          </div>
        </div>

        {/* Action Pressure & Metrics breakdown */}
        <div className="xl:col-span-6 flex flex-col justify-between rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-border-weak">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-text-primary">Workflow Health & Allocation</h3>
              </div>
              <span className="text-xs text-text-muted">Live Pipeline</span>
            </div>

            <div className="mt-4 space-y-3">
              {chartData.map((item) => {
                const pct = total > 0 ? (item.value / total) * 100 : 0;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-text-secondary">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="font-mono font-semibold text-text-primary">
                        {item.value} <span className="text-text-muted font-normal text-[10px]">({pct.toFixed(0)}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                      <div
                        className="h-full rounded-full transition-all duration-500"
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

          <div className="mt-4 pt-3 border-t border-border-weak grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded border border-border-weak/50 bg-black/20">
              <span className="text-text-muted block text-[10px] uppercase">Unassigned Gaps</span>
              <span className="font-mono text-base font-bold text-amber-400">
                {caseSummary?.unassigned ?? 0}
              </span>
            </div>
            <div className="p-2.5 rounded border border-border-weak/50 bg-black/20">
              <span className="text-text-muted block text-[10px] uppercase">High Risk Unassigned</span>
              <span className="font-mono text-base font-bold text-red-400">
                {caseSummary?.high_risk_unassigned ?? 0}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
