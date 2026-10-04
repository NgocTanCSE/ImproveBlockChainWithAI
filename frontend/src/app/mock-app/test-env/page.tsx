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
import { fetchTestUsers, fetchWalletBalance, fetchWalletStats, type WalletBalance, type WalletStats, type TestUser } from "@/lib/api";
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
                { label: "Gửi ETH", action: `Gửi ${(Math.random() * 5).toFixed(2)} ETH`, type: "success" as const },
                { label: "Kiểm Tra Ví", action: "Kiểm tra số dư ví", type: "info" as const },
                { label: "Phân Tích Rủi Ro", action: "Phân tích rủi ro địa chỉ", type: "warning" as const },
                { label: "Xem Lịch Sử", action: "Xem lịch sử giao dịch", type: "info" as const },
              ].map((btn, i) => (
                <Button
                  key={i}
                  variant="outline"
                  className="border-border-weak text-text-secondary hover:bg-bg-elevated h-12"
                  onClick={() => addLog(`${selectedUser.username}: ${btn.action}`, btn.type, selectedUser.id)}
                >
                  {btn.label}
                </Button>
              ))}
            </div>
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
