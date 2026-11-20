"use client";

import { useState, useEffect } from "react";
import { formatCompact, MetricBlock } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { fetchAPI } from "@/lib/api";
import { cn } from "@/lib/utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search, Download, Archive, Archive as Unarchive, RefreshCw } from "lucide-react";

function DiagnosticsLogsPanel({
  logs,
  isLoading = false,
}: {
  logs: Array<{ id?: string; timestamp: string; log_type: string; message: string; status_code?: number; endpoint?: string; details?: Record<string, unknown> }>;
  isLoading?: boolean;
}) {
  const [mutableLogs, setMutableLogs] = useState(logs);
  const [searchFilter, setSearchFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [exportDate, setExportDate] = useState<string>("");
  const [isExporting, setIsExporting] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  useEffect(() => {
    setMutableLogs(logs);
  }, [logs]);

  async function reloadLogs(archived: boolean) {
    setIsReloading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", "200");
      if (archived) params.set("include_archived", "true");
      const response = await fetchAPI(`/api/admin/diagnostics/logs?${params.toString()}`);
      if (!response.ok) throw new Error("Failed to reload diagnostics logs");
      const payload = await response.json();
      const data = payload?.data ?? payload;
      setMutableLogs(Array.isArray(data?.logs) ? data.logs : []);
    } finally {
      setIsReloading(false);
    }
  }

  useEffect(() => {
    if (!includeArchived) return;
    void reloadLogs(true);
  }, [includeArchived]);

  const logTypeColors: Record<string, string> = {
    error: "bg-hazard-glass text-hazard border-hazard-hair",
    info: "bg-hair/40 text-dim border-frame",
    api_call: "bg-elev text-phosphor border-frame",
    api_error: "bg-hazard-glass text-hazard border-hazard-hair",
    ai_service: "bg-elev text-phosphor border-frame",
    success: "bg-hair/40 text-dim border-frame",
    warning: "bg-hazard-glass text-hazard-muted border-hazard-hair",
  };

  const filteredLogs = mutableLogs.filter((log) => {
    const matchesSearch =
      searchFilter === "" ||
      log.message.toLowerCase().includes(searchFilter.toLowerCase()) ||
      (log.endpoint || "").toLowerCase().includes(searchFilter.toLowerCase());
    const matchesType = typeFilter === "all" || log.log_type === typeFilter;
    return matchesSearch && matchesType;
  });

  const uniqueTypes = Array.from(new Set(mutableLogs.map((log) => log.log_type))).sort();
  const errorCount = mutableLogs.filter((log) => {
    const kind = (log.log_type || "").toLowerCase();
    return kind === "error" || kind === "api_error" || (log.status_code ?? 200) >= 400;
  }).length;

  async function handleExport() {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      if (exportDate) params.set("date", exportDate);
      const response = await fetchAPI(`/api/admin/diagnostics/logs/export?${params.toString()}`);
      if (!response.ok) throw new Error("Failed to export diagnostics logs");
      const payload = await response.json();
      const data = payload?.data ?? payload;
      const csv = String(data?.csv || "");
      const filename = String(data?.filename || "diagnostics_logs.csv");

      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  }

  async function handleArchivefiltered(archived: boolean) {
    setIsArchiving(true);
    try {
      const response = await fetchAPI("/api/admin/diagnostics/logs/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          archived,
          log_type: typeFilter === "all" ? null : typeFilter,
          search: searchFilter.trim() || null,
          include_archived: true,
          max_rows: 1000,
        }),
      });
      if (!response.ok) throw new Error("Failed to update archive for filtered logs");
      const payload = await response.json();
      const data = payload?.data ?? payload;
      const archivedIds = new Set<string>(Array.isArray(data?.archived_ids) ? data.archived_ids : []);
      if (archivedIds.size) {
        if (archived) {
          setMutableLogs((prev) => prev.filter((item) => !item.id || !archivedIds.has(item.id)));
        } else {
          await reloadLogs(includeArchived);
        }
      }
    } finally {
      setIsArchiving(false);
    }
  }

  const statusBadgeClass = (code: number | undefined) => {
    if (!code) return "bg-deck text-ghost border-frame";
    return code >= 400 ? "bg-hazard-glass text-hazard border-hazard-hair" : "bg-hair/40 text-dim border-frame";
  };

  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell>
            <MetricBlock label="Total logs" value={formatCompact(mutableLogs.length)} helper="All diagnostic entries" tone="slate" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Errors" value={formatCompact(errorCount)} helper="Error logs" tone={errorCount > 0 ? "amber" : "slate"} />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Endpoints" value={formatCompact(new Set(mutableLogs.map((log) => log.endpoint).filter(Boolean)).size)} helper="Unique endpoints" tone="blue" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Log types" value={formatCompact(uniqueTypes.length)} helper="Different log categories" tone="amber" />
          </ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={exportDate} onChange={(event) => setExportDate(event.target.value)} className="w-auto" />
          <Button type="button" disabled={isExporting} onClick={() => void handleExport()} variant="outline" size="sm">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button type="button" disabled={isArchiving || filteredLogs.length === 0} onClick={() => void handleArchivefiltered(true)} variant="destructive" size="sm">
            <Archive className="h-3 w-3" /> {isArchiving ? "ARCHIVING…" : `ARCHIVE FILTERED (${filteredLogs.length})`}
          </Button>
          <Button type="button" disabled={isArchiving || filteredLogs.length === 0} onClick={() => void handleArchivefiltered(false)} variant="outline" size="sm">
            <Unarchive className="h-3.5 w-3.5" /> Unarchive filtered
          </Button>
          <label className="inline-flex items-center gap-2 rounded-none border border-frame bg-deck px-3 py-1.5 text-xs text-dim">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => {
                const checked = event.target.checked;
                setIncludeArchived(checked);
                if (!checked) setMutableLogs(logs);
              }}
              className="h-3.5 w-3.5 accent-hazard"
            />
            Include archived
          </label>
          {isReloading && <span className="text-xs text-phosphor font-mono">Reloading logs…</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Input
              value={searchFilter}
              onChange={(event) => setSearchFilter(event.target.value)}
              placeholder="Search message or endpoint..."
              className="pl-7"
            />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className="terminal-input w-auto"
          >
            <option value="all">All types</option>
            {uniqueTypes.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </div>

        <div className="max-h-[min(480px,calc(100dvh-380px))] overflow-auto [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Message</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Endpoint</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && filteredLogs.length === 0 ? (
                Array.from({ length: 8 }).map((_, index) => (
                  <TableRow key={`skeleton-${index}`}>
                    <TableCell colSpan={5} className="py-2">
                      <span className="skeleton block h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredLogs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-ghost">No logs match current filters.</TableCell>
                </TableRow>
              ) : (filteredLogs.slice(0, 50).map((log, idx) => (
                <TableRow key={idx} className="hover:bg-elev/40">
                  <TableCell className="font-mono text-[12.5px] text-ghost whitespace-nowrap">{new Date(log.timestamp).toLocaleTimeString()}</TableCell>
                  <TableCell>
                    <span className={cn("inline-block rounded-none border px-2 py-0.5 text-[12px] font-mono font-medium", logTypeColors[(log.log_type || "").toLowerCase()] || "bg-panel text-phosphor border-frame")}>
                      {log.log_type || "unknown"}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-sm truncate text-dim">{log.message}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {log.status_code ? (
                      <span className={cn("inline-block rounded-none px-2 py-0.5 text-[12px] font-mono font-semibold border", statusBadgeClass(log.status_code))}>
                        {log.status_code}
                      </span>
                    ) : (
                      <span className="text-[12px] font-mono text-ghost">—</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-xs truncate text-xs text-ghost">{log.endpoint || "—"}</TableCell>
                </TableRow>
              )))}
            </TableBody>
          </Table>
        </div>

        {isLoading && mutableLogs.length === 0 ? null : (
          <div className="table-pager">
            Showing {Math.min(50, filteredLogs.length)} of {filteredLogs.length} logs • Total in system: {mutableLogs.length}
          </div>
        )}
      </ZoneBody>
    </Zone>
  );
}

export default DiagnosticsLogsPanel;