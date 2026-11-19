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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  fetchUserHistory,
  fetchWalletBalance,
  type UserHistory,
  type UserTransaction,
} from "@/lib/api";
import { DEMO_WALLET_ADDRESS, demoUser } from "@/lib/demo";
import { formatAddress, formatDate } from "@/lib/utils";
import Link from "next/link";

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
    {
      label: "Tổng Giao Dịch",
      value: summary?.total_transactions ?? 0,
      icon: Activity,
      color: "text-dim",
      bg: "bg-elev",
    },
    {
      label: "Bị Chặn",
      value: summary?.total_blocked ?? 0,
      icon: Ban,
      color: "text-hazard",
      bg: "bg-hazard/10",
    },
    {
      label: "Cảnh Báo",
      value: summary?.total_warnings ?? 0,
      icon: AlertTriangle,
      color: "text-dim",
      bg: "bg-elev",
    },
    {
      label: "Số Cảnh Báo",
      value: summary?.warning_count ?? 0,
      icon: AlertTriangle,
      color: "text-hazard",
      bg: "bg-hazard/10",
    },
  ];

  const blockedTransfers = history?.blocked_transfers || [];
  const successfulTxs = history?.successful_transactions || [];

  return (
    <div className="space-y-6">
      {}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-phosphor">
            Xin chào, {user?.username || "User"}
          </h1>
          <p className="text-ghost mt-1">
            Lịch sử giao dịch và cảnh báo cá nhân
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-none bg-elev border border-hazard-hair/15">
            <Shield className="h-5 w-5 text-dim" />
          </div>
        </div>
      </div>

      {}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat, i) => (
          <Card key={i} className="bg-panel border-hair hover:border-hair transition-all">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-ghost">{stat.label}</p>
                  <p className="text-2xl font-bold text-phosphor mt-1">
                    {historyLoading ? (
                      <span className="inline-block w-16 h-7 bg-elev rounded-none animate-pulse" />
                    ) : (
                      stat.value
                    )}
                  </p>
                </div>
                <div className={`p-3 rounded-none ${stat.bg}`}>
                  <stat.icon className={`h-5 w-5 ${stat.color}`} />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {}
      {walletAddress && (
        <Card className="bg-panel border-hair">
          <CardHeader>
            <CardTitle className="text-phosphor flex items-center gap-2">
              <Wallet className="h-5 w-5 text-dim" />
              Số Dư Ví
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-3xl font-bold text-phosphor">
                  {balanceLoading ? (
                    <span className="inline-block w-32 h-9 bg-elev rounded-none animate-pulse" />
                  ) : (
                    `${balance?.balance_eth?.toFixed(4) || "0.0000"} ETH`
                  )}
                </p>
                <p className="text-sm text-phosphor mt-1 font-mono">{formatAddress(walletAddress)}</p>
              </div>
              <Link href="/user/wallet">
                <div className="p-4 rounded-none bg-elev border border-hazard-hair/15 hover:bg-elev/15 transition-colors cursor-pointer">
                  <Activity className="h-6 w-6 text-dim" />
                </div>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Ban className="h-5 w-5 text-hazard" />
            Giao Dịch Bị Chặn
          </CardTitle>
        </CardHeader>
        <CardContent>
          {historyLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-elev rounded-none animate-pulse" />
              ))}
            </div>
          ) : blockedTransfers.length === 0 ? (
            <div className="text-center py-8 text-phosphor">
              <CheckCircle2 className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>Không có giao dịch bị chặn</p>
            </div>
          ) : (
            <div className="space-y-2">
              {blockedTransfers.slice(0, 5).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center gap-4 p-3 rounded-none bg-elev border border-hair"
                >
                  <div className="p-2 rounded-none bg-hazard/10">
                    <Ban className="h-4 w-4 text-hazard" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-phosphor truncate">Chặn chuyển tới {formatAddress(tx.receiver_address)}</p>
                    <p className="text-xs text-phosphor">
                      {formatAddress(tx.sender_address)} • {tx.risk_score.toFixed(1)}%
                    </p>
                  </div>
                  <span className="text-xs font-bold px-2 py-1 rounded-none bg-hazard/15 text-hazard">
                    {(tx.amount_eth ?? 0).toFixed(4)} ETH
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {}
      {history?.warnings && history.warnings.length > 0 && (
        <Card className="bg-panel border-hair">
          <CardHeader>
            <CardTitle className="text-phosphor flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-dim" />
              Cảnh Báo Của Bạn
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {history.warnings.slice(0, 5).map((w) => (
                <div
                  key={w.id}
                  className="flex items-center gap-4 p-3 rounded-none bg-elev border border-hair"
                >
                  <div className="p-2 rounded-none bg-elev">
                    <AlertTriangle className="h-4 w-4 text-dim" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-phosphor truncate">{w.warning_type}</p>
                    <p className="text-xs text-phosphor">
                      Đối tượng: {formatAddress(w.target_address)}
                    </p>
                  </div>
                  <span className="text-xs font-bold px-2 py-1 rounded-none bg-hazard-glass/15 text-dim">
                    {w.risk_score.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Activity className="h-5 w-5 text-dim" />
            Giao Dịch Gần Đây
          </CardTitle>
        </CardHeader>
        <CardContent>
          {historyLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-elev rounded-none animate-pulse" />
              ))}
            </div>
          ) : successfulTxs.length === 0 ? (
            <div className="text-center py-8 text-phosphor">
              <CheckCircle2 className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>Chưa có giao dịch nào</p>
            </div>
          ) : (
            <div className="space-y-2">
              {successfulTxs.slice(0, 5).map((tx) => (
                <div
                  key={tx.tx_hash}
                  className="flex items-center gap-4 p-3 rounded-none bg-elev border border-hair hover:border-hair transition-colors"
                >
                  <div className="flex items-center gap-3">
                    {tx.from_address === walletAddress ? (
                      <ArrowUpRight className="text-hazard h-5 w-5" />
                    ) : (
                      <ArrowDownLeft className="text-dim h-5 w-5" />
                    )}
                    <div>
                      <p className="text-xs font-mono text-dim">
                        {tx.from_address === walletAddress ? "Đến" : "Từ"}: {formatAddress(tx.from_address === walletAddress ? tx.to_address : tx.from_address)}
                      </p>
                      <p className="text-[10px] text-phosphor">{formatDate(tx.timestamp || new Date().toISOString())}</p>
                    </div>
                  </div>
                  <span className={`font-bold ${tx.from_address === walletAddress ? "text-hazard" : "text-dim"}`}>
                    {tx.from_address === walletAddress ? "-" : "+"}{(tx.value_eth ?? 0).toFixed(4)} ETH
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}