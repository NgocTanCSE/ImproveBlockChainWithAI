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
        <Loader2 className="h-4 w-4 animate-spin text-dim" />
        <span className="text-[13px] text-dim">Loading transfers…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <AlertTriangle className="h-5 w-5 text-hazard" strokeWidth={1.5} />
        <p className="text-[13px] text-hazard">{error}</p>
        <Button variant="outline" size="sm" onClick={onReload}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ghost" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search hash or counterparty"
              aria-label="Search transactions"
              className="wallet-control w-[260px] pl-8"
            />
          </div>
          <div className="flex gap-1">
            {(["all", "sent", "received"] as DirectionFilter[]).map((value) => (
              <button
                key={value}
                type="button"
                data-active={direction === value}
                onClick={() => {
                  setDirection(value);
                  setPage(1);
                }}
                className="wallet-segment min-w-[62px]"
              >
                {value === "all" ? "All" : value === "sent" ? "Sent" : "Received"}
              </button>
            ))}
          </div>
          <label className="inline-flex h-[34px] cursor-pointer items-center gap-2 border border-frame bg-panel px-3 text-[12.5px] text-dim">
            <input
              type="checkbox"
              checked={flaggedOnly}
              onChange={(event) => {
                setFlaggedOnly(event.target.checked);
                setPage(1);
              }}
              className="h-3.5 w-3.5 accent-[var(--hazard)]"
            />
            Flagged only
          </label>
        </div>
        <span className="text-[12px] text-ghost">
          {rows.length} of {transactions.length} transfers
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty
          message={
            transactions.length
              ? "No transfers match the current filter."
              : "No transactions found for this address."
          }
        />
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
                <TableHead className="text-right">Timestamp</TableHead>
                <TableHead className="text-right">Case</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((tx) => {
                const invalid = !/^0x[a-f0-9]{40}$/.test((tx.counterparty || "").toLowerCase());
                return (
                  <TableRow key={tx.tx_hash} className={tx.is_flagged ? "bg-elev/60" : undefined}>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[12.5px] ${
                          tx.direction === "sent" ? "text-phosphor" : "text-dim"
                        }`}
                      >
                        {tx.direction === "sent" ? (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        )}
                        {tx.direction === "sent" ? "Sent" : "Received"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="min-w-0">
                        {invalid ? (
                          <button
                            type="button"
                            onClick={() => onInvalidAddress?.(tx.counterparty)}
                            className="block max-w-[260px] truncate text-left text-[13px] text-dim hover:text-phosphor"
                          >
                            {tx.counterparty_label || shortAddress(tx.counterparty)}
                          </button>
                        ) : (
                          <Link
                            href={`/insights/wallet/${tx.counterparty}${contextQuery}`}
                            className="block max-w-[260px] truncate text-[13px] text-phosphor transition-colors hover:text-hazard"
                          >
                            {tx.counterparty_label || shortAddress(tx.counterparty)}
                          </Link>
                        )}
                        <p className="max-w-[260px] truncate font-mono text-[11.5px] text-ghost">{tx.counterparty}</p>
                        {invalid && (
                          <Badge variant="medium" className="mt-1">
                            Invalid
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant={riskVariant(Number(tx.counterparty_risk || 0))}>
                        {Number(tx.counterparty_risk || 0).toFixed(0)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[13px] font-semibold text-phosphor">
                      {formatEth(tx.value_eth)}
                      <span className="ml-1 font-sans text-[10.5px] font-normal text-ghost">ETH</span>
                    </TableCell>
                    <TableCell>
                      {tx.is_flagged ? (
                        <span className="inline-flex items-center gap-1.5 text-[12px] text-hazard">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span className="max-w-[180px] truncate">{tx.flag_reason ? tx.flag_reason.replace(/_/g, " ") : "Flagged"}</span>
                        </span>
                      ) : (
                        <span className="text-[12px] text-ghost">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-[12px] text-dim">
                      {tx.timestamp ? new Date(tx.timestamp).toLocaleString() : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {tx.is_flagged && tx.tx_hash ? (
                        <Link
                          href={`/insights/case/${tx.tx_hash}`}
                          className="inline-flex items-center gap-1 text-[12px] text-dim hover:text-hazard"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="text-[12px] text-ghost">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-frame bg-deck px-3 py-2.5 text-[11.5px] text-ghost">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(rows.length, safePage * PAGE_SIZE)} of {rows.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={safePage <= 1}
                className="wallet-segment h-8 min-w-[60px]"
              >
                Previous
              </button>
              <span className="px-1.5 text-dim">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={safePage >= totalPages}
                className="wallet-segment h-8 min-w-[60px]"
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