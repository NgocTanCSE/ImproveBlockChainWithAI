"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
  Search,
  Download,
} from "lucide-react";
import {
  fetchWalletTransactionHistory,
  type WalletTransaction,
} from "@/lib/api";
import { DEMO_WALLET_ADDRESS, DEMO_DATA_LABEL } from "@/lib/demo";
import { formatAddress, formatDate } from "@/lib/utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type FilterType = "all" | "sent" | "received";

export default function UserTransactions() {
  const walletAddress = DEMO_WALLET_ADDRESS;
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<FilterType>("all");

  const { data: transactions, isLoading } = useQuery<WalletTransaction[]>({
    queryKey: ["walletTransactions", walletAddress],
    queryFn: () => fetchWalletTransactionHistory(walletAddress, 100),
    enabled: !!walletAddress,
  });

  const filteredTxs = useMemo(
    () =>
      (transactions || []).filter((tx) => {
        const matchesSearch =
          !searchTerm ||
          tx.counterparty.toLowerCase().includes(searchTerm.toLowerCase()) ||
          tx.tx_hash.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesFilter = filterType === "all" || tx.direction === filterType;
        return matchesSearch && matchesFilter;
      }),
    [transactions, searchTerm, filterType],
  );

  const stats = {
    total: transactions?.length || 0,
    sent: transactions?.filter((tx) => tx.direction === "sent").length || 0,
    received: transactions?.filter((tx) => tx.direction === "received").length || 0,
    flagged: transactions?.filter((tx) => tx.is_flagged).length || 0,
  };

  function exportCsv() {
    const header = "tx_hash,direction,counterparty,value_eth,block_number,timestamp,flagged";
    const rows = filteredTxs.map((tx) =>
      [
        tx.tx_hash,
        tx.direction,
        tx.counterparty,
        tx.value_eth ?? 0,
        tx.block_number ?? "",
        tx.timestamp ?? "",
        tx.is_flagged ? "1" : "0",
      ].join(","),
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sentinel-transactions.csv";
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="TRANSACTIONS" meta={<Badge variant="outline">{filteredTxs.length} ROWS</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-phosphor">Transaction Ledger</h1>
              <span
                className="border border-hazard-hair bg-hazard-glass px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-hazard"
                title="Synthetic demo wallet, not a real account"
              >
                {DEMO_DATA_LABEL}
              </span>
            </div>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              {formatAddress(walletAddress)} {"// full transfer history"}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={filteredTxs.length === 0}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Total</span>
          <Readout value={isLoading ? "—" : stats.total} className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Sent</span>
          <Readout value={isLoading ? "—" : stats.sent} tone="hazard" className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Received</span>
          <Readout value={isLoading ? "—" : stats.received} tone="dim" className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Flagged</span>
          <Readout value={isLoading ? "—" : stats.flagged} tone="hazard" className="mt-1.5" />
        </ZoneCell>
      </ZoneGrid>

      <Zone label="Filters" framed={false}>
        <ZoneBody className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ghost" />
            <Input
              placeholder="Search address or tx hash..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8"
            />
          </div>
          <div className="flex border border-frame">
            {(["all", "sent", "received"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setFilterType(type)}
                className={`px-3 py-1.5 font-mono text-[0.6rem] uppercase tracking-[0.06em] transition-colors ${
                  filterType === type
                    ? "bg-hazard-glass text-hazard"
                    : "text-ghost hover:bg-elev hover:text-phosphor"
                }`}
              >
                {type === "all" ? "All" : type === "sent" ? "Sent" : "Received"}
              </button>
            ))}
          </div>
        </ZoneBody>
      </Zone>

      <Zone label="Ledger">
        <ZoneBody className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-10 animate-pulse bg-elev" />
              ))}
            </div>
          ) : filteredTxs.length === 0 ? (
            <Empty message="No transactions match the current filter" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dir</TableHead>
                  <TableHead>Counterparty</TableHead>
                  <TableHead>Block</TableHead>
                  <TableHead className="text-right">Risk</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTxs.map((tx) => {
                  const outgoing = tx.direction === "sent";
                  return (
                    <TableRow key={tx.tx_hash}>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[0.6rem] uppercase text-dim">
                          {outgoing ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-hazard" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-dim" />
                          )}
                          {outgoing ? "Send" : "Recv"}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-dim">
                        <span className="inline-flex items-center gap-2">
                          {tx.counterparty_label || formatAddress(tx.counterparty)}
                          {tx.is_flagged && <Badge variant="critical">Flagged</Badge>}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-ghost">
                        {tx.block_number != null ? `#${tx.block_number}` : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-hazard">
                        {tx.counterparty_risk > 0 ? `${tx.counterparty_risk}%` : "—"}
                      </TableCell>
                      <TableCell className={`text-right font-mono font-bold ${outgoing ? "text-hazard" : "text-phosphor"}`}>
                        {outgoing ? "-" : "+"}
                        {(tx.value_eth ?? 0).toFixed(4)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[0.6rem] text-ghost">
                        {tx.timestamp ? formatDate(tx.timestamp) : "N/A"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </ZoneBody>
      </Zone>

      <div className="flex items-center gap-2 px-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
        <Clock className="h-3 w-3" />
        Ledger truncated at 100 rows // oldest first
      </div>
    </div>
  );
}