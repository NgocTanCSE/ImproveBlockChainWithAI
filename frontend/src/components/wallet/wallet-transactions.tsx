"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ExternalLink, Loader2, Search } from "lucide-react";

import type { WalletTransaction } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatEth } from "./wallet-analytics";
import { shortAddress } from "./wallet-graph-layout";

type WalletTransactionsProps = {
  transactions: WalletTransaction[];
  loading?: boolean;
  error?: string | null;
  contextQuery: string;
  onReload: () => void;
  onInvalidAddress?: (address: string) => void;
};

type DirectionFilter = "all" | "sent" | "received";
const PAGE_SIZE = 15;

function riskVariant(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 90) return "critical";
  if (score >= 70) return "high";
  if (score >= 50) return "medium";
  return "low";
}

export function WalletTransactions({
  transactions,
  loading = false,
  error = null,
  contextQuery,
  onReload,
  onInvalidAddress,
}: WalletTransactionsProps) {
  const [direction, setDirection] = useState<DirectionFilter>("all");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (direction !== "all" && tx.direction !== direction) return false;
      if (flaggedOnly && !tx.is_flagged) return false;
      if (!needle) return true;
      return (
        (tx.counterparty || "").toLowerCase().includes(needle) ||
        (tx.counterparty_label || "").toLowerCase().includes(needle) ||
        (tx.tx_hash || "").toLowerCase().includes(needle)
      );
    });
  }, [transactions, direction, flaggedOnly, query]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16">
        <Loader2 className="h-5 w-5 animate-spin text-dim" />
        <span className="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">Loading transfers...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <AlertTriangle className="h-6 w-6 text-hazard" strokeWidth={1.5} />
        <p className="font-mono text-[0.62rem] uppercase tracking-[0.06em] text-hazard">{error}</p>
        <Button variant="outline" size="sm" onClick={onReload}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3 w-3 text-ghost" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Search hash / counterparty"
            aria-label="Search transactions"
            className="w-56 border border-frame bg-panel py-1 pl-7 pr-2 font-mono text-[0.6rem] text-phosphor outline-none placeholder:text-ghost focus:border-hazard-hair"
          />
        </div>
        <div className="flex gap-px">
          {(["all", "sent", "received"] as DirectionFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setDirection(value);
                setPage(1);
              }}
              className={`border px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] ${
                direction === value
                  ? "border-hazard-hair bg-hazard-glass text-hazard"
                  : "border-frame bg-panel text-dim hover:text-phosphor"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim">
          <input
            type="checkbox"
            checked={flaggedOnly}
            onChange={(event) => {
              setFlaggedOnly(event.target.checked);
              setPage(1);
            }}
            className="h-3 w-3 accent-[var(--hazard)]"
          />
          Flagged only
        </label>
        <span className="ml-auto font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
          {rows.length} / {transactions.length} rows
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty message={transactions.length ? "No transfers match the current filter." : "No transactions found for this address."} />
      ) : (
        <div className="border border-frame">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Movement</TableHead>
                <TableHead>Counterparty</TableHead>
                <TableHead className="text-right">Risk</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead>Flag</TableHead>
                <TableHead className="text-right">Block time</TableHead>
                <TableHead className="text-right">Case</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((tx) => {
                const invalid = !/^0x[a-f0-9]{40}$/.test((tx.counterparty || "").toLowerCase());
                return (
                  <TableRow key={tx.tx_hash} className={tx.is_flagged ? "bg-elev" : undefined}>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[0.58rem] uppercase tracking-[0.05em] ${
                          tx.direction === "sent" ? "text-hazard" : "text-dim"
                        }`}
                      >
                        {tx.direction === "sent" ? (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        )}
                        {tx.direction === "sent" ? "Send" : "Recv"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="min-w-0">
                        {invalid ? (
                          <button
                            type="button"
                            onClick={() => onInvalidAddress?.(tx.counterparty)}
                            className="font-mono text-[0.58rem] text-ghost hover:text-hazard"
                          >
                            {tx.counterparty_label || shortAddress(tx.counterparty)}
                          </button>
                        ) : (
                          <Link
                            href={`/insights/wallet/${tx.counterparty}${contextQuery}`}
                            className="block truncate font-mono text-[0.58rem] text-dim transition-colors hover:text-hazard"
                          >
                            {tx.counterparty_label || shortAddress(tx.counterparty)}
                          </Link>
                        )}
                        <p className="truncate font-mono text-[0.5rem] text-ghost">{tx.counterparty}</p>
                        {invalid && <Badge variant="medium" className="mt-0.5">Invalid</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant={riskVariant(Number(tx.counterparty_risk || 0))}>
                        {Number(tx.counterparty_risk || 0).toFixed(0)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[0.6rem] font-bold text-phosphor">
                      {formatEth(tx.value_eth)}
                    </TableCell>
                    <TableCell>
                      {tx.is_flagged ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[0.52rem] uppercase tracking-[0.05em] text-hazard">
                          <AlertTriangle className="h-3 w-3" />
                          {tx.flag_reason || "Flagged"}
                        </span>
                      ) : (
                        <span className="font-mono text-[0.52rem] text-ghost">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[0.55rem] text-ghost">
                      {tx.timestamp ? new Date(tx.timestamp).toLocaleString() : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {tx.is_flagged && tx.tx_hash ? (
                        <Link
                          href={`/insights/case/${tx.tx_hash}`}
                          className="inline-flex items-center gap-1 font-mono text-[0.55rem] uppercase tracking-[0.05em] text-dim hover:text-hazard"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="font-mono text-[0.55rem] text-ghost">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-frame bg-deck px-2.5 py-2 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(rows.length, safePage * PAGE_SIZE)} of {rows.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={safePage <= 1}
                className="border border-frame bg-panel px-2 py-0.5 text-dim hover:text-phosphor disabled:opacity-30"
              >
                Prev
              </button>
              <span className="px-1 text-dim">{safePage} / {totalPages}</span>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={safePage >= totalPages}
                className="border border-frame bg-panel px-2 py-0.5 text-dim hover:text-phosphor disabled:opacity-30"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default WalletTransactions;