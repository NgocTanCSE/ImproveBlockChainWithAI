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
  Clock,
  Shield,
  RefreshCw,
  Wallet,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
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
import { fetchUserHistory, fetchWalletBalance, type UserHistory, type WalletBalance, type Transaction, type BlockedTransfer, type UserWarning } from "@/lib/api";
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

    // Tự động tìm kiếm khi nhập đủ 42 ký tự (địa chỉ Ethereum hợp lệ)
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">
            Transaction History
          </h1>
          <p className="text-text-muted mt-1">
            View your transaction history and blocked transfers
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isLoading}
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? "" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Wallet Search */}
      <Card className="border-border-weak bg-bg-elevated">
        <CardContent className="pt-4">
          <div className="flex gap-3">
            <Input
              placeholder="Enter wallet address (0x...)"
              value={inputAddress}
              onChange={handleAddressChange}
              className="font-mono text-sm"
            />
            <Button onClick={handleSearch}>
              Search
            </Button>
          </div>
          <div className="flex items-center justify-between mt-3">
            <p className="text-xs text-text-primary">
              Currently viewing: <span className="font-mono text-text-muted">{formatAddress(walletAddress)}</span>
            </p>
            {balanceLoading ? (
              <div className="flex items-center gap-2 text-text-muted text-sm">
                <RefreshCw className="h-4 w-4 " />
                <span>Loading balance...</span>
              </div>
            ) : balance ? (
              <div className="flex items-center gap-2 bg-bg-elevated border border-border-weak rounded-none px-3 py-1.5">
                <Wallet className="h-4 w-4 text-text-muted" />
                <span className="text-sm font-semibold text-text-primary">
                  {balance.balance_eth.toFixed(4)} ETH
                </span>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <CheckCircle2 className="h-5 w-5 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {history?.summary?.total_transactions || 0}
              </p>
              <p className="text-sm text-text-muted">Total Transactions</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <Ban className="h-5 w-5 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {history?.summary?.total_blocked || 0}
              </p>
              <p className="text-sm text-text-muted">Blocked Transfers</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <AlertTriangle className="h-5 w-5 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {history?.summary?.total_warnings || 0}
              </p>
              <p className="text-sm text-text-muted">Warnings Received</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <Shield className="h-5 w-5 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {3 - (history?.summary?.warning_count || 0)}/3
              </p>
              <p className="text-sm text-text-muted">Warnings Left</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs for different history views */}
      <Tabs defaultValue="transactions" className="w-full">
        <TabsList className="grid w-full grid-cols-3 bg-bg-elevated">
          <TabsTrigger value="transactions" className="data-[state=active]:bg-bg-elevated">
            <CheckCircle2 className="h-4 w-4 mr-2" />
            Transactions
          </TabsTrigger>
          <TabsTrigger value="blocked" className="data-[state=active]:bg-bg-elevated">
            <Ban className="h-4 w-4 mr-2" />
            Blocked
          </TabsTrigger>
          <TabsTrigger value="warnings" className="data-[state=active]:bg-bg-elevated">
            <AlertTriangle className="h-4 w-4 mr-2" />
            Warnings
          </TabsTrigger>
        </TabsList>

        {/* Transactions Tab */}
        <TabsContent value="transactions">
          <Card className="border-border-weak bg-bg-elevated">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-text-primary">
                <History className="h-5 w-5 text-text-muted" />
                Transaction History
              </CardTitle>
              <CardDescription className="text-text-muted">
                All successful transactions for this wallet
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <RefreshCw className="h-8 w-8  text-text-muted" />
                </div>
              ) : history?.successful_transactions?.length === 0 ? (
                <div className="text-center py-12 text-text-muted">
                  <History className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No transactions found</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {history?.successful_transactions?.map((tx) => {
                    const t = tx as HistoryTransaction;
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between p-4 rounded-none bg-bg-elevated border border-border-weak"
                      >
                        <div className="flex items-center gap-4">
                          <div
                            className={`p-2.5 rounded-none ${t.direction === "sent"
                              ? "bg-bg-elevated border border-border-weak"
                              : "bg-bg-elevated border border-border-weak"
                              }`}
                          >
                            {t.direction === "sent" ? (
                              <ArrowUpRight className="h-5 w-5 text-text-muted" />
                            ) : (
                              <ArrowDownLeft className="h-5 w-5 text-text-muted" />
                            )}
                          </div>
                          <div>
                            <p className="font-medium text-text-primary">
                              {t.direction === "sent" ? "Sent" : "Received"}
                            </p>
                            <p className="text-sm text-text-muted font-mono">
                              {t.direction === "sent"
                                ? `To: ${formatAddress(t.to_address)}`
                                : `From: ${formatAddress(t.from_address)}`}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p
                            className={`font-semibold ${t.direction === "sent" ? "text-text-muted" : "text-text-muted"
                              }`}
                          >
                          {t.direction === "sent" ? "-" : "+"}
                          {t.amount_eth?.toFixed(4) || "0.0000"} ETH
                        </p>
                        <p className="text-xs text-text-primary">
                          {t.timestamp ? formatDate(t.timestamp) : "Pending"}
                        </p>
                      </div>
                      {t.is_flagged && (
                        <Badge variant="destructive" className="ml-3">
                          Flagged
                        </Badge>
                      )}
                    </div>);
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Blocked Transfers Tab */}
        <TabsContent value="blocked">
          <Card className="border-border-weak bg-bg-elevated">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-text-primary">
                <Ban className="h-5 w-5 text-text-muted" />
                Blocked Transfers
              </CardTitle>
              <CardDescription className="text-text-muted">
                Transfers that were blocked by the AI protection system
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <RefreshCw className="h-8 w-8  text-text-muted" />
                </div>
              ) : history?.blocked_transfers?.length === 0 ? (
                <div className="text-center py-12 text-text-muted">
                  <Shield className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No blocked transfers</p>
                  <p className="text-sm mt-1">Your transfers are safe!</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="border-border-weak">
                      <TableHead className="text-text-secondary">Time</TableHead>
                      <TableHead className="text-text-secondary">To Address</TableHead>
                      <TableHead className="text-text-secondary">Amount</TableHead>
                      <TableHead className="text-text-secondary">Risk Score</TableHead>
                      <TableHead className="text-text-secondary">Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history?.blocked_transfers?.map((transfer: BlockedTransfer) => (
                      <TableRow key={transfer.id} className="border-border-weak">
                        <TableCell className="text-text-secondary">
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-text-primary" />
                            <span className="text-sm">
                              {formatDate(transfer.blocked_at)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm text-text-secondary">
                          {formatAddress(transfer.receiver_address)}
                        </TableCell>
                        <TableCell className="text-text-primary font-medium">
                          {transfer.amount_eth?.toFixed(4) || "0.0000"} ETH
                        </TableCell>
                        <TableCell>
                          <span className={`font-semibold ${getRiskColor(transfer.risk_score)}`}>
                            {transfer.risk_score?.toFixed(0) || 0}%
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="destructive" className="text-xs">
                            {transfer.block_reason?.replace(/_/g, " ") || "High Risk"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Warnings Tab */}
        <TabsContent value="warnings">
          <Card className="border-border-weak bg-bg-elevated">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-text-primary">
                <AlertTriangle className="h-5 w-5 text-text-muted" />
                Risk Warnings
              </CardTitle>
              <CardDescription className="text-text-muted">
                Warnings received when attempting risky transfers (3 strikes = suspension)
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <RefreshCw className="h-8 w-8  text-text-muted" />
                </div>
              ) : history?.warnings?.length === 0 ? (
                <div className="text-center py-12 text-text-muted">
                  <CheckCircle2 className="h-12 w-12 mx-auto mb-4 text-text-muted opacity-50" />
                  <p>No warnings on record</p>
                  <p className="text-sm mt-1">You have a clean record!</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {history?.warnings?.map((warning: UserWarning) => (
                    <div
                      key={warning.id}
                      className="p-4 rounded-none bg-bg-elevated border border-border-weak"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-start gap-3">
                          <div className="p-2 rounded-none bg-bg-elevated">
                            <AlertTriangle className="h-5 w-5 text-text-muted" />
                          </div>
                          <div>
                            <p className="font-medium text-text-primary">
                              Warning #{warning.warning_number}: {warning.warning_type?.replace(/_/g, " ")}
                            </p>
                            <p className="text-sm text-text-muted mt-1">
                              Attempted transfer to:{" "}
                              <span className="font-mono">{formatAddress(warning.target_address)}</span>
                            </p>
                            <p className="text-sm text-text-primary mt-1">
                              Risk Score: <span className={getRiskColor(warning.risk_score)}>{warning.risk_score}%</span>
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <Badge
                            variant={warning.user_action === "cancelled" ? "outline" : "destructive"}
                            className="text-xs"
                          >
                            {warning.user_action === "cancelled" ? "Cancelled" : "Ignored"}
                          </Badge>
                          <p className="text-xs text-text-primary mt-2">
                            {formatDate(warning.created_at)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}


