"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  Wallet,
  ShieldAlert,
  RefreshCw,
  Copy,
  Activity,
  Search,
  Globe,
  ShieldX,
  Target,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from "recharts";

import {
  Account,
  DemoTransferResult,
  WalletTransaction,
  fetchAccounts,
  fetchRiskyAccounts,
  fetchWalletTransactionHistory,
  sendTransfer,
} from "@/lib/api";
import { formatAddress, getRiskLevel, cn } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Empty } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/*
 * TRADE TERMINAL — ETH/USDT Sentinel cockpit.
 *
 * Rebuilt on the tactical-telemetry substrate:
 *   — Zone is the only container; no cards, no rounded-none corners, no shadows.
 *   — One accent (hazard / Safety Orange). Price-up is NEVER green.
 *   — All data is mono; all headers are uppercase sans.
 */

const VAR = {
  canvas: "var(--canvas)",
  panel: "var(--panel)",
  elev: "var(--elev)",
  frame: "var(--frame)",
  hair: "var(--hair)",
  phosphor: "var(--phosphor)",
  dim: "var(--dim)",
  ghost: "var(--ghost)",
  hazard: "var(--hazard)",
  "hazard-dim": "var(--hazard-dim)",
  "hazard-glass": "var(--hazard-glass)",
  "hazard-hair": "var(--hazard-hair)",
  "hazard-muted": "var(--hazard-muted)",
} as const;

function fmtEth(val: number | undefined | null): string {
  if (val === undefined || val === null) return "0.00";
  return val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtTime(ts: string | null | undefined): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function riskBarColor(score: number): string {
  if (score >= 70) return VAR.hazard;
  if (score >= 30) return VAR.dim;
  return VAR.ghost;
}

interface ChartPoint {
  time: string;
  price: number;
  volume: number;
}

interface OrderBookLevel {
  p: number;
  s: number;
  t: number;
}

interface MarketTradeItem {
  t: string;
  side: "BUY" | "SELL";
  p: number;
  amt: number;
}


function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-2.5 py-1 text-[10px] font-mono font-bold uppercase rounded-none transition-colors",
        active
          ? "bg-elev text-phosphor border border-frame"
          : "text-dim hover:text-phosphor hover:bg-elev/40 border border-transparent"
      )}
    >
      {children}
    </button>
  );
}

function TabButtonSm({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase rounded-none transition-colors",
        active
          ? "bg-elev text-phosphor border border-frame"
          : "text-dim hover:text-phosphor hover:bg-elev/40 border border-transparent"
      )}
    >
      {children}
    </button>
  );
}

interface WalletCardProps {
  account: Account;
  isSelectedSender: boolean;
  isSelectedTarget: boolean;
  onSelectSender: (address: string) => void;
  onSelectTarget: (address: string) => void;
}

function WalletCard({
  account,
  isSelectedSender,
  isSelectedTarget,
  onSelectSender,
  onSelectTarget,
}: WalletCardProps) {
  const isRisky = (account.risk_score || 0) >= 60;

  return (
    <div
      className={cn(
        "group cursor-pointer border border-frame bg-panel p-2.5 transition-colors",
        isSelectedSender
          ? "border-dim bg-dim/10"
          : isSelectedTarget
          ? "border-phosphor bg-phosphor/5"
          : "border-frame hover:border-hair/60 hover:bg-elev/40"
      )}
      onClick={() => onSelectSender(account.address)}
      title="Click to select as sender"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-phosphor truncate">
          {formatAddress(account.address)}
        </span>
        <span className="font-mono text-xs text-phosphor text-right whitespace-nowrap">
          {fmtEth(account.balance_eth)} ETH
        </span>
      </div>

      <div className="flex items-center justify-between mt-1 gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-[10px] text-dim truncate">
            {account.label || account.entity_type || "Trader"}
          </span>
          {isRisky && (
            <Badge variant="critical" className="text-[0.575rem] px-1.5 py-0.5">
              {(account.risk_score || 0).toFixed(0)}% RISK
            </Badge>
          )}
        </div>

        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTarget(account.address);
            }}
            className="p-0.5 text-dim hover:text-phosphor border border-frame hover:border-frame/60 rounded-none"
            title="Set as target destination"
          >
            <Target className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TradeTerminal() {
  const { notify } = useToast();

  const [traderAccounts, setTraderAccounts] = useState<Account[]>([]);
  const [riskyAccounts, setRiskyAccounts] = useState<Account[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"traders" | "risky">("traders");
  const [searchWallet, setSearchWallet] = useState("");

  const [activeFrom, setActiveFrom] = useState("");
  const [activeTo, setActiveTo] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [amount, setAmount] = useState("1.5");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DemoTransferResult | null>(null);
  const [history, setHistory] = useState<WalletTransaction[]>([]);

  const isRealMarketDataRef = useRef(false);
  const [isMounted, setIsMounted] = useState(false);
  const [isRealMarketData, setIsRealMarketData] = useState(false);
  const [currentPrice, setCurrentPrice] = useState(2718.5);
  const [priceChange24h, setPriceChange24h] = useState(1.85);
  const [high24h, setHigh24h] = useState(2745.0);
  const [low24h, setLow24h] = useState(2680.0);
  const [vol24h, setVol24h] = useState("1.85B");
  const [timeframe, setTimeframe] = useState<"1m" | "5m" | "15m" | "1h">("5m");
  const [centerTab, setCenterTab] = useState<"orderbook" | "trades">("orderbook");

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const [chartData, setChartData] = useState<ChartPoint[]>([
    { time: "00:00", price: 2710.0, volume: 1200 },
    { time: "00:01", price: 2712.5, volume: 980 },
    { time: "00:02", price: 2715.3, volume: 1150 },
    { time: "00:03", price: 2714.8, volume: 870 },
    { time: "00:04", price: 2718.2, volume: 1420 },
    { time: "00:05", price: 2719.7, volume: 1050 },
    { time: "00:06", price: 2720.1, volume: 980 },
    { time: "00:07", price: 2719.5, volume: 760 },
    { time: "00:08", price: 2721.0, volume: 1100 },
    { time: "00:09", price: 2720.8, volume: 890 },
    { time: "00:10", price: 2722.3, volume: 1300 },
    { time: "00:11", price: 2723.0, volume: 950 },
    { time: "00:12", price: 2722.5, volume: 820 },
    { time: "00:13", price: 2724.2, volume: 1200 },
    { time: "00:14", price: 2724.8, volume: 1050 },
  ]);

  const [orderBook, setOrderBook] = useState<{
    asks: OrderBookLevel[];
    bids: OrderBookLevel[];
  }>({
    asks: [
      { p: 2725.2, s: 1.8, t: 1 },
      { p: 2725.5, s: 2.4, t: 2 },
      { p: 2725.8, s: 1.2, t: 3 },
    ],
    bids: [
      { p: 2724.5, s: 2.1, t: 1 },
      { p: 2724.2, s: 1.5, t: 2 },
      { p: 2724.0, s: 3.2, t: 3 },
    ],
  });

  const [marketTrades, setMarketTrades] = useState<MarketTradeItem[]>([
    { t: "00:14", side: "BUY", p: 2724.8, amt: 0.42 },
    { t: "00:13", side: "SELL", p: 2724.5, amt: 1.1 },
    { t: "00:12", side: "BUY", p: 2724.2, amt: 2.8 },
    { t: "00:11", side: "SELL", p: 2723.5, amt: 0.75 },
    { t: "00:10", side: "BUY", p: 2723.0, amt: 1.3 },
  ]);

  const fetchMarketData = useCallback(async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);

      const [tickerRes, klinesRes, depthRes] = await Promise.all([
        fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=ETHUSDT`, { signal: controller.signal }),
        fetch(`https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=${timeframe}&limit=16`, { signal: controller.signal }),
        fetch(`https://api.binance.com/api/v3/depth?symbol=ETHUSDT&limit=10`, { signal: controller.signal }),
      ]);

      clearTimeout(timer);

      if (!tickerRes.ok || !klinesRes.ok || !depthRes.ok) {
        throw new Error("Market data fetch failed");
      }

      const ticker = await tickerRes.json();
      const klinesData = await klinesRes.json();
      const depthData = await depthRes.json();

      const price = parseFloat(ticker.lastPrice);
      setCurrentPrice(price);
      isRealMarketDataRef.current = true;
      setIsRealMarketData(true);

      setPriceChange24h(parseFloat(ticker.priceChangePercent));
      setHigh24h(parseFloat(ticker.highPrice));
      setLow24h(parseFloat(ticker.lowPrice));
      setVol24h((parseFloat(ticker.quoteVolume) / 1e8).toFixed(2) + "B");

      if (Array.isArray(klinesData) && klinesData.length > 0) {
        const newChartData: ChartPoint[] = klinesData.map((k: any[]) => ({
          time: new Date(k[0]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          price: parseFloat(k[4]) || 0,
          volume: parseFloat(k[5]) || 0,
        }));
        setChartData(newChartData);
      }

      if (depthData?.asks && depthData?.bids) {
        const asks: OrderBookLevel[] = depthData.asks.slice(0, 3).map((a: any[], i: number) => ({
          p: parseFloat(a[0]),
          s: parseFloat(a[1]),
          t: i,
        }));
        const bids: OrderBookLevel[] = depthData.bids.slice(0, 3).map((b: any[], i: number) => ({
          p: parseFloat(b[0]),
          s: parseFloat(b[1]),
          t: i,
        }));
        setOrderBook({ asks, bids });
      }
    } catch {
      isRealMarketDataRef.current = false;
      setIsRealMarketData(false);
    }
  }, [timeframe]);

  useEffect(() => {
    void fetchMarketData();
  }, [fetchMarketData]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (isRealMarketDataRef.current) return;
      setCurrentPrice((prev) => {
        const delta = (Math.random() - 0.5) * 1.7;
        const next = prev + delta;
        return next > 0 ? next : prev;
      });

      setPriceChange24h((prev) => {
        const delta = (Math.random() - 0.5) * 0.12;
        return Math.round((prev + delta) * 100) / 100;
      });

      setChartData((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const nextPrice = last.price + (Math.random() - 0.5) * 2;
        const now = new Date();
        const pt: ChartPoint = {
          time: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          price: nextPrice > 0 ? nextPrice : last.price,
          volume: Math.floor(Math.random() * 1400) + 300,
        };
        const next = [...prev, pt];
        return next.length > 15 ? next.slice(next.length - 15) : next;
      });

      setOrderBook((prev) => ({
        asks: Array.from({ length: 3 }, (_, i) => ({
          p: 2725 + i * 0.3 + (Math.random() - 0.5) * 0.2,
          s: Math.random() * 2 + 0.5,
          t: i,
        })),
        bids: Array.from({ length: 3 }, (_, i) => ({
          p: 2724 - i * 0.3 + (Math.random() - 0.5) * 0.2,
          s: Math.random() * 2 + 0.5,
          t: i,
        })),
      }));

      setMarketTrades((prev) => {
        const side: "BUY" | "SELL" = Math.random() < 0.48 ? "BUY" : "SELL";
        const now = new Date();
        const trade: MarketTradeItem = {
          t: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          side,
          p: 2720 + (Math.random() - 0.5) * 8,
          amt: Math.random() * 2 + 0.1,
        };
        return [trade, ...prev.slice(0, 4)];
      });
    }, 2500);

    return () => clearInterval(timer);
  }, []);

  const reloadWallets = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      const [traderData, riskyData] = await Promise.all([fetchAccounts(20), fetchRiskyAccounts(30, 60)]);
      setTraderAccounts(traderData);
      setRiskyAccounts(riskyData);

      if (!activeFrom && traderData.length > 0) {
        setActiveFrom((a) => a || traderData[0].address);
      }
      if (!activeTo && riskyData.length > 0) {
        setActiveTo((a) => a || riskyData[0].address);
      }
    } catch {
      // keep previous state, degrade gracefully
    } finally {
      setLoadingAccounts(false);
    }
  }, [activeFrom, activeTo]);

  useEffect(() => {
    void reloadWallets();
  }, [reloadWallets]);

  const refreshHistory = useCallback(async () => {
    if (!activeFrom) return;
    try {
      const data = await fetchWalletTransactionHistory(activeFrom, 20);
      setHistory(data || []);
    } catch {
      setHistory([]);
    }
  }, [activeFrom]);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const fromAcc = useMemo(
    () =>
      traderAccounts.find((a) => a.address === activeFrom) ||
      riskyAccounts.find((a) => a.address === activeFrom) ||
      traderAccounts[0],
    [traderAccounts, riskyAccounts, activeFrom]
  );
  const balance = fromAcc?.balance_eth ?? 1000;

  const targetAddress = customTo.trim() || activeTo;

  const targetRiskInfo = useMemo(() => {
    if (!targetAddress) {
      return { score: 0, label: "No destination set", type: "—", status: "—" };
    }
    const foundRisky = riskyAccounts.find(
      (a) => a.address.toLowerCase() === targetAddress.toLowerCase()
    );
    if (foundRisky) {
      return {
        score: foundRisky.risk_score,
        label: foundRisky.label || foundRisky.entity_type,
        type: foundRisky.entity_type,
        status: foundRisky.account_status,
      };
    }
    const foundTrader = traderAccounts.find(
      (a) => a.address.toLowerCase() === targetAddress.toLowerCase()
    );
    if (foundTrader) {
      return {
        score: foundTrader.risk_score || 5,
        label: "Trader Seed Account",
        type: foundTrader.entity_type,
        status: foundTrader.account_status,
      };
    }
    return { score: 15, label: "Custom Address", type: "External", status: "active" };
  }, [targetAddress, riskyAccounts, traderAccounts]);

  const priceTrend = useMemo(() => {
    if (chartData.length < 2) return "up";
    const first = chartData[0]?.price ?? 0;
    const last = chartData[chartData.length - 1]?.price ?? 0;
    return last >= first ? "up" : "down";
  }, [chartData]);

  const chartStroke = priceTrend === "up" ? VAR.dim : VAR.hazard;

  const displayedAccounts = useMemo(() => {
    const list = sidebarTab === "traders" ? traderAccounts : riskyAccounts;
    if (!searchWallet.trim()) return list;
    const q = searchWallet.toLowerCase();
    return list.filter(
      (a) =>
        a.address.toLowerCase().includes(q) ||
        (a.label || "").toLowerCase().includes(q) ||
        a.entity_type.toLowerCase().includes(q)
    );
  }, [sidebarTab, traderAccounts, riskyAccounts, searchWallet]);

  const assignSender = useCallback((address: string) => {
    setActiveFrom(address);
    setResult(null);
  }, []);

  const assignTarget = useCallback((address: string) => {
    setActiveTo(address);
    setCustomTo("");
    setResult(null);
  }, []);

  const handleTransfer = async () => {
    if (!activeFrom || !targetAddress || !amount) {
      notify?.("Please select a sender, target, and amount", "warning");
      return;
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      notify?.("Invalid ETH amount", "warning");
      return;
    }
    if (amt > balance) {
      notify?.("Insufficient balance for transfer", "warning");
      return;
    }

    setSubmitting(true);
    setResult(null);

    try {
      const res = await sendTransfer(activeFrom, targetAddress, amt);
      setResult(res);
      await reloadWallets();
      await refreshHistory();

      if (res.allowed) {
        notify?.(`Transfer successful — ${res.tx_hash ? formatAddress(res.tx_hash, 8) : "confirmed"}`, "success");
      } else {
        notify?.(`AI Sentinel blocked transfer — risk level: ${res.risk_level}`, "error");
      }
    } catch (err: any) {
      const msg = err?.message || "Transfer failed";
      setResult({
        status: "blocked",
        risk_score: targetRiskInfo.score || 95,
        risk_level: targetRiskInfo.score >= 80 ? "CRITICAL" : "HIGH",
        allowed: false,
        message: msg,
        sender_balance_eth: balance,
        receiver_risk_score: targetRiskInfo.score || 95,
        receiver_risk_level: "CRITICAL",
      });
      notify?.(`AI Sentinel blocked: ${msg}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const amountUsd = useMemo(() => {
    const amt = parseFloat(amount);
    if (isNaN(amt)) return 0;
    return (amt * currentPrice).toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
  }, [amount, currentPrice]);

  const isHighRisk = targetRiskInfo.score >= 70;

  return (
    <Zone label="TRADE TERMINAL" meta={<Badge variant={isRealMarketData ? "live" : "outline"}>{isRealMarketData ? "LIVE FEED" : "DEMO"}</Badge>} className="flex flex-col h-full">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)] min-h-0">

        {/* — Ribbon: wallet selector (col 3) · market (col 5) · transfer (col 4) — */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[var(--zone-gap)] min-h-0 flex-1">

          {/* ── LEFT: wallet database ── */}
          <aside className="lg:col-span-3 flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-hair">
                <div className="flex gap-1">
                  <TabButton active={sidebarTab === "traders"} onClick={() => setSidebarTab("traders")}>
                    <Wallet className="h-3 w-3 mr-1" />
                    Ví Trader
                  </TabButton>
                  <TabButton active={sidebarTab === "risky"} onClick={() => setSidebarTab("risky")}>
                    <ShieldAlert className="h-3 w-3 mr-1" />
                    Ví Rủi Ro DB
                  </TabButton>
                </div>
              </div>

              <div className="px-3 py-1.5 border-b border-hair">
                <div className="relative">
                  <Input
                    type="text"
                    placeholder="Tìm ví (0x... hoặc nhãn)"
                    value={searchWallet}
                    onChange={(e) => setSearchWallet(e.target.value)}
                    className="pl-7"
                  />
                  <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
                </div>
              </div>

              <ZoneBody className="min-h-0 overflow-y-auto p-1.5 space-y-1.5">
                {loadingAccounts ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                    <RefreshCw className="h-4 w-4 text-dim animate-spin" />
                    <p className="font-mono text-[0.625rem] uppercase tracking-[0.06em] text-dim">Querying wallet database…</p>
                  </div>
                ) : displayedAccounts.length === 0 ? (
                  <Empty message="No matching wallets found in the watchlist" />
                ) : (
                  displayedAccounts.map((account) => (
                    <WalletCard
                      key={account.address}
                      account={account}
                      isSelectedSender={activeFrom === account.address}
                      isSelectedTarget={activeTo === account.address}
                      onSelectSender={assignSender}
                      onSelectTarget={assignTarget}
                    />
                  ))
                )}
              </ZoneBody>
            </Zone>
          </aside>

          {/* ── CENTER: market telemetry ── */}
          <div className="lg:col-span-5 flex flex-col min-h-0 gap-[var(--zone-gap)]">

            <Zone framed={false} className="flex flex-col min-h-0">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-hair">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-phosphor font-bold">ETH / USDT</span>
                  <Badge variant="safe">SECURE</Badge>
                </div>

                <div className="flex items-center gap-3">
                  <Badge variant={isRealMarketData ? "live" : "outline"}>
                    <Globe className="h-2.5 w-2.5 mr-1" />
                    {isRealMarketData ? "LIVE FEED" : "DEMO MODE"}
                  </Badge>

                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm text-phosphor">${currentPrice.toFixed(2)}</span>
                    <span
                      className={cn(
                        "flex items-center gap-0.5 text-xs font-mono",
                        priceChange24h >= 0 ? "text-phosphor" : "text-hazard"
                      )}
                    >
                      {priceChange24h >= 0 ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3" />
                      )}
                      {priceChange24h >= 0 ? "+" : ""}{priceChange24h.toFixed(2)}%
                    </span>
                  </div>

                  <div className="flex gap-0.5">
                    {(["1m", "5m", "15m", "1h"] as const).map((tf) => (
                      <TabButtonSm key={tf} active={timeframe === tf} onClick={() => setTimeframe(tf)}>
                        {tf}
                      </TabButtonSm>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-3 pt-2 pb-1 flex-1 min-h-0 flex flex-col">
                {!isMounted ? (
                  <div className="flex-1 min-h-[160px] flex items-center justify-center text-xs font-mono text-dim">
                    <RefreshCw className="h-4 w-4 animate-spin mr-2" />
                    Loading chart…
                  </div>
                ) : (
                  <div className="flex-1 min-h-[160px] relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartData}
                        margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={VAR.hazard} stopOpacity={0.12} />
                            <stop offset="100%" stopColor={VAR.hazard} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="time"
                          tick={{ fill: VAR.ghost, fontSize: 10, fontFamily: "var(--font-mono)" }}
                          axisLine={false}
                          tickLine={false}
                          padding={{ left: 0, right: 0 }}
                        />
                        <YAxis
                          domain={[
                            (dataMin: number) => (Number.isFinite(dataMin) ? Math.floor(dataMin - 5) : "auto"),
                            (dataMax: number) => (Number.isFinite(dataMax) ? Math.ceil(dataMax + 5) : "auto"),
                          ]}
                          orientation="right"
                          tick={{ fill: VAR.ghost, fontSize: 10, fontFamily: "var(--font-mono)" }}
                          axisLine={false}
                          tickLine={false}
                          width={55}
                          tickFormatter={(val: number) => `$${Number(val).toFixed(0)}`}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: VAR.panel,
                            border: `1px solid ${VAR.frame}`,
                            borderRadius: 0,
                            fontFamily: "var(--font-mono)",
                            fontSize: 12,
                            color: VAR.phosphor,
                          }}
                          formatter={(val: any) => [`$${Number(val ?? 0).toFixed(2)}`, "Price"]}
                          labelStyle={{ color: VAR.dim, fontFamily: "var(--font-mono)" }}
                        />
                        <Area
                          type="monotone"
                          dataKey="price"
                          stroke={chartStroke}
                          strokeWidth={1.5}
                          fill="url(#chartFill)"
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <ZoneGrid cols={4} className="mt-1.5 shrink-0">
                  <ZoneCell className="p-1.5">
                    <span className="font-mono text-[9px] text-ghost uppercase tracking-wider">24H HIGH</span>
                    <div className="text-phosphor font-mono font-bold text-xs mt-0.5">${high24h.toFixed(1)}</div>
                  </ZoneCell>
                  <ZoneCell className="p-1.5">
                    <span className="font-mono text-[9px] text-ghost uppercase tracking-wider">24H LOW</span>
                    <div className="text-phosphor font-mono font-bold text-xs mt-0.5">${low24h.toFixed(1)}</div>
                  </ZoneCell>
                  <ZoneCell className="p-1.5">
                    <span className="font-mono text-[9px] text-ghost uppercase tracking-wider">24H VOL</span>
                    <div className="text-phosphor font-mono font-bold text-xs mt-0.5">{vol24h}</div>
                  </ZoneCell>
                  <ZoneCell className="p-1.5 text-right">
                    <span className="font-mono text-[9px] text-ghost uppercase tracking-wider">PAYLOAD</span>
                    <div className="text-phosphor font-mono font-bold text-xs mt-0.5">
                      ${amountUsd} ≈ {amount} ETH
                    </div>
                  </ZoneCell>
                </ZoneGrid>
              </div>
            </Zone>

            <Zone framed={false} className="flex flex-col min-h-0">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-hair">
                <div className="flex gap-1">
                  <TabButton active={centerTab === "orderbook"} onClick={() => setCenterTab("orderbook")}>
                    Order Book
                  </TabButton>
                  <TabButton active={centerTab === "trades"} onClick={() => setCenterTab("trades")}>
                    Market Trades
                  </TabButton>
                </div>

                <span className="text-[10px] text-dim font-mono flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-none bg-dim animate-pulse" />
                  STREAMING
                </span>
              </div>

              <ZoneBody className="min-h-0 overflow-y-auto p-1.5">
                {centerTab === "orderbook" ? (
                  <div className="grid grid-cols-3 gap-px bg-frame text-xs font-mono">
                    {orderBook.asks.map((ask) => (
                      <div key={`ask-${ask.t}`} className="flex items-center justify-between group bg-panel px-1.5 py-0.5">
                        <span className="font-medium" style={{ color: VAR["hazard-muted"] }}>
                          ${ask.p.toFixed(2)}
                        </span>
                        <span className="text-dim">{ask.s.toFixed(2)} ETH</span>
                        <div
                          className="h-2 rounded-none transition-opacity group-hover:opacity-60"
                          style={{
                            width: `${Math.min(100, (ask.s / 18) * 100)}%`,
                            backgroundColor: VAR["hazard-glass"],
                          }}
                        />
                      </div>
                    ))}

                    <div className="col-span-3 py-0.5 text-center text-[9px] text-ghost bg-panel px-1.5">
                      SPREAD ${" "}
                      {Math.max(0, (orderBook.asks[0]?.p ?? 0) - (orderBook.bids[0]?.p ?? 0)).toFixed(2)}
                    </div>

                    {orderBook.bids.map((bid) => (
                      <div key={`bid-${bid.t}`} className="flex items-center justify-between group bg-panel px-1.5 py-0.5">
                        <span className="font-medium text-dim">${bid.p.toFixed(2)}</span>
                        <span className="text-dim">{bid.s.toFixed(2)} ETH</span>
                        <div
                          className="h-2 rounded-none transition-opacity group-hover:opacity-60"
                          style={{
                            width: `${Math.min(100, (bid.s / 18) * 100)}%`,
                            backgroundColor: "var(--elev)",
                          }}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {marketTrades.map((tr, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-1.5 text-xs font-mono px-1.5 py-0.5 hover:bg-elev/40"
                      >
                        <span className="text-dim w-16">{fmtTime(tr.t)}</span>
                        <span
                          className={cn(
                            "font-bold px-1 uppercase",
                            tr.side === "SELL" ? "text-hazard" : "text-dim"
                          )}
                        >
                          {tr.side}
                        </span>
                        <span className="text-dim text-right ml-auto">${tr.p.toFixed(2)}</span>
                        <span className="text-dim w-16 text-right">{tr.amt.toFixed(2)} ETH</span>
                      </div>
                    ))}
                  </div>
                )}
              </ZoneBody>
            </Zone>
          </div>

          {/* ── RIGHT: transfer payload ── */}
          <aside className="lg:col-span-4 flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0 overflow-y-auto">
              <ZoneBody className="p-3 space-y-3 min-h-0">

                {/* Sender Account */}
                <div>
                  <label className="text-[10px] font-mono text-ghost uppercase tracking-wider mb-1.5 block">
                    Sender Account
                  </label>
                  <div
                    className={cn(
                      "border rounded-none p-2.5 font-mono text-xs text-phosphor flex items-center justify-between gap-2 break-all",
                      balance > 0 ? "border-hair bg-hair/40" : "border-frame"
                    )}
                    title={fromAcc?.address || undefined}
                  >
                    <span className="truncate">
                      {fromAcc ? formatAddress(fromAcc.address) : "No wallet selected"}
                    </span>
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 border rounded-none text-dim border-hair">
                      {balance > 0 ? "AVAILABLE" : "INSUFFICIENT"}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] text-dim font-mono">
                    Available: {fmtEth(balance)} ETH{" "}
                    (~${(balance * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })})
                  </div>
                </div>

                {/* Target Destination */}
                <div>
                  <label className="text-[10px] font-mono text-ghost uppercase tracking-wider mb-1.5 block">
                    Target Destination
                  </label>

                  {targetAddress && targetRiskInfo.score >= 60 && (
                    <div className="mb-1.5">
                      <Badge variant="critical" className="text-[0.575rem]">
                        {targetRiskInfo.label} · {targetRiskInfo.score.toFixed(0)}% RISK
                      </Badge>
                    </div>
                  )}

                  <div
                    className={cn(
                      "border rounded-none p-2.5 font-mono text-xs text-phosphor break-all",
                      isHighRisk ? "border-hazard bg-hazard-glass" : "border-frame"
                    )}
                    title={targetAddress || undefined}
                  >
                    {targetAddress ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">{targetAddress}</span>
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard.writeText(targetAddress)}
                          className="p-0.5 text-dim hover:text-phosphor rounded-none border border-transparent hover:border-frame/60"
                          title="Copy destination"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-dim">No destination set</span>
                    )}

                    {targetAddress && (
                      <div className="text-[10px] text-dim font-mono mt-1">
                        {targetRiskInfo.type} · Status: {targetRiskInfo.status}
                      </div>
                    )}
                  </div>

                  <div className="mt-2">
                    <Input
                      type="text"
                      placeholder="Or enter destination address (0x...)"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                    />
                  </div>
                </div>

                {/* Transfer Payload */}
                <div>
                  <label className="text-[10px] font-mono text-ghost uppercase tracking-wider mb-1.5 block">
                    Transfer Payload
                  </label>
                  <div className="relative">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="pr-12"
                    />
                    <span className="absolute right-3 top-2.5 font-mono text-xs text-dim font-bold">ETH</span>
                  </div>

                  <div className="text-[10px] text-dim font-mono mt-1">
                    Max: {fmtEth(balance)} ETH{" "}
                    ≈ ${(balance * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })}
                  </div>

                  <ZoneGrid cols={4} className="mt-1.5 font-mono">
                    {[25, 50, 75, 100].map((pct) => (
                      <ZoneCell key={pct}>
                        <button
                          type="button"
                          onClick={() => setAmount(((balance * pct) / 100).toFixed(4))}
                          className="w-full px-2 py-1 text-[10px] font-mono font-bold uppercase rounded-none border border-frame bg-deck text-dim hover:text-phosphor hover:bg-elev/40 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                          disabled={!fromAcc}
                        >
                          {pct}%
                        </button>
                      </ZoneCell>
                    ))}
                  </ZoneGrid>
                </div>

                {/* AI Pre-Flight Risk Score */}
                <div>
                  <div className="text-[10px] font-mono text-ghost uppercase tracking-wider mb-1.5">
                    AI Pre-Flight Risk Score
                  </div>
                  <div className="border border-frame rounded-none p-3 space-y-2.5 bg-deck">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-dim flex items-center gap-1.5">
                        <Activity className="h-3.5 w-3.5" />
                        Target Risk Assessment
                      </span>
                      <span
                        className="font-bold"
                        style={{
                          color:
                            targetRiskInfo.score >= 70
                              ? VAR.hazard
                              : targetRiskInfo.score >= 30
                              ? VAR.dim
                              : VAR.ghost,
                        }}
                      >
                        {targetRiskInfo.score.toFixed(1)}% — {getRiskLevel(targetRiskInfo.score)}
                      </span>
                    </div>

                    <div className="relative h-[3px] w-full overflow-hidden bg-canvas">
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(3, targetRiskInfo.score))}%`,
                          backgroundColor: riskBarColor(targetRiskInfo.score),
                        }}
                      />
                    </div>

                    <div className="flex justify-between text-[8px] text-ghost font-mono">
                      <span>0 %</span>
                      <span>25 %</span>
                      <span>50 %</span>
                      <span>75 %</span>
                      <span>100 %</span>
                    </div>

                    <div className="text-[9px] text-dim font-mono flex items-center justify-between">
                      <span>ML Model: Active</span>
                      <span>Anti-Phishing: Engaged</span>
                    </div>
                  </div>
                </div>

                {/* Verdict */}
                <div
                  className={cn(
                    "p-3 border rounded-none text-[11px] font-mono flex items-start gap-2",
                    isHighRisk
                      ? "border-hazard-hair bg-hazard-glass text-hazard"
                      : "border-hair bg-hair/40 text-dim"
                  )}
                >
                  {isHighRisk ? (
                    <ShieldX className="h-4 w-4 flex-shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 flex-shrink-0 mt-0.5" />
                  )}
                  <span>
                    {isHighRisk
                      ? "MALICIOUS DESTINATION — AI Sentinel will intercept this transfer. Destination flagged as high-risk wallet."
                      : "Destination verified — Transfer approved by AI Sentinel. No risk patterns detected."}
                  </span>
                </div>

                {/* Execute */}
                <div className="pt-1">
                  <Button
                    type="button"
                    onClick={handleTransfer}
                    disabled={submitting || !activeFrom || !targetAddress || balance <= 0}
                    variant={isHighRisk ? "neon-red" : "outline"}
                    size="lg"
                    className="w-full justify-center"
                  >
                    {submitting ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        <span>AI SENTINEL SCANNING…</span>
                      </>
                    ) : isHighRisk ? (
                      <>
                        <ShieldX className="h-4 w-4" />
                        <span>EXECUTE TRANSACTION [INTERCEPT BY AI SENTINEL]</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>EXECUTE TRANSACTION [AI SENTINEL VERIFIED]</span>
                      </>
                    )}
                  </Button>
                </div>

                {/* Transfer history */}
                <div>
                  <div className="text-[10px] font-mono text-ghost uppercase tracking-wider mb-1.5 flex items-center justify-between">
                    <span>Recent Transfers</span>
                    <button
                      type="button"
                      onClick={() => void refreshHistory()}
                      className="text-dim hover:text-phosphor text-[9px] font-mono uppercase tracking-wider flex items-center gap-1"
                    >
                      <RefreshCw className="h-3 w-3" /> REFRESH
                    </button>
                  </div>
                  <div className="border border-frame rounded-none bg-deck overflow-hidden">
                    <table className="w-full table-auto text-[9px] font-mono">
                      <thead>
                        <tr className="border-b border-frame">
                          <th className="px-2 py-1.5 text-left text-dim font-bold uppercase tracking-wider">Time</th>
                          <th className="px-2 py-1.5 text-right text-dim font-bold uppercase tracking-wider">ETH</th>
                          <th className="px-2 py-1.5 text-right text-dim font-bold uppercase tracking-wider">USD</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-2 py-3 text-center text-ghost">
                              No transfers yet
                            </td>
                          </tr>
                        ) : (
                          history.slice(0, 6).map((h) => (
                            <tr key={h.tx_hash} className="border-b border-hair hover:bg-elev/40 transition-colors">
                              <td className="px-2 py-1.5 text-dim">{fmtTime(h.timestamp)}</td>
                              <td className="px-2 py-1.5 text-right text-phosphor">{fmtEth(h.value_eth)}</td>
                              <td className="px-2 py-1.5 text-right text-dim">${(h.value_eth * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

              </ZoneBody>
            </Zone>
          </aside>
        </div>
      </ZoneBody>
    </Zone>
  );
}