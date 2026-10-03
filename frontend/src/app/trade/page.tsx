"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Account,
  DemoTransferResult,
  WalletTransaction,
  fetchAccounts,
  fetchWalletTransactionHistory,
  sendTransfer,
} from "@/lib/api";
import {
  BrutalistPanel,
  StatusBadge,
  RiskDial,
  MetricCard,
} from "@/components/ui/brutalist-components";
import { formatAddress, getRiskLevel, cn } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";

// Receiver risk >= 80 blocks the transfer server-side (see BE /send policy).

function AccountAvatar({ address, label }: { address: string; label: string | null }) {
  const short = address.slice(2, 6);
  return (
    <span className="inline-flex h-7 w-7 items-center justify-center border-2 border-border-weak bg-bg-elevated font-mono text-xs text-text-primary">
      {short}
    </span>
  );
}

export default function TradingConsole() {
  const { notify } = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromAddr, setFromAddr] = useState<string>("");
  const [toAddr, setToAddr] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DemoTransferResult | null>(null);
  const [history, setHistory] = useState<WalletTransaction[]>([]);

  const loadAccounts = useCallback(async () => {
    setAccounts(await fetchAccounts(20));
    if (!fromAddr) return;
  }, [fromAddr]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await loadAccounts();
      setLoading(false);
    })();
  }, [loadAccounts]);

  const fromAccount = useMemo(
    () => accounts.find((a) => a.address === fromAddr),
    [accounts, fromAddr],
  );
  const toAccount = useMemo(
    () => accounts.find((a) => a.address === toAddr),
    [accounts, toAddr],
  );
  const balance = fromAccount?.balance_eth ?? 0;

  const handleTransfer = async () => {
    if (!fromAddr || !toAddr || !amount) {
      notify?.("Chọn tài khoản nguồn, đích và nhập số tiền", "warning");
      return;
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      notify?.("Số tiền không hợp lệ", "warning");
      return;
    }
    setSubmitting(true);
    setResult(null);
    try {
      const res = await sendTransfer(fromAddr, toAddr, amt);
      setResult(res);
      // Re-fetch fresh balances after the real transfer lands in the ledger.
      await loadAccounts();
      await refreshHistory();
      if (res.allowed) {
        notify?.(
          `Chuyển ${amt} ETH • rủi ro ${res.risk_score} (${res.risk_level})`,
          "success",
        );
      } else {
        notify?.(`Bị chặn: ${res.message}`, "error");
      }
    } catch (e: any) {
      setResult({
        status: "blocked",
        risk_score: 100,
        risk_level: "CRITICAL",
        allowed: false,
        message: e?.message || "Transfer failed",
        sender_balance_eth: balance,
        receiver_risk_score: 100,
        receiver_risk_level: "CRITICAL",
      });
      notify?.(e?.message || "Transfer failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const refreshHistory = useCallback(async () => {
    if (!fromAddr) return;
    try {
      setHistory(await fetchWalletTransactionHistory(fromAddr, 20));
    } catch {
      setHistory([]);
    }
  }, [fromAddr]);

  return (
    <div className="space-y-6 font-mono">
      {/* Header */}
      <BrutalistPanel
        label="[ TRADING CONSOLE // ETHEREUM L1 SIMULATED ]"
        className="border-4 border-border-strong bg-bg-panel p-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-tighter text-text-primary">
              TRADING
            </h1>
            <p className="text-xs text-text-muted">
              20 tài khoản seed. Mỗi chuyển nhận diện AI (flow BE thật, không on-chain).
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={loadAccounts}
            disabled={loading}
            className="border-border-weak text-text-secondary hover:border-accent-green hover:text-accent-green"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span className="ml-1">SYNC</span>
          </Button>
        </div>
      </BrutalistPanel>

      {/* Balance + risk quick strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard label="SỐ DƯ (ETH)" value={balance.toFixed(4)} unit="ETH" size="md" />
        <MetricCard
          label="RỦI RO"
          value={fromAccount ? fromAccount.risk_score.toFixed(0) : "--"}
          unit="%"
          risk={fromAccount && fromAccount.risk_score >= 80 ? "high" : fromAccount && fromAccount.risk_score >= 40 ? "medium" : "low"}
          size="md"
        />
        <MetricCard
          label="GD (TỔNG)"
          value={String(fromAccount?.total_transactions ?? 0)}
          size="md"
        />
        <MetricCard
          label="TRẠNG THÁI"
          value={fromAccount?.account_status ?? "--"}
          size="md"
          risk={(fromAccount?.account_status === "suspended" ||
            fromAccount?.account_status === "frozen") ? "critical" : "low"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Account roster - 20 accounts */}
        <BrutalistPanel label="[ TÀI KHOẢN // 20 ]" className="p-3">
          <p className="mb-2 text-[0.65rem] uppercase tracking-wider text-text-muted">
            Chọn tài khoản nguồn
          </p>
          {loading ? (
            <div className="py-8 text-center text-text-secondary">
              <RefreshCw className="mx-auto h-5 w-5 animate-spin" />
              <p>Đang tải 20 tài khoản...</p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-2">
              {accounts.map((a) => (
                <button
                  key={a.address}
                  onClick={() => {
                    setFromAddr(a.address);
                    setToAddr("");
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2 border-2 text-left transition-all",
                    "border-border-weak bg-bg-elevated text-text-primary",
                    fromAddr === a.address
                      ? "border-accent-red bg-bg-primary/60"
                      : "hover:border-accent-green hover:bg-bg-elevated",
                  )}
                >
                  <AccountAvatar address={a.address} label={a.label} />
                  <div className="flex-1 truncate">
                    <span className="block text-xs">{formatAddress(a.address)}</span>
                    <span className="block text-[0.6rem] text-text-muted">
                      {a.label || a.entity_type}
                    </span>
                  </div>
                  <span className="block text-xs font-black text-accent-green">
                    {a.balance_eth.toFixed(2)} ETH
                  </span>
                </button>
              ))}
            </div>
          )}
        </BrutalistPanel>

        {/* Transfer form */}
        <BrutalistPanel label="[ CHUYỂN TOKEN // REAL FLOW ]" className="p-3">
          <p className="mb-3 text-[0.65rem] uppercase tracking-wider text-text-muted">
            Giao dịch thực (FE → BE /send)
          </p>
          <div className="grid gap-3 text-xs">
            <div>
              <label className="block text-[0.6rem] uppercase tracking-wider text-text-muted">
                TỪ
              </label>
              <select
                value={fromAddr}
                onChange={(e) => {
                  setFromAddr(e.target.value);
                  setResult(null);
                }}
                className="mt-1 w-full border-2 border-border-weak bg-bg-elevated px-2 py-2 font-mono text-text-primary focus:outline-none focus:border-accent-green"
                disabled={accounts.length === 0}
              >
                <option value="" disabled>
                  -- chọn tài khoản nguồn --
                </option>
                {accounts.map((a) => (
                  <option key={a.address} value={a.address}>
                    {formatAddress(a.address)} — {a.balance_eth.toFixed(2)} ETH
                  </option>
                ))}
              </select>
              {fromAccount && (
                <span className="mt-1 block text-[0.6rem] text-text-secondary">
                  số dư khả dụng: {balance.toFixed(4)} ETH
                </span>
              )}
            </div>

            <div>
              <label className="block text-[0.6rem] uppercase tracking-wider text-text-muted">
                ĐẾN
              </label>
              <select
                value={toAddr}
                onChange={(e) => setToAddr(e.target.value)}
                className="mt-1 w-full border-2 border-border-weak bg-bg-elevated px-2 py-2 font-mono text-text-primary focus:outline-none focus:border-accent-green"
                disabled={accounts.length === 0 || !fromAddr}
              >
                <option value="" disabled>
                  -- chọn tài khoản đích --
                </option>
                {accounts.filter((a) => a.address !== fromAddr).map((a) => (
                  <option key={a.address} value={a.address}>
                    {formatAddress(a.address)} — {a.entity_type}
                  </option>
                ))}
              </select>
              {toAccount && (
                <span className="mt-1 block text-[0.6rem] text-text-secondary">
                  rủi ro đích: {toAccount.risk_score.toFixed(0)}% ·{" "}
                  <StatusBadge level={getRiskLevel(toAccount.risk_score) as any}>
                    {getRiskLevel(toAccount.risk_score)}
                  </StatusBadge>
                </span>
              )}
            </div>

            <div>
              <label className="block text-[0.6rem] uppercase tracking-wider text-text-muted">
                SỐ TIỀN (ETH)
              </label>
              <Input
                type="number"
                min="0"
                step="0.001"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 border-2 border-border-weak bg-bg-elevated font-mono text-text-primary placeholder:text-text-muted focus:border-accent-green"
                disabled={!fromAddr || !toAddr || !balance}
              />
              <span className="mt-1 block text-[0.6rem] text-text-muted">
                {balance > 0
                  ? `tối đa: ${balance.toFixed(4)} ETH`
                  : "số dư = 0 — nạp seed trước"}
              </span>
            </div>

            <div className="pt-1">
              <Button
                variant="default"
                disabled={!fromAddr || !toAddr || !amount || submitting || balance <= 0}
                onClick={handleTransfer}
                className={cn(
                  "w-full border-2 font-black uppercase tracking-wider",
                  "border-accent-green bg-accent-green text-bg-primary",
                  "hover:border-accent-red hover:bg-transparent hover:text-accent-green",
                  "disabled:opacity-40",
                )}
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span className="ml-2">
                  {submitting ? "ĐANG GỬI..." : "THỰC THI CHUYỂN"}
                </span>
              </Button>
            </div>
          </div>
        </BrutalistPanel>
      </div>

      {/* Result modal (inline brutalist panel) */}
      {result && (
        <BrutalistPanel
          label="[ KẾT QUẢ // AI RISK DETECTION ]"
          className={cn(
            "border-2",
            result.allowed
              ? "border-accent-green"
              : "border-accent-red animate-pulse",
          )}
        >
          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 items-start">
            <div className="flex flex-col items-center gap-2">
              <RiskDial score={result.risk_score} label={result.risk_level} />
              {result.allowed ? (
                <Badge className="border-accent-green/20 bg-accent-green/10 text-accent-green">
                  CHẤP NHẬN
                </Badge>
              ) : (
                <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">
                  BỊ CHẶN
                </Badge>
              )}
            </div>
            <div className="space-y-2">
              <p className="text-sm text-text-secondary">{result.message}</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <MetricCard label="TX HASH" value={result.tx_hash?.slice(0, 12) ?? "--"} size="sm" />
                <MetricCard label="RỦI RO ĐÍCH" value={`${result.risk_score} %`} size="sm" />
                <MetricCard label="CẤP ĐỘ" value={result.risk_level} size="sm" />
                <MetricCard label="SỐ DƯ MỚI" value={`${result.sender_balance_eth.toFixed(4)} ETH`} size="sm" />
              </div>
              {result.risk_categories && Object.keys(result.risk_categories).length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {Object.entries(result.risk_categories).map(([k, v]) => (
                    <span
                      key={k}
                      className="inline-block border border-border-weak px-2 py-0.5 text-[0.6rem] font-black"
                    >
                      {k}: {Math.round(Number(v))}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </BrutalistPanel>
      )}

      {/* Transfer history (real BE ledger) */}
      {fromAddr && (
        <BrutalistPanel label="[ LỊCH SỬ GIAO DỊCH // LIVE LEDGER ]" className="p-3">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[0.65rem] uppercase tracking-wider text-text-muted">
              {fromAddr ? formatAddress(fromAddr) : "--"} · giao dịch gần nhất
            </p>
            <Button variant="ghost" size="sm" onClick={refreshHistory}>
              <RefreshCw className="h-3 w-3" />
            </Button>
          </div>
          {history.length === 0 ? (
            <p className="py-6 text-center text-text-muted">Chưa có giao dịch</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full">
                <thead>
                  <tr>
                    <th className="text-left">THỜI GIAN</th>
                    <th className="text-left">HƯỚNG</th>
                    <th className="text-left">ĐỐI TẠNG</th>
                    <th className="text-right">SỐ TIỀN (ETH)</th>
                    <th className="text-left">TRẠNG THÁI</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((tx) => (
                    <tr key={tx.tx_hash} className="border-b border-border-weak">
                      <td className="text-xs text-text-secondary">
                        {tx.timestamp ? new Date(tx.timestamp).toLocaleTimeString() : "--"}
                      </td>
                      <td>
                        <Badge
                          className={cn(
                            "border-0 text-[0.6rem] font-black",
                            tx.direction === "sent"
                              ? "bg-accent-red/10 text-accent-red"
                              : "bg-accent-green/10 text-accent-green",
                          )}
                        >
                          {tx.direction === "sent" ? "GỬI" : "NHẬN"}
                        </Badge>
                      </td>
                      <td className="font-mono text-xs">
                        {formatAddress(tx.counterparty)}
                        {tx.flag_reason && (
                          <span className="ml-1 text-accent-red">[{tx.flag_reason}]</span>
                        )}
                      </td>
                      <td className="text-right font-mono">{tx.value_eth.toFixed(4)}</td>
                      <td>
                        {tx.is_flagged ? (
                          <StatusBadge level="HIGH">FLAGGED</StatusBadge>
                        ) : (
                          <span className="text-xs text-text-muted">OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </BrutalistPanel>
      )}
    </div>
  );
}
