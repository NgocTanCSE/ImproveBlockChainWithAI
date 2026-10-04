"use client";

import { useState, useEffect, useCallback } from "react";
import {
  TestTube,
  Users,
  Shield,
  RefreshCw,
  Play,
  Pause,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Zap,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { fetchAccounts, fetchTestUsers, fetchWalletBalance, fetchWalletStats, sendTransfer, type Account, type DemoTransferResult, type WalletBalance, type WalletStats, type TestUser } from "@/lib/api";
import { formatAddress } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";

interface TestLog {
  id: string;
  timestamp: Date;
  userId: string;
  action: string;
  type: "success" | "warning" | "error" | "info";
}

export default function TestEnvironment() {
  const { user } = useAuth();
  const [selectedUser, setSelectedUser] = useState<TestUser | null>(null);
  const [isAutoRunning, setIsAutoRunning] = useState(false);
  const [logs, setLogs] = useState<TestLog[]>([]);
  const [stats, setStats] = useState({
    totalActions: 0,
    blockedActions: 0,
    warnings: 0,
  });

  // Seed accounts (20 wallets w/ balances + risk scores) — senders/recipients for real transfers.
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [lastTransfer, setLastTransfer] = useState<DemoTransferResult | null>(null);

  const { data: testUsers = [], isLoading: usersLoading } = useQuery<TestUser[]>({
    queryKey: ["testUsers"],
    queryFn: () => fetchTestUsers(),
  });

  const { data: selectedUserBalance } = useQuery<WalletBalance>({
    queryKey: ["walletBalance", selectedUser?.wallet_address],
    queryFn: () => fetchWalletBalance(selectedUser!.wallet_address),
    enabled: !!selectedUser?.wallet_address,
  });

  const { data: selectedUserStats } = useQuery<WalletStats>({
    queryKey: ["walletStats", selectedUser?.wallet_address],
    queryFn: () => fetchWalletStats(selectedUser!.wallet_address!),
    enabled: !!selectedUser?.wallet_address,
  });

  const addLog = useCallback((action: string, type: TestLog["type"], userId: string) => {
    const newLog: TestLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date(),
      userId,
      action,
      type,
    };
    setLogs((prev) => [newLog, ...prev].slice(0, 50));
    setStats((prev) => ({
      ...prev,
      totalActions: prev.totalActions + 1,
      blockedActions: prev.blockedActions + (type === "error" ? 1 : 0),
      warnings: prev.warnings + (type === "warning" ? 1 : 0),
    }));
  }, []);

  const simulateAction = useCallback(
    (testUser: TestUser) => {
      const actions = [
        {
          action: `Gửi ${(Math.random() * 10).toFixed(2)} ETH`,
          type: testUser.riskLevel === "high" ? ("error" as const) : ("success" as const),
        },
        {
          action: "Kiểm tra số dư ví",
          type: "info" as const,
        },
        {
          action: "Xem lịch sử giao dịch",
          type: "info" as const,
        },
        {
          action: `Phân tích rủi ro địa chỉ mới`,
          type: testUser.riskLevel === "medium" ? ("warning" as const) : ("info" as const),
        },
        {
          action: "Nhận cảnh báo bảo mật",
          type: testUser.status === "blocked" ? ("error" as const) : ("warning" as const),
        },
      ];

      const randomAction = actions[Math.floor(Math.random() * actions.length)];
      addLog(`${testUser.username}: ${randomAction.action}`, randomAction.type, testUser.id);
    },
    [addLog]
  );

  useEffect(() => {
    if (!isAutoRunning || !selectedUser) return;

    const interval = setInterval(() => {
      simulateAction(selectedUser);
    }, 2000);

    return () => clearInterval(interval);
  }, [isAutoRunning, selectedUser, simulateAction]);

  // Load seed accounts so the demo user can perform a REAL transfer via POST /send.
  useEffect(() => {
    setAccountsLoading(true);
    fetchAccounts(20)
      .then((accs) => setAccounts(accs || []))
      .catch(() => setAccounts([]))
      .finally(() => setAccountsLoading(false));
  }, []);

  // Pick a flagged wallet (risk_score >= 70) as transfer destination; fallback random.
  const pickFlaggedRecipient = (): Account | null => {
    if (accounts.length === 0) return null;
    const flagged = accounts.filter((a) => a.risk_score >= 70);
    if (flagged.length > 0) {
      return flagged[Math.floor(Math.random() * flagged.length)];
    }
    return accounts[Math.floor(Math.random() * accounts.length)];
  };

  // Real transfer -> hits BE /send (persist + AI risk detection + DB ledger).
  const performTransfer = async () => {
    if (!selectedUser) return;
    const recipient = pickFlaggedRecipient();
    if (!recipient) {
      setTransferError("Chưa có ví nhận phẩm để chuyển.");
      return;
    }
    const amount = parseFloat(((Math.random() * 5) + 0.1).toFixed(2));
    setTransferLoading(true);
    setTransferError(null);
    try {
      const result = await sendTransfer(
        selectedUser.wallet_address,
        recipient.address,
        amount,
      );
      setLastTransfer(result);
      addLog(
        `${selectedUser.username}: Gửi ${amount} ETH tới ${formatAddress(recipient.address)} | ${result.risk_level} (${result.risk_score})`,
        result.allowed ? "success" : "error",
        selectedUser.id,
      );
    } catch (err: unknown) {
      setTransferError(err instanceof Error ? err.message : "Gửi thất bại");
      addLog(
        `${selectedUser.username}: Gửi thất bại tới ${formatAddress(recipient.address)}`,
        "error",
        selectedUser.id,
      );
    } finally {
      setTransferLoading(false);
    }
  };

  const switchToUser = async (testUser: TestUser) => {
    setSelectedUser(testUser);
    addLog(`Chuyển sang user: ${testUser.username}`, "info", testUser.id);
  };

  const getRiskColor = (level: string) => {
    switch (level) {
      case "high":
        return "bg-accent-red/15 text-accent-red border-border-weak";
      case "medium":
        return "bg-accent-red/15 text-text-secondary border-border-weak";
      default:
        return "bg-accent-green/15 text-text-secondary border-border-weak";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "blocked":
        return "bg-accent-red/15 text-accent-red";
      case "active":
        return "bg-accent-green/15 text-text-secondary";
      default:
        return "bg-bg-elevated text-text-muted";
    }
  };

  const getCurrentUserLastAction = () => {
    if (!selectedUser) return "";
    if (selectedUserBalance) {
      return `Số dư: ${selectedUserBalance.balance_eth?.toFixed(4) || "0"} ETH`;
    }
    return selectedUser.lastAction;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary flex items-center gap-3">
            <TestTube className="h-6 w-6 text-text-secondary" />
            Test Environment
          </h1>
          <p className="text-text-muted mt-1">
            Môi trường thử nghiệm với nhiều user khác nhau
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={isAutoRunning ? "destructive" : "default"}
            onClick={() => setIsAutoRunning(!isAutoRunning)}
            disabled={!selectedUser}
            className={isAutoRunning ? "bg-accent-red hover:bg-bg-elevated" : "bg-accent-green hover:bg-bg-elevated text-text-primary"}
          >
            {isAutoRunning ? (
              <>
                <Pause className="h-4 w-4 mr-2" />
                Dừng
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-2" />
                Tự Động
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Tổng Hành Động", value: stats.totalActions, icon: Zap, color: "text-text-secondary" },
          { label: "Bị Chặn", value: stats.blockedActions, icon: AlertTriangle, color: "text-accent-red" },
          { label: "Cảnh Báo", value: stats.warnings, icon: Shield, color: "text-text-secondary" },
        ].map((stat, i) => (
          <Card key={i} className="bg-bg-panel border-border-weak">
            <CardContent className="p-4 flex items-center gap-3">
              <stat.icon className={`h-5 w-5 ${stat.color}`} />
              <div>
                <p className="text-xs text-text-muted">{stat.label}</p>
                <p className="text-xl font-bold text-text-primary">{stat.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* User List */}
        <Card className="bg-bg-panel border-border-weak">
          <CardHeader>
            <CardTitle className="text-text-primary flex items-center gap-2">
              <Users className="h-5 w-5 text-text-secondary" />
              Danh Sách User Thử Nghiệm
            </CardTitle>
            <CardDescription className="text-text-muted">
              Chọn user để mô phỏng hành động
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {usersLoading ? (
              <div className="text-center py-8 text-text-primary">
                <RefreshCw className="h-6 w-6 mx-auto  mb-2" />
                <p>Đang tải danh sách user...</p>
              </div>
            ) : testUsers.length === 0 ? (
              <div className="text-center py-8 text-text-primary">
                <Users className="h-10 w-10 mx-auto mb-3 opacity-50" />
                <p>Chưa có user nào trong hệ thống</p>
              </div>
            ) : (
              testUsers.map((testUser) => (
                <div
                  key={testUser.id}
                  onClick={() => switchToUser(testUser)}
                  className={`flex items-center gap-4 p-4 rounded-none border cursor-pointer transition-all ${
                    selectedUser?.id === testUser.id
                      ? "bg-bg-elevated border-border-weak"
                      : "bg-bg-elevated border-border-weak hover:border-border-weak"
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-none bg-bg-elevated from-slate-700 to-slate-800">
                    <span className="text-lg font-bold text-text-primary">
                      {testUser.username.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-text-primary">{testUser.username}</p>
                      <Badge variant="outline" className={`text-[10px] ${getStatusColor(testUser.status)}`}>
                        {testUser.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-text-primary mt-0.5">{testUser.email}</p>
                    <p className="text-xs text-text-muted mt-0.5">Vai trò: {testUser.role} • Cảnh báo: {testUser.warning_count}</p>
                  </div>
                  <Badge variant="outline" className={`text-[10px] ${getRiskColor(testUser.riskLevel)}`}>
                    Risk: {testUser.riskLevel}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Activity Log */}
        <Card className="bg-bg-panel border-border-weak">
          <CardHeader>
            <CardTitle className="text-text-primary flex items-center gap-2">
              <Clock className="h-5 w-5 text-text-muted" />
              Nhật Ký Hoạt Động
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {logs.length === 0 ? (
                <div className="text-center py-8 text-text-primary">
                  <TestTube className="h-10 w-10 mx-auto mb-3 opacity-50" />
                  <p>Chọn user và bắt đầu mô phỏng</p>
                </div>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start gap-3 p-3 rounded-none bg-bg-elevated border border-border-weak"
                  >
                    <div
                      className={`mt-0.5 p-1 rounded ${
                        log.type === "success"
                          ? "bg-accent-green/15"
                          : log.type === "warning"
                          ? "bg-accent-red/15"
                          : log.type === "error"
                          ? "bg-accent-red/15"
                          : "bg-bg-elevated"
                      }`}
                    >
                      {log.type === "success" ? (
                        <CheckCircle2 className="h-3 w-3 text-text-secondary" />
                      ) : log.type === "warning" ? (
                        <AlertTriangle className="h-3 w-3 text-text-secondary" />
                      ) : log.type === "error" ? (
                        <AlertTriangle className="h-3 w-3 text-accent-red" />
                      ) : (
                        <Zap className="h-3 w-3 text-text-muted" />
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="text-sm text-text-secondary">{log.action}</p>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        {log.timestamp.toLocaleTimeString()}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Quick Actions */}
      {selectedUser && (
        <Card className="bg-bg-panel border-border-weak">
          <CardHeader>
            <CardTitle className="text-text-primary flex items-center gap-2">
              <Zap className="h-5 w-5 text-text-secondary" />
              Hành Động Nhanh - {selectedUser.username}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: "Gửi ETH", type: "success" as const },
                { label: "Kiểm Tra Ví", type: "info" as const },
                { label: "Phân Tích Rủi Ro", type: "warning" as const },
                { label: "Xem Lịch Sử", type: "info" as const },
              ].map((btn, i) => {
                const isTransfer = btn.label === "Gửi ETH";
                return (
                  <Button
                    key={i}
                    variant="outline"
                    disabled={isTransfer && transferLoading}
                    className="border-border-weak text-text-secondary hover:bg-bg-elevated h-12"
                    onClick={() => {
                      if (isTransfer) {
                        performTransfer();
                      } else {
                        addLog(`${selectedUser.username}: ${btn.label}`, btn.type, selectedUser.id);
                      }
                    }}
                  >
                    {isTransfer && transferLoading ? "Đang gửi..." : btn.label}
                  </Button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Transfer result (real POST /send via AI engine) */}
      {selectedUser && transferLoading && (
        <Card className="bg-bg-panel border-border-weak">
          <CardContent className="p-4 flex items-center gap-3">
            <RefreshCw className="h-4 w-4 animate-spin text-text-secondary" />
            <span className="text-text-secondary">Đang gửi qua AI engine...</span>
          </CardContent>
        </Card>
      )}
      {selectedUser && lastTransfer && (
        <Card className="bg-bg-panel border-border-weak">
          <CardHeader>
            <CardTitle className="text-text-primary flex items-center gap-2">
              <Zap className="h-5 w-5 text-text-secondary" />
              Kết quả chuyển tiền
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-text-muted">Trạng thái</span>
              <span className={`font-black ${lastTransfer.allowed ? "text-accent-green" : "text-accent-red"}`}>
                {lastTransfer.allowed ? "Thành công" : "Bị chặn"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Risk score</span>
              <span className="text-text-primary">{lastTransfer.risk_score} | {lastTransfer.risk_level}</span>
            </div>
            {lastTransfer.tx_hash && (
              <div className="flex justify-between">
                <span className="text-text-muted">TX</span>
                <span className="text-text-primary font-mono text-xs">{formatAddress(lastTransfer.tx_hash)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-text-muted">Số dư sau</span>
              <span className="text-text-primary">{lastTransfer.sender_balance_eth} ETH</span>
            </div>
            <p className="text-xs text-text-secondary">{lastTransfer.message}</p>
            {transferError && <p className="text-xs text-accent-red">{transferError}</p>}
          </CardContent>
        </Card>
      )}

      {/* Selected User Wallet Info */}
      {selectedUser && selectedUserBalance && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <Card className="bg-bg-panel border-border-weak">
            <CardContent className="p-4">
              <p className="text-xs text-text-muted">Số Dư</p>
              <p className="text-2xl font-bold text-text-secondary">{selectedUserBalance.balance_eth?.toFixed(4) || "0"} ETH</p>
              <p className="text-[10px] text-text-muted mt-1">Rủi ro: {selectedUserBalance.risk_score}%</p>
            </CardContent>
          </Card>
          {selectedUserStats && (
            <Card className="bg-bg-panel border-border-weak">
              <CardContent className="p-4">
                <p className="text-xs text-text-muted mb-2">Thống Kê Giao Dịch</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-text-primary">Đã Gửi:</span>
                    <span className="text-text-primary ml-1">{selectedUserStats.eth_sent?.toFixed(2)} ETH</span>
                  </div>
                  <div>
                    <span className="text-text-primary">Đã Nhận:</span>
                    <span className="text-text-secondary ml-1">{selectedUserStats.eth_received?.toFixed(2)} ETH</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
