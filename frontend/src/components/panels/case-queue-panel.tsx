"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchAPI } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";
import type { CaseItem, CaseSummary } from "../dashboard-utils";
import { MetricBlock, TablePager, formatAddress, formatCompact, formatPercent, formatDateTime } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search, ShieldCheck, ShieldAlert, XCircle, Archive } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";
import { SkeletonRows } from "@/components/dashboard/dash-primitives";

export default function CaseQueuePanel({
  cases,
  totalCount,
  caseSummary,
  contextQuery,
  isLoading = false,
}: {
  cases: CaseItem[];
  totalCount: number;
  caseSummary: CaseSummary | null;
  contextQuery: string;
  isLoading?: boolean;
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
    { name: "Pending review", key: "PENDING", value: pending, color: "var(--ghost)" },
    { name: "Confirmed fraud", key: "FRAUD", value: fraud, color: "var(--hazard)" },
    { name: "Verified safe", key: "VERIFIED", value: verified, color: "var(--dim)" },
    { name: "Ignored", key: "IGNORED", value: ignored, color: "var(--frame)" },
  ], [pending, verified, fraud, ignored]);

  const actionButtons = [
    { label: "Confirm fraud", action: "CONFIRM_FRAUD" as const, icon: ShieldCheck, variant: "neon-red" },
    { label: "Dismiss", action: "DISMISS" as const, icon: XCircle, variant: "ghost" },
    { label: "Escalate", action: "ESCALATE" as const, icon: ShieldAlert, variant: "outline" },
  ];

  return (
    <>
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell><MetricBlock label="Pending" value={formatCompact(caseSummary?.totals.PENDING ?? 0)} helper="Case queue" tone="slate" /></ZoneCell>
          <ZoneCell><MetricBlock label="Verified" value={formatCompact(caseSummary?.totals.VERIFIED ?? 0)} helper="Analyst review" tone="teal" /></ZoneCell>
          <ZoneCell><MetricBlock label="Fraud" value={formatCompact(caseSummary?.totals.FRAUD ?? 0)} helper="Confirmed risk" tone="amber" /></ZoneCell>
          <ZoneCell><MetricBlock label="Unassigned" value={formatCompact(caseSummary?.unassigned ?? 0)} helper="Assignment gap" tone="slate" /></ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Input value={searchTerm} onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }} placeholder="Search tx hash or wallet" className="pl-7" />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="terminal-input w-auto">
            <option value="all">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
            <option value="FRAUD">Fraud</option>
            <option value="ignored">Ignored</option>
          </select>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-dim" />
              <h3 className="text-[14px] font-semibold text-phosphor">Case status mix</h3>
            </div>
            <span className="font-mono text-[12px] text-ghost">{formatCompact(total)} cases</span>
          </div>

          <div className="flex h-2 w-full overflow-hidden bg-hair" aria-hidden="true">
            {chartData.map((entry) => (
              <div
                key={entry.key}
                style={{ width: `${total > 0 ? (entry.value / total) * 100 : 0}%`, background: entry.color }}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            {chartData.map((entry) => (
              <div key={entry.key} className="flex flex-col gap-1 border-t border-hair pt-2">
                <span className="flex items-center gap-2 text-[12.5px] text-dim">
                  <span className="h-1.5 w-1.5" style={{ background: entry.color }} />
                  {entry.name}
                </span>
                <span className="font-mono text-[15px] font-semibold text-phosphor">{formatCompact(entry.value)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* — Case table — */}
        <div className="shrink-0 overflow-x-auto">
          {isLoading && pagedCases.length === 0 ? (
            <SkeletonRows rows={pageSize} className="px-0 py-1" />
          ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" onClick={() => onSort("tx")} className="hover:text-phosphor text-[12px] tracking-wider">TX Hash</button></TableHead>
                <TableHead className="hidden sm:table-cell"><button type="button" onClick={() => onSort("risk")} className="hover:text-phosphor text-[12px] tracking-wider">Risk</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("status")} className="hover:text-phosphor text-[12px] tracking-wider">Status</button></TableHead>
                <TableHead className="hidden md:table-cell">Flag</TableHead>
                <TableHead className="hidden lg:table-cell">Actions</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedCases.map((item) => (
                <tr key={item.tx_hash} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[12.5px]">{formatAddress(item.tx_hash)}</TableCell>
                  <TableCell className="hidden font-mono text-[12.5px] sm:table-cell">{item.risk_score != null ? formatPercent(item.risk_score * 100) : "—"}</TableCell>
                  <TableCell><Badge variant={item.status === "FRAUD" ? "critical" : item.status === "PENDING" ? "high" : item.status === "VERIFIED" ? "safe" : "medium"}><span className="capitalize">{item.status.toLowerCase()}</span></Badge></TableCell>
                  <TableCell className="hidden font-mono text-[12.5px] text-dim md:table-cell">{item.flag_reason ?? (item.is_flagged ? "Flagged" : "—")}</TableCell>
                  <TableCell className="hidden lg:table-cell">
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
                    <button type="button" onClick={() => setSelectedCase(item)} className="text-dim hover:text-phosphor font-mono text-[12.5px]">Case details</button>
                  </TableCell>
                </tr>
              ))}
              {pagedCases.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center text-ghost">No cases match current filters.</TableCell></TableRow>
              ) : null}
            </TableBody>
          </Table>
          )}
        </div>

        {isLoading && sortedCases.length === 0 ? null : <TablePager
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
          onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          itemCount={Math.max(totalCount, sortedCases.length)}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />}
      </ZoneBody>
    </Zone>

      <DetailDialog
        open={selectedCase !== null}
        onClose={() => setSelectedCase(null)}
        title={selectedCase ? `CASE ${selectedCase.tx_hash.slice(0, 12)}…` : "CASE"}
        subtitle={selectedCase ? `${selectedCase.status.toLowerCase()} · risk ${selectedCase.risk_score ?? "—"}` : undefined}
      >
        {selectedCase ? (
          <div>
            <DetailRow label="Tx hash" value={selectedCase.tx_hash} />
            <DetailRow label="From" value={selectedCase.from_address} />
            <DetailRow label="To" value={selectedCase.to_address} />
            <DetailRow label="Value" value={selectedCase.value} />
            <DetailRow label="Risk score" value={selectedCase.risk_score ?? "—"} hazard={(selectedCase.risk_score ?? 0) > 80} />
            <DetailRow label="Status" value={selectedCase.status} />
            <DetailRow label="Assigned to" value={selectedCase.assigned_to || "Unassigned"} />
            <DetailRow label="Flagged" value={selectedCase.is_flagged ? "Yes" : "No"} hazard={selectedCase.is_flagged} />
            <DetailRow label="Flag reason" value={selectedCase.flag_reason || "—"} />
            <DetailRow label="Detected" value={selectedCase.timestamp ? formatDateTime(selectedCase.timestamp) : "—"} />
            <DetailRow label="Updated" value={selectedCase.updated_at ? formatDateTime(selectedCase.updated_at) : "—"} />

            <div className="mt-4 flex flex-wrap gap-2 border-t border-hair pt-4">
              {actionButtons.map((b) => (
                <Button
                  key={b.action}
                  type="button"
                  disabled={actingTxHash === selectedCase.tx_hash}
                  onClick={() => void handleCaseAction(selectedCase.tx_hash, b.action)}
                  variant={b.variant as any}
                  size="sm"
                >
                  {b.icon && <b.icon className="h-3.5 w-3.5" />}
                  {b.label}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}