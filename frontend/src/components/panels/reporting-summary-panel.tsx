"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, ShieldCheck, BarChart3 } from "lucide-react";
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
import type { AuditCompleteness, ControlEffectiveness, ReportingSummary } from "../dashboard-utils";
import {
  CHART_THEME,
  EmptyState,
  MetricBlock,
  formatCompact,
  formatEth,
  formatPercent,
} from "../dashboard-utils";
import { Button } from "@/components/ui/button";

export default function ReportingSummaryPanel({
  reportingSummary,
  controlEffectiveness,
  auditCompleteness,
}: {
  reportingSummary: ReportingSummary | null;
  controlEffectiveness: ControlEffectiveness | null;
  auditCompleteness: AuditCompleteness | null;
}) {
  const [isExporting, setIsExporting] = useState(false);

  async function handleExport() {
    setIsExporting(true);
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "/api"}/ops/compliance/reporting/export`);
      if (!response.ok) throw new Error("Failed to export report");
      
      const data = await response.json();
      const csvContent = data.rows.map((r: any) => `${r.metric},${r.value}`).join("\n");
      const blob = new Blob(["metric,value\n" + csvContent], { type: "text/csv" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename || "compliance_report.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setIsExporting(false);
    }
  }

  const chartData = useMemo(() => {
    if (!reportingSummary) return [];
    return [
      { name: "Alerts", label: "Threat Alerts", value: reportingSummary.kpis?.alerts_total ?? 0, color: "#F97316" },
      { name: "Blocked", label: "Interventions", value: reportingSummary.kpis?.blocked_total ?? 0, color: "#EF4444" },
      { name: "Policies", label: "Active Rules", value: reportingSummary.kpis?.policy_rules_active ?? 0, color: "#10B981" },
      { name: "Audit Trail", label: "Audit Records", value: reportingSummary.kpis?.audit_events ?? 0, color: "#8B5CF6" },
    ];
  }, [reportingSummary]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <span className="text-sm font-semibold text-text-primary">30-Day Governance & Compliance Posture</span>
        </div>
        <Button 
          variant="outline" 
          size="sm" 
          onClick={() => void handleExport()}
          disabled={isExporting}
          className="border-border-weak bg-bg-elevated hover:bg-bg-elevated text-xs"
        >
          {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          Export Compliance Report (CSV)
        </Button>
      </div>

      {!reportingSummary ? (
        <EmptyState message="Reporting summary is loading or not available yet..." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="rounded-lg border border-border-weak bg-bg-panel/90 p-4 shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border-weak mb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                <h4 className="text-sm font-semibold text-text-primary">Operational Pillars Volume</h4>
              </div>
              <span className="text-xs text-text-muted">Multi-metric snapshot</span>
            </div>

            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 25, right: 20, left: -10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis
                    dataKey="name"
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
                    formatter={(value: number, _: any, entry: any) => [`${value} events`, entry.payload.label]}
                  />
                  <Bar
                    dataKey="value"
                    radius={[6, 6, 0, 0]}
                    label={{ position: "top", fill: CHART_THEME.text, fontSize: 11 }}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid gap-3">
            <MetricBlock
              label="Audit completeness"
              value={auditCompleteness ? formatPercent(auditCompleteness.completeness_pct) : "-"}
              helper="Evidence coverage"
              tone="teal"
            />
            <MetricBlock
              label="Block rate"
              value={controlEffectiveness ? formatPercent(controlEffectiveness.metrics?.block_rate_pct ?? 0) : "-"}
              helper="Compliance outcomes"
              tone="teal"
            />
            <MetricBlock
              label="Blocked value"
              value={formatEth(reportingSummary?.kpis?.blocked_value_eth ?? 0)}
              helper="Live risk impact"
              tone="amber"
            />
          </div>
        </div>
      )}
    </div>
  );
}
