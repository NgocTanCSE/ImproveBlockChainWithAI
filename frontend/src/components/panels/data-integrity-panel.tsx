"use client";

import { useState, useEffect } from "react";
import { fetchAPI } from "@/lib/api";
import { cn } from "@/lib/utils";
import { EmptyState, MetricBlock, formatCompact, integrityRouteForKey } from "../dashboard-utils";
import type { DataIntegrityReport } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, Download, RotateCw } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";

function DataIntegrityPanel({ report, onRefresh }: { report: DataIntegrityReport | null; onRefresh?: () => void }) {
  const [isFixing, setIsFixing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [seedStatus, setSeedStatus] = useState<any>(null);
  const [selectedRow, setSelectedRow] = useState<null | { key: string; owner_role: string; actual: number; required_min: number; severity: string }>(null);

  useEffect(() => {
    const fetchSeedStatus = async () => {
      try {
        const res = await fetchAPI("/api/admin/diagnostics/seed-data");
        if (res.ok) setSeedStatus(await res.json());
      } catch (e) {
        console.error("Failed to fetch seed status:", e);
      }
    };
    fetchSeedStatus();
  }, [report]);

  if (!report) {
    return <EmptyState message="Data integrity report is not available yet." />;
  }

  const missing = report.missing_controls ?? [];

  async function handleAutoFix() {
    setIsFixing(true);
    try {
      const response = await fetchAPI("/api/ops/system/data-integrity/auto-fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dry_run: false }),
      });
      if (!response.ok) throw new Error("Failed to auto-fix integrity controls");
      if (onRefresh) onRefresh();
    } finally {
      setIsFixing(false);
    }
  }

  async function handleExportIntegrity(format: "csv" | "json") {
    setIsExporting(true);
    try {
      const response = await fetchAPI(`/api/ops/system/data-integrity/export?format=${format}`);
      if (!response.ok) throw new Error("Failed to export integrity report");
      const payload = await response.json();
      const data = payload?.data ?? payload;

      if (format === "csv") {
        const csvText = String(data?.csv || "");
        const fileName = String(data?.filename || "data_integrity.csv");
        const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute("download", fileName);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        return;
      }

      const jsonText = JSON.stringify(data?.report ?? {}, null, 2);
      const fileName = String(data?.filename || "data_integrity.json");
      const blob = new Blob([jsonText], { type: "application/json;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  }

  const rows = (missing.length
    ? missing
    : report.checks.slice(0, 8).map((item) => ({
      key: item.key,
      owner_role: item.owner_role,
      actual: item.actual,
      required_min: item.required_min,
      severity: item.ok ? "ok" : "medium",
    }))).slice(0, 10);

  return (
    <>
    <Zone label="DATA INTEGRITY">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-phosphor">Data integrity controls</p>
            <p className="mt-1 text-xs text-ghost">Database readiness per module: verifies every role has the seed data it needs. Auto-fix fills gaps; export downloads the report.</p>
          </div>
          <span className={cn("rounded-none border px-2.5 py-1 text-xs font-mono font-bold uppercase tracking-wider", report.overall_ok ? "bg-hair/40 text-dim border-frame" : "bg-hazard-glass text-hazard border-hazard-hair")}>
            {report.overall_ok ? "ALL OK" : `${missing.length} GAPS`}
          </span>
        </div>

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5">
            <MetricBlock label="Checks" value={formatCompact(report.checks.length)} helper="Total controls" tone="teal" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Missing" value={formatCompact(missing.length)} helper="Need seeding/config" tone={missing.length ? "amber" : "slate"} />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Roles ready" value={formatCompact(Object.values(report.role_readiness || {}).filter(Boolean).length)} helper="Out of 4 roles" tone="teal" />
          </ZoneCell>
          <ZoneCell className="p-2.5">
            <MetricBlock label="Diagnostics rows" value={formatCompact(report.counts?.diagnostic_events ?? 0)} helper="Persistent logs" tone="slate" />
          </ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => void handleAutoFix()} disabled={isFixing || missing.length === 0} variant="destructive" size="sm">
            {isFixing ? <RotateCw className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
            {isFixing ? "AUTO-FIXING…" : `AUTO-FIX MISSING (${missing.length})`}
          </Button>
          <Button type="button" onClick={() => void handleExportIntegrity("csv")} disabled={isExporting} variant="outline" size="sm">
            <Download className="h-3 w-3" /> EXPORT CSV
          </Button>
          <Button type="button" onClick={() => void handleExportIntegrity("json")} disabled={isExporting} variant="outline" size="sm">
            <Download className="h-3 w-3" /> EXPORT JSON
          </Button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto border border-frame rounded-none">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Control</TableHead>
                <TableHead>Owner role</TableHead>
                <TableHead>Actual / required</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-ghost">No integrity controls were returned.</TableCell>
                </TableRow>
              ) : (rows.map((item) => (
                <TableRow key={`${item.key}:${item.owner_role}`}>
                  <TableCell className="font-mono text-[0.65rem]">{item.key}</TableCell>
                  <TableCell className="font-mono text-[0.65rem] uppercase text-ghost">{item.owner_role}</TableCell>
                  <TableCell className="font-mono text-[0.65rem]">{item.actual} / {item.required_min}</TableCell>
                  <TableCell>
                    <Badge variant={item.severity === "ok" ? "safe" : "medium"}>{String(item.severity).toUpperCase()}</Badge>
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" className="justify-start" onClick={() => setSelectedRow(item)}>INSPECT</Button>
                  </TableCell>
                </TableRow>
              )))}
            </TableBody>
          </Table>
        </div>
      </ZoneBody>
    </Zone>

      <DetailDialog
        open={selectedRow !== null}
        onClose={() => setSelectedRow(null)}
        title={selectedRow ? selectedRow.key : "CONTROL"}
        subtitle={selectedRow ? `${selectedRow.owner_role.toUpperCase()} · ${selectedRow.severity.toUpperCase()}` : undefined}
      >
        {selectedRow ? (
          <div>
            <DetailRow label="Control" value={selectedRow.key} />
            <DetailRow label="Owner role" value={selectedRow.owner_role} />
            <DetailRow label="Actual" value={selectedRow.actual} />
            <DetailRow label="Required minimum" value={selectedRow.required_min} />
            <DetailRow label="Severity" value={selectedRow.severity} hazard={selectedRow.severity !== "ok"} />
            <DetailRow label="Status" value={selectedRow.actual >= selectedRow.required_min ? "SATISFIED" : "GAP"} hazard={selectedRow.actual < selectedRow.required_min} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}

export default DataIntegrityPanel;