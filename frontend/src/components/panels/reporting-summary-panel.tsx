"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AuditCompleteness, ControlEffectiveness, ReportingSummary } from "../dashboard-utils";
import { CHART_THEME, EmptyState, MetricBlock, formatCompact, formatEth, formatPercent } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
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
      { name: "Alerts", label: "Threat Alerts", value: reportingSummary.kpis?.alerts_total ?? 0, color: "var(--phosphor)" },
      { name: "Blocked", label: "Interventions", value: reportingSummary.kpis?.blocked_total ?? 0, color: "var(--hazard)" },
      { name: "Policies", label: "Active Rules", value: reportingSummary.kpis?.policy_rules_active ?? 0, color: "var(--dim)" },
      { name: "Audit Trail", label: "Audit Records", value: reportingSummary.kpis?.audit_events ?? 0, color: "var(--dim)" },
    ];
  }, [reportingSummary]);

  return (
    <Zone label="REPORTING SUMMARY">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-phosphor">30-Day Governance & Compliance Posture</span>
          <Button variant="outline" size="sm" onClick={() => void handleExport()} disabled={isExporting}>
            {isExporting ? "EXPORTING…" : ""} EXPORT COMPLIANCE REPORT (CSV)
          </Button>
        </div>

        {!reportingSummary ? (
          <EmptyState message="Reporting summary is loading or not available yet..." />
        ) : (
          <div className="grid min-h-0 flex-1 gap-[var(--zone-gap)] xl:grid-cols-[1fr_320px]">
            <div className="flex min-h-0 flex-col border border-frame bg-panel p-4">
              <div className="flex items-center justify-between pb-2 border-b border-hair mb-3">
                <h4 className="text-sm font-semibold text-phosphor">Operational Pillars Volume</h4>
                <span className="text-xs text-ghost">Multi-metric snapshot</span>
              </div>
              <div className="min-h-[280px] flex-1 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 25, right: 20, left: -10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: CHART_THEME.grid }} />
                    <YAxis tick={{ fill: CHART_THEME.axis, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                      contentStyle={{ backgroundColor: CHART_THEME.tooltipBg, borderColor: CHART_THEME.tooltipBorder, borderRadius: 0, color: CHART_THEME.text, fontSize: "12px" }}
                      formatter={(value: number, _: any, entry: any) => [`${value} events`, entry.payload.label]}
                    />
                    <Bar dataKey="value" radius={[0, 0, 0, 0]} maxBarSize={72} label={{ position: "top", fill: CHART_THEME.text, fontSize: 11 }}>
                      {chartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid min-h-0 auto-rows-fr gap-3">
              <MetricBlock label="Audit completeness" value={auditCompleteness ? formatPercent(auditCompleteness.completeness_pct) : "-"} helper="Evidence coverage" tone="teal" />
              <MetricBlock label="Block rate" value={controlEffectiveness ? formatPercent(controlEffectiveness.metrics?.block_rate_pct ?? 0) : "-"} helper="Compliance outcomes" tone="teal" />
              <MetricBlock label="Blocked value" value={formatEth(reportingSummary?.kpis?.blocked_value_eth ?? 0)} helper="Live risk impact" tone="amber" />
            </div>
          </div>
        )}
      </ZoneBody>
    </Zone>
  );
}