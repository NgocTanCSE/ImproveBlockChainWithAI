"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Wallet,
  Send,
  ArrowUpRight,
  ArrowDownLeft,
  Copy,
  RefreshCw,
  Clock,
  Shield,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  fetchWalletBalance,
  fetchWalletStats,
  fetchWalletTransactionHistory,
  type WalletBalance,
  type WalletStats,
  type WalletTransaction,
} from "@/lib/api";
import { DEMO_WALLET_ADDRESS } from "@/lib/demo";
import { formatAddress, formatEthValue, formatDate } from "@/lib/utils";
import Link from "next/link";

export default function UserWallet() {
  const walletAddress = DEMO_WALLET_ADDRESS;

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

  const copyAddress = () => {
    navigator.clipboard.writeText(walletAddress);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-phosphor">Ví Của Tôi</h1>
          <p className="text-ghost mt-1">Quản lý ví và xem số dư</p>
        </div>
        <Link href="/user/exchange">
          <Button className="bg-hazard-glass hover:bg-elev text-phosphor">
            <Send className="h-4 w-4 mr-2" />
            Chuyển Tiền
          </Button>
        </Link>
      </div>

      {}
      <Card className="bg-panel border-hair">
        <CardContent className="p-6">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-none bg-elev  ">
              <Wallet className="h-8 w-8 text-phosphor" />
            </div>
            <div className="flex-1">
              <p className="text-sm text-ghost">Địa Chỉ Ví</p>
              <div className="flex items-center gap-2 mt-1">
                <p className="text-lg font-mono text-phosphor">{formatAddress(walletAddress)}</p>
                <button onClick={copyAddress} className="text-phosphor hover:text-dim transition-colors">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="bg-panel border-hair">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-ghost">Số Dư Hiện Tại</p>
              <RefreshCw className="h-4 w-4 text-phosphor" />
            </div>
            <p className="text-4xl font-bold text-phosphor">
              {balanceLoading ? (
                <span className="inline-block w-40 h-10 bg-elev rounded-none animate-pulse" />
              ) : (
                `${balance?.balance_eth?.toFixed(4) || "0.0000"}`
              )}
            </p>
            <p className="text-sm text-phosphor mt-1">ETH</p>
          </CardContent>
        </Card>

        <Card className="bg-panel border-hair">
          <CardContent className="p-6">
            <p className="text-sm text-ghost mb-4">Thống Kê Giao Dịch</p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-phosphor">Đã Gửi</p>
                <p className="text-lg font-bold text-phosphor">
                  {statsLoading ? (
                    <span className="inline-block w-12 h-5 bg-elev rounded-none animate-pulse" />
                  ) : (
                    `${walletStats?.eth_sent?.toFixed(2) || "0"} ETH`
                  )}
                </p>
                <p className="text-[10px] text-ghost">{walletStats?.sent_count || 0} giao dịch</p>
              </div>
              <div>
                <p className="text-xs text-phosphor">Đã Nhận</p>
                <p className="text-lg font-bold text-dim">
                  {statsLoading ? (
                    <span className="inline-block w-12 h-5 bg-elev rounded-none animate-pulse" />
                  ) : (
                    `${walletStats?.eth_received?.toFixed(2) || "0"} ETH`
                  )}
                </p>
                <p className="text-[10px] text-ghost">{walletStats?.received_count || 0} giao dịch</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {}
      <Card className="bg-panel border-hair">
        <CardContent className="p-6">
          <div className="flex items-center gap-4">
            <div
              className={`p-3 rounded-none ${
                (balance?.risk_score || 0) > 50
                  ? "bg-hazard/10"
                  : "bg-elev"
              }`}
            >
              {(balance?.risk_score || 0) > 50 ? (
                <AlertTriangle className="h-6 w-6 text-hazard" />
              ) : (
                <Shield className="h-6 w-6 text-dim" />
              )}
            </div>
            <div>
              <p className="text-sm text-ghost">Đánh Giá Rủi Ro</p>
              <p className="text-xl font-bold text-phosphor">
                {balance?.risk_score || 0}%
                <span
                  className={`text-sm font-normal ml-2 ${
                    (balance?.risk_score || 0) > 50
                      ? "text-hazard"
                      : "text-dim"
                  }`}
                >
                  {(balance?.risk_score || 0) > 80
                    ? "CAO"
                    : (balance?.risk_score || 0) > 50
                    ? "TRUNG BÌNH"
                    : "THẤP"}
                </span>
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Clock className="h-5 w-5 text-ghost" />
            Giao Dịch Gần Đây
          </CardTitle>
        </CardHeader>
        <CardContent>
          {txLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 bg-elev rounded-none animate-pulse" />
              ))}
            </div>
          ) : !transactions || transactions.length === 0 ? (
            <div className="text-center py-8 text-phosphor">
              <Clock className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Chưa có giao dịch nào</p>
            </div>
          ) : (
            <div className="space-y-2">
              {transactions.map((tx) => (
                <div
                  key={tx.tx_hash}
                  className="flex items-center gap-3 p-3 rounded-none hover:bg-elev transition-colors"
                >
                  {tx.direction === "sent" ? (
                    <ArrowUpRight className="h-4 w-4 text-phosphor" />
                  ) : (
                    <ArrowDownLeft className="h-4 w-4 text-dim" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-mono text-dim truncate">
                      {formatAddress(tx.counterparty)}
                    </p>
                    <p className="text-[10px] text-ghost">{formatDate(tx.timestamp || new Date().toISOString())}</p>
                  </div>
                  <span
                    className={`text-sm font-bold ${
                      tx.direction === "sent"
                        ? "text-dim"
                        : "text-dim"
                    }`}
                  >
                    {tx.direction === "sent"
                      ? "-"
                      : "+"}{formatEthValue(tx.value_eth || 0)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <Link href="/user/transactions">
            <Button variant="ghost" className="w-full mt-4 text-ghost hover:text-phosphor">
              Xem tất cả →
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}