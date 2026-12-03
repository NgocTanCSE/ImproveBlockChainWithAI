"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Shield,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  Wallet,
  Activity,
  CheckCircle2,
  Ban,
} from "lucide-react";
import Link from "next/link";
import {
  fetchUserHistory,
  fetchWalletBalance,
  type UserHistory,
} from "@/lib/api";
import { DEMO_WALLET_ADDRESS, DEMO_DATA_LABEL, demoUser } from "@/lib/demo";
import { formatAddress, formatDate } from "@/lib/utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function UserDashboard() {
  const walletAddress = DEMO_WALLET_ADDRESS;
  const user = demoUser();

  const { data: history, isLoading: historyLoading } = useQuery<UserHistory>({
    queryKey: ["userHistory", walletAddress],
    queryFn: () => fetchUserHistory(walletAddress),
    enabled: !!walletAddress,
  });

  const { data: balance, isLoading: balanceLoading } = useQuery({
    queryKey: ["walletBalance", walletAddress],
    queryFn: () => fetchWalletBalance(walletAddress),
    enabled: !!walletAddress,
  });

  const summary = history?.summary;
  const statCards = [
    { label: "Total Txs", value: summary?.total_transactions ?? 0, icon: Activity, tone: "default" as const },
    { label: "Blocked", value: summary?.total_blocked ?? 0, icon: Ban, tone: "hazard" as const },
    { label: "Warnings", value: summary?.total_warnings ?? 0, icon: AlertTriangle, tone: "dim" as const },
    { label: "Alert Count", value: summary?.warning_count ?? 0, icon: AlertTriangle, tone: "hazard" as const },
  ];

  const blockedTransfers = history?.blocked_transfers || [];
  const successfulTxs = history?.successful_transactions || [];

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="USER COCKPIT" meta="// PERSONAL">
        <ZoneBody className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-hazard" strokeWidth={2} />
              <h1 className="truncate text-phosphor">{user?.username || "Operator"}</h1>
            </div>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Transaction ledger // personal risk posture
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="border border-hazard-hair bg-hazard-glass px-2 py-1 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-hazard"
              title="Synthetic demo wallet, not a real account"
            >
              {DEMO_DATA_LABEL}
            </span>
            <Badge variant="live">Live</Badge>
            <span className="border border-frame bg-deck px-2 py-1 font-mono text-[0.6rem] text-dim">
              {formatAddress(walletAddress)}
            </span>
            <Link
              href="/user/wallet"
              className="inline-flex items-center gap-1.5 border border-frame px-2 py-1 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-dim transition-colors hover:border-hazard-hair hover:text-hazard"
            >
              <Wallet className="h-3 w-3" /> Wallet
            </Link>
          </div>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        {statCards.map((stat) => (
          <ZoneCell key={stat.label} className="p-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                {stat.label}
              </span>
              <stat.icon className="h-3.5 w-3.5 shrink-0 text-ghost" strokeWidth={1.75} />
            </div>
            {historyLoading ? (
              <div className="mt-2 h-6 w-16 animate-pulse bg-elev" />
            ) : (
              <Readout value={stat.value} tone={stat.tone} className="mt-1.5" />
            )}
          </ZoneCell>
        ))}
      </ZoneGrid>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-3">
        <Zone label="Balance" meta={<Badge variant="outline">ETH</Badge>}>
          <ZoneBody className="flex flex-col justify-between gap-3">
            <div>
              <p className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                Available funds
              </p>
              {balanceLoading ? (
                <div className="mt-2 h-9 w-32 animate-pulse bg-elev" />
              ) : (
                <Readout
                  value={`${balance?.balance_eth?.toFixed(4) || "0.0000"}`}
                  unit="ETH"
                  className="mt-1.5"
                />
              )}
            </div>
            <div className="border-t border-hair pt-2">
              <p className="font-mono text-[0.6rem] text-ghost break-all">
                {walletAddress}
              </p>
            </div>
          </ZoneBody>
        </Zone>

        <Zone
          label="Recent Activity"
          meta={
            <Link
              href="/user/transactions"
              className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost transition-colors hover:text-hazard"
            >
              View all →
            </Link>
          }
          className="lg:col-span-2"
        >
          <ZoneBody className="p-0">
            {historyLoading ? (
              <div className="space-y-2 p-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse bg-elev" />
                ))}
              </div>
            ) : successfulTxs.length === 0 ? (
              <Empty message="No transactions recorded" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Dir</TableHead>
                    <TableHead>Counterparty</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                    <TableHead className="text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {successfulTxs.slice(0, 6).map((tx) => {
                    const outgoing = tx.from_address === walletAddress;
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
                          {formatAddress(outgoing ? tx.to_address : tx.from_address)}
                        </TableCell>
                        <TableCell className={`text-right font-mono font-bold ${outgoing ? "text-hazard" : "text-phosphor"}`}>
                          {outgoing ? "-" : "+"}
                          {(tx.value_eth ?? 0).toFixed(4)}
                        </TableCell>
                        <TableCell className="text-right font-mono text-[0.6rem] text-ghost">
                          {formatDate(tx.timestamp || new Date().toISOString())}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </ZoneBody>
        </Zone>
      </div>

      <Zone label="Blocked Transfers" meta={<Badge variant="critical">{blockedTransfers.length}</Badge>}>
        <ZoneBody className="p-0">
          {historyLoading ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 animate-pulse bg-elev" />
              ))}
            </div>
          ) : blockedTransfers.length === 0 ? (
            <Empty message="No blocked transfers // wallet clear" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receiver</TableHead>
                  <TableHead>Sender</TableHead>
                  <TableHead className="text-right">Risk</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {blockedTransfers.slice(0, 8).map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="font-mono text-phosphor">
                      {formatAddress(tx.receiver_address)}
                    </TableCell>
                    <TableCell className="font-mono text-ghost">
                      {formatAddress(tx.sender_address)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-hazard">
                      {tx.risk_score.toFixed(1)}%
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-hazard">
                      {(tx.amount_eth ?? 0).toFixed(4)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </ZoneBody>
      </Zone>

      {history?.warnings && history.warnings.length > 0 && (
        <Zone label="Warnings" meta={<Badge variant="high">{history.warnings.length}</Badge>}>
          <ZoneBody className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead className="text-right">Risk</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.warnings.slice(0, 8).map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="text-phosphor">{w.warning_type}</TableCell>
                    <TableCell className="font-mono text-dim">
                      {formatAddress(w.target_address)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-hazard">
                      {w.risk_score.toFixed(1)}%
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ZoneBody>
        </Zone>
      )}
    </div>
  );
}