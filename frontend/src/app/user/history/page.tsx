"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  History,
  Ban,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCw,
  Shield,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Empty } from "@/components/ui/empty";
import {
  fetchUserHistory,
  fetchWalletBalance,
  type UserHistory,
  type WalletBalance,
  type Transaction,
  type BlockedTransfer,
  type UserWarning,
} from "@/lib/api";
import { formatAddress, formatDate, getRiskColor } from "@/lib/utils";

interface HistoryTransaction extends Transaction {
  id: string;
  direction: "sent" | "received";
  amount_eth: number;
}

export default function UserHistoryPage() {
  const [walletAddress, setWalletAddress] = useState("");
  const [inputAddress, setInputAddress] = useState("");

  const { data: history, isLoading, refetch } = useQuery<UserHistory>({
    queryKey: ["userHistory", walletAddress],
    queryFn: () => fetchUserHistory(walletAddress),
    enabled: !!walletAddress,
  });

  const { data: balance, isLoading: balanceLoading } = useQuery<WalletBalance>({
    queryKey: ["walletBalance", walletAddress],
    queryFn: () => fetchWalletBalance(walletAddress),
    enabled: !!walletAddress,
  });

  const handleAddressChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputAddress(value);
    if (value.length === 42 && value.startsWith("0x")) {
      setWalletAddress(value.toLowerCase());
    }
  };

  const handleSearch = () => {
    if (inputAddress && inputAddress.startsWith("0x")) {
      setWalletAddress(inputAddress.toLowerCase());
    }
  };

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="HISTORY" meta={walletAddress ? <Badge variant="live">Tracking</Badge> : <Badge variant="outline">Idle</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-phosphor">Transaction History</h1>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Successful transfers // blocked attempts // warnings
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isLoading || !walletAddress}>
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </ZoneBody>
      </Zone>

      <Zone label="Address Lookup" framed={false}>
        <ZoneBody className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              placeholder="Wallet address (0x...)"
              value={inputAddress}
              onChange={handleAddressChange}
              className="flex-1"
            />
            <Button onClick={handleSearch} disabled={!inputAddress}>
              Search
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6rem] uppercase tracking-[0.06em]">
            <span className="text-ghost">
              Viewing: <span className="text-dim">{walletAddress ? formatAddress(walletAddress) : "—"}</span>
            </span>
            {balanceLoading ? (
              <span className="text-ghost">Loading balance...</span>
            ) : balance ? (
              <span className="inline-flex items-center gap-1.5 border border-frame bg-deck px-2 py-1 text-phosphor">
                <Wallet className="h-3 w-3 text-ghost" />
                {balance.balance_eth.toFixed(4)} ETH
              </span>
            ) : null}
          </div>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Total Tx</span>
          <Readout value={history?.summary?.total_transactions || 0} className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Blocked</span>
          <Readout value={history?.summary?.total_blocked || 0} tone="hazard" className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Warnings</span>
          <Readout value={history?.summary?.total_warnings || 0} tone="dim" className="mt-1.5" />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Warnings Left</span>
          <Readout value={`${3 - (history?.summary?.warning_count || 0)}/3`} tone="hazard" className="mt-1.5" />
        </ZoneCell>
      </ZoneGrid>

      <Tabs defaultValue="transactions" className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="transactions">
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
            Transactions
          </TabsTrigger>
          <TabsTrigger value="blocked">
            <Ban className="mr-1.5 h-3.5 w-3.5" />
            Blocked
          </TabsTrigger>
          <TabsTrigger value="warnings">
            <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
            Warnings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="transactions">
          <Zone label="Successful Transfers">
            <ZoneBody className="p-0">
              {isLoading ? (
                <div className="space-y-2 p-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 animate-pulse bg-elev" />
                  ))}
                </div>
              ) : history?.successful_transactions?.length === 0 ? (
                <Empty message="No transactions found for this wallet" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Dir</TableHead>
                      <TableHead>Counterparty</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history?.successful_transactions?.map((tx) => {
                      const t = tx as HistoryTransaction;
                      const outgoing = t.direction === "sent";
                      return (
                        <TableRow key={t.id}>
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
                              {outgoing
                                ? formatAddress(t.to_address)
                                : formatAddress(t.from_address)}
                              {t.is_flagged && <Badge variant="critical">Flagged</Badge>}
                            </span>
                          </TableCell>
                          <TableCell className={`text-right font-mono font-bold ${outgoing ? "text-hazard" : "text-phosphor"}`}>
                            {outgoing ? "-" : "+"}
                            {t.amount_eth?.toFixed(4) || "0.0000"} ETH
                          </TableCell>
                          <TableCell className="text-right font-mono text-[0.6rem] text-ghost">
                            {t.timestamp ? formatDate(t.timestamp) : "Pending"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </ZoneBody>
          </Zone>
        </TabsContent>

        <TabsContent value="blocked">
          <Zone label="Blocked Transfers" meta={<Badge variant="critical">{history?.blocked_transfers?.length ?? 0}</Badge>}>
            <ZoneBody className="p-0">
              {isLoading ? (
                <div className="space-y-2 p-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 animate-pulse bg-elev" />
                  ))}
                </div>
              ) : history?.blocked_transfers?.length === 0 ? (
                <Empty message="No blocked transfers // protection clear" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Receiver</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead className="text-right">Risk</TableHead>
                      <TableHead className="text-right">Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history?.blocked_transfers?.map((transfer: BlockedTransfer) => (
                      <TableRow key={transfer.id}>
                        <TableCell className="font-mono text-[0.6rem] text-ghost">
                          {formatDate(transfer.blocked_at)}
                        </TableCell>
                        <TableCell className="font-mono text-dim">
                          {formatAddress(transfer.receiver_address)}
                        </TableCell>
                        <TableCell className="font-mono text-phosphor">
                          {transfer.amount_eth?.toFixed(4) || "0.0000"} ETH
                        </TableCell>
                        <TableCell className={`text-right font-mono font-bold ${getRiskColor(transfer.risk_score)}`}>
                          {transfer.risk_score?.toFixed(0) || 0}%
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant="critical">
                            {transfer.block_reason?.replace(/_/g, " ") || "High Risk"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </ZoneBody>
          </Zone>
        </TabsContent>

        <TabsContent value="warnings">
          <Zone
            label="Risk Warnings"
            meta={<Badge variant="high">{history?.warnings?.length ?? 0} / 3 STRIKES</Badge>}
          >
            <ZoneBody className="p-0">
              {isLoading ? (
                <div className="space-y-2 p-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 animate-pulse bg-elev" />
                  ))}
                </div>
              ) : history?.warnings?.length === 0 ? (
                <Empty message="No warnings on record // clean history" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>#</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead className="text-right">Risk</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                      <TableHead className="text-right">Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history?.warnings?.map((warning: UserWarning) => (
                      <TableRow key={warning.id}>
                        <TableCell className="font-mono text-ghost">
                          {warning.warning_number}
                        </TableCell>
                        <TableCell className="text-phosphor">
                          {warning.warning_type?.replace(/_/g, " ")}
                        </TableCell>
                        <TableCell className="font-mono text-dim">
                          {formatAddress(warning.target_address)}
                        </TableCell>
                        <TableCell className={`text-right font-mono font-bold ${getRiskColor(warning.risk_score)}`}>
                          {warning.risk_score}%
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant={warning.user_action === "cancelled" ? "outline" : "critical"}>
                            {warning.user_action === "cancelled" ? "Cancelled" : "Ignored"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono text-[0.6rem] text-ghost">
                          {formatDate(warning.created_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </ZoneBody>
          </Zone>
        </TabsContent>
      </Tabs>

      {!walletAddress && (
        <div className="flex items-center gap-2 px-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
          <Shield className="h-3 w-3" />
          Enter a wallet address to hydrate the ledger
        </div>
      )}
    </div>
  );
}