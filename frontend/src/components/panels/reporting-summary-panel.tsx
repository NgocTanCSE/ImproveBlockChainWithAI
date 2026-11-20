"use client";

import { useMemo, useState } from "react";
import type { AuditCompleteness, ControlEffectiveness, ReportingSummary } from "../dashboard-utils";
import { EmptyState, MetricBlock, formatCompact, formatEth, formatPercent } from "../dashboard-utils";

import { Zone, ZoneBody } from "@/components/ui/zone";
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
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-phosphor">30-Day Governance & Compliance Posture</span>
          <Button variant="outline" size="sm" onClick={() => void handleExport()} disabled={isExporting}>
            {isExporting ? "Exporting" : "Export compliance report"}
          </Button>
        </div>

        {!reportingSummary ? (
          <EmptyState message="Reporting summary is loading or not available yet..." />
        ) : (
          <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2.5">
                <h4 className="text-[13.5px] font-semibold text-phosphor">Operational pillars volume</h4>
                <span className="text-[12px] text-ghost">30-day snapshot</span>
              </div>
              <div className="mt-5 flex flex-col gap-5">
                {chartData.map((entry) => {
                  const max = Math.max(1, ...chartData.map((item) => item.value));
                  const pct = Math.min(100, Math.max(0, (entry.value / max) * 100));
                  return (
                    <div key={entry.name} className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-[13px] text-phosphor">{entry.label}</span>
                        <span className="font-mono text-[12.5px] tabular-nums text-dim">
                          {formatCompact(entry.value)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-hair" role="presentation">
                        <div className="h-full" style={{ width: `${pct}%`, background: entry.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="kpi-strip grid-cols-1 content-start self-start">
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