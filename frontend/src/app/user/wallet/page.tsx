"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Wallet,
  Send,
  Copy,
  Check,
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  Shield,
  AlertTriangle,
} from "lucide-react";
import Link from "next/link";
import {
  fetchWalletBalance,
  fetchWalletStats,
  fetchWalletTransactionHistory,
  type WalletBalance,
  type WalletStats,
  type WalletTransaction,
} from "@/lib/api";
import { DEMO_WALLET_ADDRESS, DEMO_DATA_LABEL } from "@/lib/demo";
import { formatAddress, formatEthValue, formatDate } from "@/lib/utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function UserWallet() {
  const walletAddress = DEMO_WALLET_ADDRESS;
  const [copied, setCopied] = useState(false);

  const { data: balance, isLoading: balanceLoading } = useQuery<WalletBalance>({
    queryKey: ["walletBalance", walletAddress],
    queryFn: () => fetchWalletBalance(walletAddress),
    enabled: !!walletAddress,
  });

  const { data: walletStats, isLoading: statsLoading } = useQuery<WalletStats>({
    queryKey: ["walletStats", walletAddress],
    queryFn: () => fetchWalletStats(walletAddress),
    enabled: !!walletAddress,
  });

  const { data: transactions, isLoading: txLoading } = useQuery<WalletTransaction[]>({
    queryKey: ["walletTransactions", walletAddress],
    queryFn: () => fetchWalletTransactionHistory(walletAddress, 5),
    enabled: !!walletAddress,
  });

  const riskScore = balance?.risk_score || 0;
  const riskLabel = riskScore > 80 ? "HIGH" : riskScore > 50 ? "MEDIUM" : "LOW";

  const copyAddress = () => {
    navigator.clipboard.writeText(walletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="WALLET" meta={`// ${riskLabel} RISK`}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-phosphor">Wallet Control</h1>
              <span
                className="border border-hazard-hair bg-hazard-glass px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-hazard"
                title="Synthetic demo wallet, not a real account"
              >
                {DEMO_DATA_LABEL}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="font-mono text-[0.7rem] text-dim">{walletAddress}</span>
              <button
                type="button"
                onClick={copyAddress}
                title="Copy address"
                className="inline-flex items-center gap-1 border border-frame px-1.5 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost transition-colors hover:border-hazard-hair hover:text-hazard"
              >
                {copied ? <Check className="h-3 w-3 text-hazard" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
          <Link href="/user/exchange">
            <Button size="sm">
              <Send className="h-3.5 w-3.5" />
              Send Assets
            </Button>
          </Link>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={3} className="grid-cols-1 sm:grid-cols-3">
        <ZoneCell className="p-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
              Balance
            </span>
            <RefreshCw className="h-3.5 w-3.5 text-ghost" />
          </div>
          {balanceLoading ? (
            <div className="mt-2 h-7 w-28 animate-pulse bg-elev" />
          ) : (
            <Readout
              value={`${balance?.balance_eth?.toFixed(4) || "0.0000"}`}
              unit="ETH"
              className="mt-1.5"
            />
          )}
        </ZoneCell>

        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
            Sent
          </span>
          {statsLoading ? (
            <div className="mt-2 h-7 w-20 animate-pulse bg-elev" />
          ) : (
            <Readout
              value={`${walletStats?.eth_sent?.toFixed(2) || "0"}`}
              unit={`ETH / ${walletStats?.sent_count || 0} TX`}
              tone="hazard"
              className="mt-1.5"
            />
          )}
        </ZoneCell>

        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
            Received
          </span>
          {statsLoading ? (
            <div className="mt-2 h-7 w-20 animate-pulse bg-elev" />
          ) : (
            <Readout
              value={`${walletStats?.eth_received?.toFixed(2) || "0"}`}
              unit={`ETH / ${walletStats?.received_count || 0} TX`}
              tone="dim"
              className="mt-1.5"
            />
          )}
        </ZoneCell>
      </ZoneGrid>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-3">
        <Zone label="Risk Assessment" meta={<Badge variant={riskScore > 50 ? "critical" : "safe"}>{riskLabel}</Badge>}>
          <ZoneBody className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center border ${
                  riskScore > 50
                    ? "border-hazard-hair bg-hazard-glass text-hazard"
                    : "border-frame bg-deck text-dim"
                }`}
              >
                {riskScore > 50 ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <Shield className="h-4 w-4" />
                )}
              </div>
              <div>
                <Readout
                  value={`${riskScore.toFixed(1)}`}
                  unit="%"
                  tone={riskScore > 50 ? "hazard" : "default"}
                />
                <p className="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                  Composite wallet risk
                </p>
              </div>
            </div>
            <Hazbar value={riskScore} label="Hazard level" />
            <p className="border-t border-hair pt-2 font-mono text-[0.6rem] leading-relaxed text-ghost">
              Model-derived score. Frozen above 90% or three ignored warnings.
            </p>
          </ZoneBody>
        </Zone>

        <Zone
          label="Recent Transactions"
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
            {txLoading ? (
              <div className="space-y-2 p-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-9 animate-pulse bg-elev" />
                ))}
              </div>
            ) : !transactions || transactions.length === 0 ? (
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
                  {transactions.map((tx) => (
                    <TableRow key={tx.tx_hash}>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[0.6rem] uppercase text-dim">
                          {tx.direction === "sent" ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-hazard" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-dim" />
                          )}
                          {tx.direction === "sent" ? "Send" : "Recv"}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-dim">
                        {formatAddress(tx.counterparty)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-phosphor">
                        {tx.direction === "sent" ? "-" : "+"}
                        {formatEthValue(tx.value_eth || 0)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[0.6rem] text-ghost">
                        {formatDate(tx.timestamp || new Date().toISOString())}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </ZoneBody>
        </Zone>
      </div>
    </div>
  );
}