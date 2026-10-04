"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import {
  RefreshCw, Send, Clock, Wallet,
} from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip,
} from "recharts";
import {
  Account, DemoTransferResult, WalletTransaction,
  fetchAccounts, fetchWalletTransactionHistory, sendTransfer,
} from "@/lib/api";
import { formatAddress, getRiskLevel, cn } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";

const RISKY = 80;
const RISK_LEVEL_COLOR: Record<string, string> = {
  CRITICAL: "text-[#e61919]",
  HIGH: "text-[#ff8833]",
  MEDIUM: "text-[#f5a623]",
  LOW: "text-[#4af626]",
  SAFE: "text-[#4af626]",
};

function RiskBar({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score));
  const level = getRiskLevel(score);
  const color = score >= RISKY ? "#e61919" : score >= 40 ? "#f5a623" : "#4af626";
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2 w-24 min-w-[6rem] overflow-hidden bg-[#24242c]">
        <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className={cn("text-xs font-bold", RISK_LEVEL_COLOR[level] ?? "text-[#4af626]")}>
        {level} ({pct.toFixed(0)}%)
      </span>
    </div>
  );
}

const priceTicks = [98.4, 98.7, 99.0, 98.6, 99.2, 99.8, 100.0, 99.6, 99.9, 100.4,
  100.2, 100.5, 100.3, 100.8, 101.0, 100.7, 100.9, 101.2, 101.0, 101.1].map((v, i) => ({ t: i, v }));

export default function TradeTerminal() {
  const { notify } = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DemoTransferResult | null>(null);
  const [history, setHistory] = useState<WalletTransaction[]>([]);

  const reload = useCallback(async () => {
    const list = await fetchAccounts(20).catch(() => []);
    setAccounts(list);
    if (!from && list.length) setFrom(list[0]?.address ?? "");
    if (!to && list.filter((a) => a.address !== from).length)
      setTo(list.filter((a) => a.address !== from)[0]?.address ?? "");
  }, [from]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await reload();
      setLoading(false);
    })();
  }, [reload]);

  const fromAcc = useMemo(() => accounts.find((a) => a.address === from), [accounts, from]);
  const toAcc = useMemo(() => accounts.find((a) => a.address === to), [accounts, to]);
  const balance = fromAcc?.balance_eth ?? 0;

  const refreshHistory = useCallback(async () => {
    if (!from) return;
    setHistory(await fetchWalletTransactionHistory(from, 20).catch(() => []));
  }, [from]);
  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  const handleTransfer = async () => {
    if (!from || !to || !amount) {
      notify?.("Select source, destination and amount", "warning");
      return;
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      notify?.("Invalid amount", "warning");
      return;
    }
    if (amt > balance) {
      notify?.("Insufficient balance", "warning");
      return;
    }
    setSubmitting(true);
    setResult(null);
    try {
      const res = await sendTransfer(from, to, amt);
      setResult(res);
      await reload();
      await refreshHistory();
      notify?.(
        res.allowed
          ? `Sent ${amt} ETH - risk ${res.risk_score} (${res.risk_level})`
          : `Blocked - ${res.message}`,
        res.allowed ? "success" : "error",
      );
    } catch (e: any) {
      notify?.(e?.message || "Transfer failed", "error");
      setResult({
        status: "blocked", risk_score: 100, risk_level: "CRITICAL",
        allowed: false, message: e?.message || "Transfer failed", sender_balance_eth: balance,
        receiver_risk_score: 100, receiver_risk_level: "CRITICAL",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-black text-text-primary">Transaction Terminal</h1>
          <p className="text-sm text-text-secondary">
            20 funded accounts. Every transfer hits the real BE risk pipeline (AI + blacklist).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={reload} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span className="ml-1">Sync</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Card className="bg-bg-panel">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium uppercase text-text-secondary">Portfolio (ETH)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">
              {accounts.reduce((s, a) => s + (a.balance_eth ?? 0), 0).toFixed(4)}
            </div>
            <p className="text-xs text-text-secondary">20 seed accounts</p>
          </CardContent>
        </Card>
        <Card className="bg-bg-panel">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium uppercase text-text-secondary">Source Balance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-text-primary">{balance.toFixed(4)} ETH</div>
            <p className="truncate text-xs text-text-secondary">{formatAddress(fromAcc?.address ?? "")}</p>
          </CardContent>
        </Card>
        <Card className="bg-bg-panel">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium uppercase text-text-secondary">Risk</CardTitle>
          </CardHeader>
          <CardContent>
            <RiskBar score={fromAcc?.risk_score ?? 0} />
          </CardContent>
        </Card>
        <Card className="bg-bg-panel">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium uppercase text-text-secondary">Index Price</CardTitle>
          </CardHeader>
          <CardContent className="h-16">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={priceTicks}>
                <XAxis dataKey="t" hide />
                <YAxis hide />
                <Line type="monotone" dataKey="v" stroke="#4af626" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0a0b0d", border: "1px solid #24242c" }}
                  itemStyle={{ color: "#4af626" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="bg-bg-panel lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Accounts</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="max-h-[360px] overflow-y-auto">
              {accounts.map((a) => (
                <button
                  key={a.address}
                  onClick={() => { setFrom(a.address); setResult(null); }}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2 text-left transition",
                    from === a.address ? "bg-[#14141a] text-text-primary" : "hover:bg-[#14141a]",
                  )}
                >
                  <Wallet className="h-4 w-4 text-[#4af626]" />
                  <div className="flex-1 truncate">
                    <span className="block font-mono text-xs text-text-primary">{formatAddress(a.address)}</span>
                    <span className="block text-xs text-text-secondary">{a.entity_type}</span>
                  </div>
                  <span className="block font-mono text-xs text-[#4af626]">{a.balance_eth.toFixed(3)} ETH</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Transfer</CardTitle>
            <CardDescription>Real flow: source-to-destination transfer evaluated by the AI risk engine.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="text-xs uppercase text-text-secondary">From</label>
                  <select
                    value={from} onChange={(e) => setFrom(e.target.value)}
                    className="mt-1 block w-full border-2 border-border-weak bg-bg-elevated font-mono text-text-primary focus:border-[#4af626] focus:outline-none"
                    disabled={accounts.length === 0}
                  >
                    {accounts.map((a) => (
                      <option key={a.address} value={a.address}>
                        {formatAddress(a.address)} - {a.balance_eth.toFixed(3)} ETH
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs uppercase text-text-secondary">To</label>
                  <select
                    value={to} onChange={(e) => setTo(e.target.value)}
                    className="mt-1 block w-full border-2 border-border-weak bg-bg-elevated font-mono text-text-primary focus:border-[#4af626] focus:outline-none"
                    disabled={accounts.length === 0}
                  >
                    {accounts.filter((a) => a.address !== from).map((a) => (
                      <option key={a.address} value={a.address}>
                        {formatAddress(a.address)} {toAcc && a.address === to ? `(risk ${toAcc.risk_score.toFixed(0)}%)` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs uppercase text-text-secondary">Amount (ETH)</label>
                  <Input
                    type="number" min={0} step="0.001" placeholder="0.00"
                    value={amount} onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 border-2 border-border-weak bg-bg-elevated font-mono text-text-primary placeholder:text-text-secondary focus:border-[#4af626]"
                    disabled={!from || !to || balance <= 0}
                  />
                  <p className="mt-1 text-xs text-text-secondary">available: {balance.toFixed(4)} ETH</p>
                </div>
              </div>

              <Button
                onClick={handleTransfer}
                disabled={!from || !to || !amount || submitting || balance <= 0}
                className="border-2 border-[#4af626] bg-[#4af626] text-[#0a0b0d] font-black hover:border-[#e61919] hover:bg-transparent hover:text-[#4af626] disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span className="ml-2">{submitting ? "SENDING..." : "EXECUTE TRANSFER"}</span>
              </Button>

              {result && (
                <div
                  className={cn(
                    "grid grid-cols-1 gap-3 border-2 p-3",
                    result.allowed ? "border-[#4af626] bg-[#4af626]/5" : "border-[#e61919] bg-[#e61919]/5",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <RiskBar score={result.risk_score} />
                    <Badge
                      className={cn(
                        "border-0",
                        result.allowed ? "bg-[#4af626]/10 text-[#4af626]" : "bg-[#e61919]/10 text-[#e61919]",
                      )}
                    >
                      {result.allowed ? "APPROVED" : "BLOCKED"}
                    </Badge>
                  </div>
                  <p className="text-sm text-text-secondary">{result.message}</p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-text-secondary">Hash</span>
                      <span className="ml-1 font-mono text-text-primary">{result.tx_hash?.slice(0, 14)}…</span>
                    </div>
                    <div>
                      <span className="text-text-secondary">New balance</span>
                      <span className="ml-1 font-mono text-[#4af626]">{result.sender_balance_eth.toFixed(4)} ETH</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-bg-panel">
        <CardHeader>
          <CardTitle className="text-sm font-medium uppercase text-text-secondary">Recent Transfers</CardTitle>
          <CardDescription>History for {formatAddress(fromAcc?.address ?? "")}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Separator className="bg-border-weak" />
          {history.length === 0 ? (
            <div className="py-8 text-center text-text-secondary">No transfers yet.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time</TableHead>
                  <TableHead>Direction</TableHead>
                  <TableHead>Counterparty</TableHead>
                  <TableHead className="text-right">Amount (ETH)</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((tx) => (
                  <TableRow key={tx.tx_hash}>
                    <TableCell className="font-mono text-xs text-text-secondary">
                      <Clock className="mr-1 h-3 w-3 inline" />
                      {new Date(tx.timestamp).toLocaleTimeString()}
                    </TableCell>
                    <TableCell>
                      <Badge
                        className={cn(
                          "border-0",
                          tx.direction === "sent" ? "bg-[#e61963]/10 text-[#e25858]" : "bg-[#4af626]/10 text-[#4af626]",
                        )}
                      >
                        {tx.direction === "sent" ? "OUT" : "IN"}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {formatAddress(tx.counterparty)}
                      <span className="ml-1 text-accent-red">{tx.flag_reason ? `[${tx.flag_reason}]` : ""}</span>
                    </TableCell>
                    <TableCell className="text-right font-mono">{tx.value_eth.toFixed(4)}</TableCell>
                    <TableCell>
                      {tx.is_flagged ? (
                        <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">FLAGGED</Badge>
                      ) : (
                        <Badge className="border-accent-green/30 bg-accent-green/10 text-accent-green">CLEARED</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
