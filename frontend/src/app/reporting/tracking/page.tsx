"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Radar,
  Eye,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  Link2,
  X,
  Wallet as WalletIcon,
  Activity,
  ExternalLink,
  Clock,
  History,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  fetchWallets,
  fetchWalletConnections,
  fetchWalletStats,
  fetchWalletTransactionHistory,
  type Wallet,
  type WalletConnectionsResponse,
  type WalletStats,
  type WalletTransaction,
} from "@/lib/api";
import {
  formatAddress,
  getRiskColor,
  getRiskLevel,
  getStatusColor,
  formatDate,
} from "@/lib/utils";

export default function AdminTracking() {
  const [selectedWallet, setSelectedWallet] = useState<Wallet | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  // Fetch wallets under monitoring (under_review or suspended)
  const { data: monitoredWallets, isLoading } = useQuery<Wallet[]>({
    queryKey: ["monitoredWallets"],
    queryFn: async () => {
      const underReview = await fetchWallets({ account_status: "under_review", limit: 50 });
      const suspended = await fetchWallets({ account_status: "suspended", limit: 50 });
      const frozen = await fetchWallets({ account_status: "frozen", limit: 50 });
      return [...underReview, ...suspended, ...frozen];
    },
    refetchInterval: 30000,
  });

  // Fetch connections for selected wallet
  const { data: connections, isLoading: connectionsLoading } =
    useQuery<WalletConnectionsResponse>({
      queryKey: ["walletConnections", selectedWallet?.address],
      queryFn: () => fetchWalletConnections(selectedWallet!.address),
      enabled: !!selectedWallet,
    });

  // Fetch wallet stats (ETH sent/received)
  const { data: walletStats, isLoading: statsLoading } = useQuery<WalletStats>({
    queryKey: ["walletStats", selectedWallet?.address],
    queryFn: () => fetchWalletStats(selectedWallet!.address),
    enabled: !!selectedWallet,
  });

  // Fetch transaction history
  const { data: transactions, isLoading: txLoading } = useQuery<WalletTransaction[]>({
    queryKey: ["walletTransactions", selectedWallet?.address],
    queryFn: () => fetchWalletTransactionHistory(selectedWallet!.address, 50),
    enabled: !!selectedWallet,
  });

  // Filter incoming connections
  const incomingConnections = connections?.connections.filter(c => c.direction === "incoming") || [];
  const outgoingConnections = connections?.connections.filter(c => c.direction === "outgoing") || [];

  const handleWalletClick = (wallet: Wallet) => {
    setSelectedWallet(wallet);
    setIsSheetOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-text-primary">
          Wallet <span className="text-text-muted">Tracking</span>
        </h1>
        <p className="text-text-muted mt-1">
          Monitor flagged wallets and their network connections
        </p>
      </div>

      {/* Monitoring Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="border-border-weak  transition-none hover: hover:border-border-weak">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <Eye className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-bold text-text-muted">
                {monitoredWallets?.filter((w) => w.account_status === "under_review")
                  .length || 0}
              </p>
              <p className="text-sm text-text-muted">Under Review</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak  transition-none hover: hover:border-border-weak">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <AlertTriangle className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-bold text-text-muted">
                {monitoredWallets?.filter((w) => w.account_status === "suspended")
                  .length || 0}
              </p>
              <p className="text-sm text-text-muted">Suspended</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak  transition-none hover: hover:border-border-weak">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <Radar className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-bold text-text-muted">
                {monitoredWallets?.length || 0}
              </p>
              <p className="text-sm text-text-muted">Total Monitored</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Wallet List */}
      <Card className="border-border-weak">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radar className="h-5 w-5 text-text-muted" />
            Monitored Wallets
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Radar className="h-8 w-8  text-text-muted" />
            </div>
          ) : monitoredWallets?.length === 0 ? (
            <div className="text-center py-12 text-text-muted">
              <Eye className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No wallets currently under monitoring</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {monitoredWallets?.map((wallet) => (
                <div
                  key={wallet.id}
                  onClick={() => handleWalletClick(wallet)}
                  className="group cursor-pointer rounded-none border border-border-weak bg-bg-elevated p-4 transition-none hover:border-border-weak hover: hover:bg-bg-elevated"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-none bg-bg-elevated border border-border-weak group-hover:border-border-weak">
                        <WalletIcon className="h-4 w-4 text-text-muted" />
                      </div>
                      <div>
                        <p className="font-mono text-sm text-text-primary group-hover:text-text-muted transition-colors">
                          {formatAddress(wallet.address)}
                        </p>
                        <p className="text-xs text-text-muted">
                          {wallet.label || wallet.entity_type}
                        </p>
                      </div>
                    </div>
                    <Badge className={getStatusColor(wallet.account_status)}>
                      {wallet.account_status.replace("_", " ")}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <p className="text-xs text-text-muted">Risk Score</p>
                      <p
                        className={`text-lg font-bold ${getRiskColor(
                          wallet.risk_score
                        )}`}
                      >
                        {wallet.risk_score.toFixed(0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-text-muted">Transactions</p>
                      <p className="text-lg font-bold text-text-primary">
                        {wallet.total_transactions || 0}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatDate(wallet.last_activity_at)}
                    </span>
                    <span className="flex items-center gap-1 text-text-muted opacity-0 group-hover:opacity-100 transition-opacity">
                      View Details
                      <ExternalLink className="h-3 w-3" />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Wallet Detail Sheet (Overlay) */}
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-2xl overflow-y-auto">
          {selectedWallet && (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  <WalletIcon className="h-5 w-5 text-text-muted" />
                  Wallet Details
                </SheetTitle>
                <SheetDescription className="font-mono">
                  {selectedWallet.address}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-6 space-y-6">
                {/* Wallet Stats */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="rounded-none border border-border-weak bg-bg-elevated p-4">
                    <p className="text-xs text-text-muted mb-1">Risk Score</p>
                    <p
                      className={`text-3xl font-bold ${getRiskColor(
                        selectedWallet.risk_score
                      )}`}
                    >
                      {selectedWallet.risk_score.toFixed(0)}
                    </p>
                    <Badge
                      variant={
                        selectedWallet.risk_score >= 90
                          ? "critical"
                          : selectedWallet.risk_score >= 70
                            ? "high"
                            : "medium"
                      }
                      className="mt-2"
                    >
                      {getRiskLevel(selectedWallet.risk_score)}
                    </Badge>
                  </div>

                  <div className="rounded-none border border-border-weak bg-bg-elevated p-4">
                    <p className="text-xs text-text-muted mb-1">Status</p>
                    <Badge
                      className={`text-lg px-3 py-1 ${getStatusColor(
                        selectedWallet.account_status
                      )}`}
                    >
                      {selectedWallet.account_status.replace("_", " ")}
                    </Badge>
                    <p className="text-xs text-text-muted mt-2">
                      Type: {selectedWallet.entity_type}
                    </p>
                  </div>
                </div>

                {/* Transaction Stats */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded-none border border-border-weak bg-bg-elevated p-3 text-center">
                    <Activity className="h-5 w-5 mx-auto mb-1 text-text-muted" />
                    <p className="text-lg font-bold text-text-primary">
                      {walletStats?.total_transactions ?? selectedWallet.total_transactions ?? 0}
                    </p>
                    <p className="text-xs text-text-muted">Transactions</p>
                  </div>
                  <div className="rounded-none border border-border-weak bg-bg-elevated p-3 text-center">
                    <ArrowUpRight className="h-5 w-5 mx-auto mb-1 text-text-muted" />
                    <p className="text-lg font-bold text-text-muted">
                      {statsLoading ? "..." : walletStats?.eth_sent?.toFixed(4) ?? "0"} ETH
                    </p>
                    <p className="text-xs text-text-muted">ETH Sent ({walletStats?.sent_count ?? 0} txs)</p>
                  </div>
                  <div className="rounded-none border border-border-weak bg-bg-elevated p-3 text-center">
                    <ArrowDownLeft className="h-5 w-5 mx-auto mb-1 text-text-muted" />
                    <p className="text-lg font-bold text-text-muted">
                      {statsLoading ? "..." : walletStats?.eth_received?.toFixed(4) ?? "0"} ETH
                    </p>
                    <p className="text-xs text-text-muted">ETH Received ({walletStats?.received_count ?? 0} txs)</p>
                  </div>
                </div>

                <Separator />

                {/* Tabs for Connections and Transaction History */}
                <Tabs defaultValue="connections" className="w-full">
                  <TabsList className="grid w-full grid-cols-3">
                    <TabsTrigger value="connections">
                      <Link2 className="h-4 w-4 mr-2" />
                      All Connections
                    </TabsTrigger>
                    <TabsTrigger value="incoming">
                      <ArrowDownLeft className="h-4 w-4 mr-2" />
                      Incoming ({incomingConnections.length})
                    </TabsTrigger>
                    <TabsTrigger value="history">
                      <History className="h-4 w-4 mr-2" />
                      Transaction History
                    </TabsTrigger>
                  </TabsList>

                  {/* All Connections Tab */}
                  <TabsContent value="connections" className="mt-4">
                    <h3 className="text-lg font-semibold text-text-primary mb-4 flex items-center gap-2">
                      <Link2 className="h-5 w-5 text-text-muted" />
                      Network Connections
                      {connections && (
                        <Badge variant="secondary">
                          {connections.total_connections} connections
                        </Badge>
                      )}
                    </h3>

                    {connectionsLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Radar className="h-6 w-6  text-text-muted" />
                      </div>
                    ) : connections?.connections.length === 0 ? (
                      <p className="text-center py-8 text-text-muted">
                        No connections found
                      </p>
                    ) : (
                      <div className="space-y-3 max-h-[400px] overflow-y-auto">
                        {connections?.connections.map((conn, idx) => (
                          <div
                            key={idx}
                            className={`flex items-center justify-between p-3 rounded-none border ${conn.risk_score >= 70
                              ? "border-border-weak "
                              : conn.risk_score >= 50
                                ? "border-border-weak "
                                : "border-border-weak bg-bg-elevated"
                              }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`p-2 rounded-none ${conn.direction === "outgoing"
                                  ? "bg-bg-elevated"
                                  : "bg-bg-elevated"
                                  }`}
                              >
                                {conn.direction === "outgoing" ? (
                                  <ArrowUpRight
                                    className={`h-4 w-4 ${conn.direction === "outgoing"
                                      ? "text-text-muted"
                                      : "text-text-muted"
                                      }`}
                                  />
                                ) : (
                                  <ArrowDownLeft className="h-4 w-4 text-text-muted" />
                                )}
                              </div>
                              <div>
                                <p className="font-mono text-sm text-text-primary">
                                  {formatAddress(conn.address)}
                                </p>
                                <div className="flex items-center gap-2 mt-1">
                                  <span className="text-xs text-text-muted">
                                    {conn.label || conn.entity_type}
                                  </span>
                                  <Badge
                                    className={getStatusColor(conn.account_status)}
                                    variant="outline"
                                  >
                                    {conn.account_status}
                                  </Badge>
                                </div>
                              </div>
                            </div>
                            <div className="text-right">
                              <p
                                className={`text-sm font-bold ${getRiskColor(
                                  conn.risk_score
                                )}`}
                              >
                                Risk: {conn.risk_score.toFixed(0)}
                              </p>
                              <p className="text-xs text-text-muted">
                                {conn.tx_count} txs • {conn.total_value_eth.toFixed(2)}{" "}
                                ETH
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>

                  {/* Incoming Transfers Tab */}
                  <TabsContent value="incoming" className="mt-4">
                    <h3 className="text-lg font-semibold text-text-primary mb-4 flex items-center gap-2">
                      <TrendingDown className="h-5 w-5 text-text-muted" />
                      Wallets That Sent To This Account
                      <Badge variant="secondary">{incomingConnections.length} sources</Badge>
                    </h3>

                    {connectionsLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Radar className="h-6 w-6  text-text-muted" />
                      </div>
                    ) : incomingConnections.length === 0 ? (
                      <p className="text-center py-8 text-text-muted">
                        No incoming transfers found
                      </p>
                    ) : (
                      <>
                        {/* Summary Bar Chart */}
                        <div className="mb-4 p-4 rounded-none border border-border-weak bg-bg-elevated">
                          <p className="text-sm text-text-muted mb-3">Incoming ETH by Source</p>
                          <div className="space-y-2">
                            {incomingConnections.slice(0, 5).map((conn, idx) => {
                              const maxEth = Math.max(...incomingConnections.map(c => c.total_value_eth));
                              const widthPercent = maxEth > 0 ? (conn.total_value_eth / maxEth) * 100 : 0;
                              return (
                                <div key={idx} className="flex items-center gap-2">
                                  <span className="text-xs font-mono text-text-muted w-24 truncate">
                                    {formatAddress(conn.address)}
                                  </span>
                                  <div className="flex-1 h-4 bg-bg-elevated rounded overflow-hidden">
                                    <div
                                      className="h-full bg-bg-elevated/25 rounded"
                                      style={{ width: `${widthPercent}%` }}
                                    />
                                  </div>
                                  <span className="text-xs text-text-muted font-bold w-20 text-right">
                                    {conn.total_value_eth.toFixed(4)} ETH
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Incoming List */}
                        <div className="space-y-3 max-h-[300px] overflow-y-auto">
                          {incomingConnections.map((conn, idx) => (
                            <div
                              key={idx}
                              className={`flex items-center justify-between p-3 rounded-none border ${conn.risk_score >= 70
                                ? "border-border-weak "
                                : "border-border-weak "
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <div className="p-2 rounded-none bg-bg-elevated">
                                  <ArrowDownLeft className="h-4 w-4 text-text-muted" />
                                </div>
                                <div>
                                  <p className="font-mono text-sm text-text-primary">
                                    {formatAddress(conn.address)}
                                  </p>
                                  <p className="text-xs text-text-muted">
                                    {conn.label || conn.entity_type}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-bold text-text-muted">
                                  +{conn.total_value_eth.toFixed(4)} ETH
                                </p>
                                <p className="text-xs text-text-muted">
                                  {conn.tx_count} transactions
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </TabsContent>

                  {/* Transaction History Tab */}
                  <TabsContent value="history" className="mt-4">
                    <h3 className="text-lg font-semibold text-text-primary mb-4 flex items-center gap-2">
                      <History className="h-5 w-5 text-text-muted" />
                      Transaction History
                      <Badge variant="secondary">{transactions?.length ?? 0} transactions</Badge>
                    </h3>

                    {txLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Radar className="h-6 w-6  text-text-muted" />
                      </div>
                    ) : !transactions || transactions.length === 0 ? (
                      <p className="text-center py-8 text-text-muted">
                        No transactions found
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[400px] overflow-y-auto">
                        {transactions.map((tx, idx) => (
                          <div
                            key={tx.tx_hash || idx}
                            className={`flex items-center justify-between p-3 rounded-none border ${tx.is_flagged
                              ? "border-border-weak "
                              : "border-border-weak bg-bg-elevated"
                              }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`p-2 rounded-none ${tx.direction === "sent"
                                  ? "bg-bg-elevated"
                                  : "bg-bg-elevated"
                                  }`}
                              >
                                {tx.direction === "sent" ? (
                                  <ArrowUpRight className="h-4 w-4 text-text-muted" />
                                ) : (
                                  <ArrowDownLeft className="h-4 w-4 text-text-muted" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <p className="font-mono text-sm text-text-primary">
                                    {tx.direction === "sent" ? "To: " : "From: "}
                                    {formatAddress(tx.counterparty)}
                                  </p>
                                  {tx.counterparty_risk >= 70 && (
                                    <Badge variant="destructive" className="text-xs">
                                      High Risk
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-text-muted">
                                  {tx.timestamp ? formatDate(tx.timestamp) : "Unknown date"}
                                  {tx.is_flagged && (
                                    <span className="text-text-muted ml-2">
                                      ⚠ {tx.flag_reason}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p
                                className={`text-sm font-bold ${tx.direction === "sent"
                                  ? "text-text-muted"
                                  : "text-text-muted"
                                  }`}
                              >
                                {tx.direction === "sent" ? "-" : "+"}
                                {tx.value_eth.toFixed(4)} ETH
                              </p>
                              <p className="text-xs font-mono text-text-muted truncate max-w-[100px]">
                                {tx.tx_hash ? `${tx.tx_hash.slice(0, 10)}...` : ""}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}


