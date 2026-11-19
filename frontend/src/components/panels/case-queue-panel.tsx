"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchAPI } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";
import type { CaseItem, CaseSummary } from "../dashboard-utils";
import { MetricBlock, TablePager, formatAddress, formatCompact, formatPercent, formatDateTime, STATUS_COLORS, CHART_THEME } from "../dashboard-utils";
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search, ShieldCheck, ShieldAlert, XCircle, Archive } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";

export default function CaseQueuePanel({
  cases,
  totalCount,
  caseSummary,
  contextQuery,
}: {
  cases: CaseItem[];
  totalCount: number;
  caseSummary: CaseSummary | null;
  contextQuery: string;
}) {
  const { notify } = useToast();
  const [mutableCases, setMutableCases] = useState(cases);
  const [actingTxHash, setActingTxHash] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"risk" | "status" | "tx">("risk");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const pageSizeOptions = [8, 20, 50];
  const [selectedCase, setSelectedCase] = useState<CaseItem | null>(null);

  useEffect(() => {
    setMutableCases(cases);
  }, [cases]);

  const filteredCases = useMemo(() => {
    return mutableCases.filter((item) => {
      const matchesStatus = statusFilter === "all" || item.status === statusFilter;
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        item.tx_hash.toLowerCase().includes(keyword) ||
        item.from_address.toLowerCase().includes(keyword) ||
        item.to_address.toLowerCase().includes(keyword) ||
        (item.flag_reason || "").toLowerCase().includes(keyword);
      return matchesStatus && matchesKeyword;
    });
  }, [mutableCases, searchTerm, statusFilter]);

  const sortedCases = useMemo(() => {
    const sorted = [...filteredCases].sort((left, right) => {
      const multiplier = sortDir === "asc" ? 1 : -1;
      if (sortBy === "status") return left.status.localeCompare(right.status) * multiplier;
      if (sortBy === "tx") return left.tx_hash.localeCompare(right.tx_hash) * multiplier;
      return ((left.risk_score ?? 0) - (right.risk_score ?? 0)) * multiplier;
    });
    return sorted;
  }, [filteredCases, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(Math.max(totalCount, sortedCases.length) / pageSize));
  const pagedCases = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return sortedCases.slice(startIndex, startIndex + pageSize);
  }, [page, sortedCases, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function onSort(column: "risk" | "status" | "tx") {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(column);
    setSortDir(column === "risk" ? "desc" : "asc");
  }

  async function handleCaseAction(txHash: string, action: "CONFIRM_FRAUD" | "DISMISS" | "ESCALATE") {
    setActingTxHash(txHash);
    try {
      const response = await fetchAPI(`/api/cases/${encodeURIComponent(txHash)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to apply case action");
      }

      const payload = await response.json();
      const newStatus = (payload?.new_status || payload?.data?.new_status || "").toString();
      if (!newStatus) return;

      setMutableCases((previous) =>
        previous.map((item) =>
          item.tx_hash === txHash
            ? { ...item, status: newStatus, updated_at: new Date().toISOString() }
            : item
        )
      );
      notify(`Case ${txHash.slice(0, 10)}... -> ${newStatus}`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to apply case action";
      notify(message, "error");
    } finally {
      setActingTxHash(null);
    }
  }

  const pending = Number(caseSummary?.totals.PENDING ?? 0);
  const verified = Number(caseSummary?.totals.VERIFIED ?? 0);
  const fraud = Number(caseSummary?.totals.FRAUD ?? 0);
  const ignored = Number(caseSummary?.totals.IGNORED ?? caseSummary?.totals.ignored ?? 0);
  const total = pending + verified + fraud + ignored;

  const chartData = useMemo(() => [
    { name: "Pending Review", key: "PENDING", value: pending, color: STATUS_COLORS.PENDING },
    { name: "Verified Safe", key: "VERIFIED", value: verified, color: STATUS_COLORS.VERIFIED },
    { name: "Confirmed Fraud", key: "FRAUD", value: fraud, color: STATUS_COLORS.FRAUD },
    { name: "Ignored", key: "IGNORED", value: ignored, color: STATUS_COLORS.IGNORED },
  ], [pending, verified, fraud, ignored]);

  const actionButtons = [
    { label: "CONFIRM FRAUD", action: "CONFIRM_FRAUD" as const, icon: ShieldCheck, variant: "neon-red" },
    { label: "DISMISS", action: "DISMISS" as const, icon: XCircle, variant: "ghost" },
    { label: "ESCALATE", action: "ESCALATE" as const, icon: ShieldAlert, variant: "outline" },
  ];

  return (
    <>
    <Zone label="CASE QUEUE">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5"><MetricBlock label="Pending" value={formatCompact(caseSummary?.totals.PENDING ?? 0)} helper="Case queue" tone="amber" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Verified" value={formatCompact(caseSummary?.totals.VERIFIED ?? 0)} helper="Analyst review" tone="teal" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Fraud" value={formatCompact(caseSummary?.totals.FRAUD ?? 0)} helper="Confirmed risk" tone="amber" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Unassigned" value={formatCompact(caseSummary?.unassigned ?? 0)} helper="Assignment gap" tone="amber" /></ZoneCell>
        </ZoneGrid>
        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5"><MetricBlock label="Total cases" value={formatCompact(cases.length)} helper="Current dataset" tone="teal" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Flagged" value={formatCompact(cases.filter((item) => item.is_flagged).length)} helper="Risk signals" tone="amber" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Assigned" value={formatCompact(cases.filter((item) => Boolean(item.assigned_to)).length)} helper="Has owner" tone="slate" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Ignored" value={formatCompact(ignored)} helper="Closed out" tone="slate" /></ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Input value={searchTerm} onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }} placeholder="Search tx hash or wallet" className="pl-7" />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="terminal-input w-auto">
            <option value="all">All statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="FRAUD">FRAUD</option>
            <option value="ignored">ignored</option>
          </select>
        </div>

        <div className="grid shrink-0 gap-[var(--zone-gap)] xl:grid-cols-2">

          {/* — Case status mix — */}
          <div className="flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0">
              <ZoneBody className="min-h-0">
                <div className="flex items-center justify-between pb-3 border-b border-hair">
                  <div className="flex items-center gap-2"><Archive className="h-4 w-4 text-dim" /><h3 className="text-sm font-semibold text-phosphor">Case Status Mix</h3></div>
                  <span className="text-xs text-ghost font-mono">QUEUE BREAKDOWN</span>
                </div>
                <div className="h-[260px] w-full pt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart margin={{ top: 10, right: 10, left: -20, bottom: 10 }}>
                      <Pie data={chartData} dataKey="value" nameKey="name" innerRadius={60} outerRadius={80} strokeWidth={2}>
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: CHART_THEME.tooltipBg, borderColor: CHART_THEME.tooltipBorder, borderRadius: 0, color: CHART_THEME.text, fontSize: "12px" }}
                        formatter={(value: number, name: string) => [`${value} cases`, name]}
                      />
                      <Legend layout="horizontal" verticalAlign="bottom" align="center" formatter={(value: string, entry: any) => (<span className="text-xs text-ghost">{entry.name}</span>)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </ZoneBody>
            </Zone>
          </div>

          {/* — Quick actions — */}
          <div className="flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0">
              <ZoneBody className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-phosphor">Quick actions</h3>
                <div className="grid gap-2">
                  {chartData.filter((d) => d.value > 0).map((entry) => (
                    <div key={entry.key} className="flex items-center justify-between rounded-none border border-frame bg-panel p-3">
                      <span className="text-sm text-phosphor font-mono uppercase text-[0.65rem] tracking-wider">{entry.name}</span>
                      <span className="text-sm font-mono font-bold text-phosphor">{entry.value}</span>
                    </div>
                  ))}
                </div>
              </ZoneBody>
            </Zone>
          </div>
        </div>

        {/* — Case table — */}
        <div className="shrink-0 border border-frame rounded-none">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" onClick={() => onSort("tx")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">TX Hash</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("risk")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">Risk</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("status")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">Status</button></TableHead>
                <TableHead>FLAG</TableHead>
                <TableHead>ACTIONS</TableHead>
                <TableHead>DETAIL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedCases.map((item) => (
                <tr key={item.tx_hash} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[0.65rem]">{formatAddress(item.tx_hash)}</TableCell>
                  <TableCell className="font-mono text-[0.65rem]">{item.risk_score != null ? formatPercent(item.risk_score * 100) : "—"}</TableCell>
                  <TableCell><Badge variant={item.status === "FRAUD" ? "critical" : item.status === "PENDING" ? "high" : item.status === "VERIFIED" ? "safe" : "medium"}>{item.status}</Badge></TableCell>
                  <TableCell className="font-mono text-[0.65rem] text-dim">{item.flag_reason ?? (item.is_flagged ? "FLAGGED" : "—")}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {actionButtons.map((b) => (
                        <Button
                          key={b.action}
                          type="button"
                          disabled={actingTxHash === item.tx_hash}
                          onClick={() => void handleCaseAction(item.tx_hash, b.action)}
                          variant={b.variant as any}
                          size="sm"
                          className="justify-start"
                        >
                          {b.icon && <b.icon className="h-3 w-3" />}
                          {b.label}
                        </Button>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <button type="button" onClick={() => setSelectedCase(item)} className="text-dim hover:text-hazard font-mono uppercase text-[0.65rem] tracking-wider">CASE DETAILS</button>
                  </TableCell>
                </tr>
              ))}
              {pagedCases.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center text-ghost">No cases match current filters.</TableCell></TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>

        <TablePager
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
          onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          itemCount={Math.max(totalCount, sortedCases.length)}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </ZoneBody>
    </Zone>

      <DetailDialog
        open={selectedCase !== null}
        onClose={() => setSelectedCase(null)}
        title={selectedCase ? `CASE ${selectedCase.tx_hash.slice(0, 12)}…` : "CASE"}
        subtitle={selectedCase ? `${selectedCase.status.toUpperCase()} · RISK ${selectedCase.risk_score ?? "—"}` : undefined}
      >
        {selectedCase ? (
          <div>
            <DetailRow label="Tx hash" value={selectedCase.tx_hash} />
            <DetailRow label="From" value={selectedCase.from_address} />
            <DetailRow label="To" value={selectedCase.to_address} />
            <DetailRow label="Value" value={selectedCase.value} />
            <DetailRow label="Risk score" value={selectedCase.risk_score ?? "—"} hazard={(selectedCase.risk_score ?? 0) > 80} />
            <DetailRow label="Status" value={selectedCase.status} />
            <DetailRow label="Assigned to" value={selectedCase.assigned_to || "UNASSIGNED"} />
            <DetailRow label="Flagged" value={selectedCase.is_flagged ? "YES" : "NO"} hazard={selectedCase.is_flagged} />
            <DetailRow label="Flag reason" value={selectedCase.flag_reason || "—"} />
            <DetailRow label="Detected" value={selectedCase.timestamp ? formatDateTime(selectedCase.timestamp) : "—"} />
            <DetailRow label="Updated" value={selectedCase.updated_at ? formatDateTime(selectedCase.updated_at) : "—"} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}