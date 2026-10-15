"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import {
  Wallet,
  ShieldAlert,
  RefreshCw,
  Copy,
  Activity,
  Search,
  Globe,
  Clock,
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

// ─── Terminal Design Tokens (5-color discipline) ─────────────────────────
const C = {
  canvas: "#090A0C",
  surface: "#161922",
  surfaceHi: "#1A1E27",
  surfaceInput: "#0D0F14",
  border: "#232731",
  borderSub: "rgba(240, 243, 246, 0.08)",
  text: "#F0F3F6",
  textDim: "#6B7685",
  textDim2: "#4A5060",
  risk: "#FF3B00",
  riskBg: "rgba(255, 59, 0, 0.08)",
  riskBorder: "rgba(255, 59, 0, 0.30)",
  riskTextDim: "rgba(255, 59, 0, 0.65)",
  up: "#10B981",
  upBg: "rgba(16, 185, 129, 0.05)",
  upBorder: "rgba(16, 185, 129, 0.18)",
} as const;

// ─── Helpers ───────────────────────────────────────────────────────────────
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
  if (score >= 70) return C.risk;
  if (score >= 30) return C.textDim;
  return C.up;
}

// ─── Types ─────────────────────────────────────────────────────────────────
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

interface WalletCardProps {
  account: Account;
  isSelectedSender: boolean;
  isSelectedTarget: boolean;
  onSelectSender: (address: string) => void;
  onSelectTarget: (address: string) => void;
}

// ─── Sub-component: WalletCard ─────────────────────────────────────────────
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
        "relative group cursor-pointer border rounded-[3px] transition-all duration-150 p-2.5",
        isSelectedSender
          ? "border-[#6B7685] bg-[#6B7685]/3"
          : isSelectedTarget
          ? "border-[#F0F3F6]/30 bg-[#F0F3F6]/3"
          : "border-[#232731] hover:border-[#F0F3F6]/20 hover:bg-[#F0F3F6]/2"
      )}
      onClick={() => onSelectSender(account.address)}
      title="Click to select as sender"
    >
      {/* Balance row — right-aligned, monospace */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-[#F0F3F6] truncate">
          {formatAddress(account.address)}
        </span>
        <span className="font-mono text-xs text-[#F0F3F6] text-right whitespace-nowrap">
          {fmtEth(account.balance_eth)} ETH
        </span>
      </div>

      {/* Label / risk badge / recipient icon */}
      <div className="flex items-center justify-between mt-1 gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-[10px] text-[#6B7685] truncate">
            {account.label || account.entity_type || "Trader"}
          </span>
          {isRisky && (
            <span className="text-[9px] font-mono px-1 py-0.5 text-[#FF3B00] bg-[#FF3B00]/10 border border-[#FF3B00]/30 rounded-[3px] flex-shrink-0">
              {(account.risk_score || 0).toFixed(0)}% RISK
            </span>
          )}
        </div>

        {/* Recipient icon — revealed on hover */}
        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTarget(account.address);
            }}
            className="p-0.5 text-[#6B7685] hover:text-[#F0F3F6] border border-[#3A3F4B] hover:border-[#F0F3F6]/30 rounded"
            title="Set as target destination"
          >
            <Target className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────
export default function TradeTerminal() {
  const { notify } = useToast();

  // ── Wallet state ──────────────────────────────────────────
  const [traderAccounts, setTraderAccounts] = useState<Account[]>([]);
  const [riskyAccounts, setRiskyAccounts] = useState<Account[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"traders" | "risky">("traders");
  const [searchWallet, setSearchWallet] = useState("");

  // ── Transfer state ────────────────────────────────────────
  const [activeFrom, setActiveFrom] = useState("");
  const [activeTo, setActiveTo] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [amount, setAmount] = useState("1.5");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DemoTransferResult | null>(null);
  const [history, setHistory] = useState<WalletTransaction[]>([]);

  // ── Market & Chart state ──────────────────────────────────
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

  // ── Effect: Fetch market data from Binance ──────────────────
  const fetchMarketData = useCallback(async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);

      const [tickerRes, klinesRes, depthRes] = await Promise.all([
        fetch(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=ETHUSDT`,
          { signal: controller.signal }
        ),
        fetch(
          `https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=${timeframe}&limit=16`,
          { signal: controller.signal }
        ),
        fetch(
          `https://api.binance.com/api/v3/depth?symbol=ETHUSDT&limit=10`,
          { signal: controller.signal }
        ),
      ]);

      clearTimeout(timer);

      if (!tickerRes.ok || !klinesRes.ok || !depthRes.ok) {
        throw new Error("Market data fetch failed");
      }

      const ticker = await tickerRes.json();
      const klines = await klinesRes.json();
      const depth = await depthRes.json();

      const price = parseFloat(ticker.lastPrice);
      setCurrentPrice(price);
      setIsRealMarketData(true);

      setPriceChange24h(parseFloat(ticker.priceChangePercent));
      setHigh24h(parseFloat(ticker.highPrice));
      setLow24h(parseFloat(ticker.lowPrice));
      setVol24h((parseFloat(ticker.quoteVolume) / 1e8).toFixed(2) + "B");

      if (Array.isArray(klines) && klines.length > 0) {
        const newChartData: ChartPoint[] = klines.map((k: any[]) => ({
          time: new Date(k[0]).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          price: parseFloat(k[4]) || 0,
          volume: parseFloat(k[5]) || 0,
        }));
        setChartData(newChartData);
      }

      if (depth?.asks && depth?.bids) {
        const asks: OrderBookLevel[] = depth.asks.slice(0, 3).map((a: any[], i: number) => ({
          p: parseFloat(a[0]),
          s: parseFloat(a[1]),
          t: i,
        }));
        const bids: OrderBookLevel[] = depth.bids.slice(0, 3).map((b: any[], i: number) => ({
          p: parseFloat(b[0]),
          s: parseFloat(b[1]),
          t: i,
        }));
        setOrderBook({ asks, bids });
      }
    } catch {
      // Fallback to simulated data
      setIsRealMarketData(false);
    }
  }, [timeframe]);

  useEffect(() => {
    void fetchMarketData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframe]);

  // ── Effect: Real-time animation (2.5s tick) ───────────────
  useEffect(() => {
    const timer = setInterval(() => {
      // Price jitter ±0.85
      setCurrentPrice((prev) => {
        const delta = (Math.random() - 0.5) * 1.7;
        const next = prev + delta;
        return next > 0 ? next : prev;
      });

      // Price change drift
      setPriceChange24h((prev) => {
        const delta = (Math.random() - 0.5) * 0.12;
        return Math.round((prev + delta) * 100) / 100;
      });

      // Append chart point
      setChartData((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const nextPrice = last.price + (Math.random() - 0.5) * 2;
        const now = new Date();
        const pt: ChartPoint = {
          time: now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
          price: nextPrice > 0 ? nextPrice : last.price,
          volume: Math.floor(Math.random() * 1400) + 300,
        };
        const next = [...prev, pt];
        return next.length > 15 ? next.slice(next.length - 15) : next;
      });

      // New order book levels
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

      // New market trades (FIFO)
      setMarketTrades((prev) => {
        const side: "BUY" | "SELL" = Math.random() < 0.48 ? "BUY" : "SELL";
        const now = new Date();
        const trade: MarketTradeItem = {
          t: now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
          side,
          p: 2720 + (Math.random() - 0.5) * 8,
          amt: Math.random() * 2 + 0.1,
        };
        return [trade, ...prev.slice(0, 4)];
      });
    }, 2500);

    return () => clearInterval(timer);
  }, []);

  // ── Effect: Load wallets ────────────────────────────────────
  const reloadWallets = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      const [traderData, riskyData] = await Promise.all([
        fetchAccounts(20),
        fetchRiskyAccounts(30, 60),
      ]);
      setTraderAccounts(traderData);
      setRiskyAccounts(riskyData);

      // Set defaults if not yet chosen
      if (!activeFrom && traderData.length > 0) {
        setActiveFrom((a) => a || traderData[0].address);
      }
      if (!activeTo && riskyData.length > 0) {
        setActiveTo((a) => a || riskyData[0].address);
      }
    } catch {
      // Keep existing state on error
    } finally {
      setLoadingAccounts(false);
    }
  }, [activeFrom, activeTo]);

  useEffect(() => {
    void reloadWallets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadWallets]);

  // ── Effect: Load transaction history ────────────────────────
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshHistory]);

  // ── Computed: Sender account & balance ──────────────────────
  const fromAcc = useMemo(
    () =>
      traderAccounts.find((a) => a.address === activeFrom) ||
      riskyAccounts.find((a) => a.address === activeFrom) ||
      traderAccounts[0],
    [traderAccounts, riskyAccounts, activeFrom]
  );
  const balance = fromAcc?.balance_eth ?? 1000;

  // ── Computed: Target address ─────────────────────────────────
  const targetAddress = customTo.trim() || activeTo;

  // ── Computed: Target risk info ─────────────────────────────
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

  // ── Computed: Price trend ───────────────────────────────────
  const priceTrend = useMemo(() => {
    if (chartData.length < 2) return "up";
    const first = chartData[0]?.price ?? 0;
    const last = chartData[chartData.length - 1]?.price ?? 0;
    return last >= first ? "up" : "down";
  }, [chartData]);

  const chartStroke = priceTrend === "up" ? C.up : C.risk;

  // ── Computed: Filtered wallet list ───────────────────────────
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

  // ── Handlers ────────────────────────────────────────────────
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
        notify?.(
          `Transfer successful — ${res.tx_hash
            ? formatAddress(res.tx_hash, 8)
            : "confirmed"}`,
          "success"
        );
      } else {
        notify?.(
          `AI Sentinel blocked transfer — risk level: ${res.risk_level}`,
          "error"
        );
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

  // ── Render helpers ────────────────────────────────────────
  const amountUsd = useMemo(() => {
    const amt = parseFloat(amount);
    if (isNaN(amt)) return 0;
    return (amt * currentPrice).toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
  }, [amount, currentPrice]);

  // ════════════════════════════════════════════════════════════════════════
  // ░██████  ██████  ░███    ██████  ███████
  // ░██   ██ ██   ██ ░████  ██  ██   ██   ██   ██
  // ░██████  ██████  ░██ ███ █████   █████
  // ░██      ██   ██ ░██  ███ ██   ██   ██
  // ░██      ██   ██ ░██   ████ ██   ██   ███████
  // ════════════════════════════════════════════════════════════════════════
  return (
    <div
      className="w-full min-h-screen flex flex-col gap-2 p-2.5 selection:bg-[#6B7685]/20 selection:text-[#6B7685]"
      style={{ backgroundColor: C.canvas, minHeight: "calc(100vh - 1rem)" }}
    >
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-2 min-h-0">
        {/* ════════════════════════════════════════════════════════════════════════
            │ COL 1  —  Wallet Trader / Risk Wallet DB
            ════════════════════════════════════════════════════════════════════════ */}
        <aside className="lg:col-span-3 flex flex-col h-full bg-[#161922] border border-[#232731] rounded-[3px] overflow-hidden">

          {/* ── Section header ── */}
          <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#232731]">
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setSidebarTab("traders")}
                className={cn(
                  "px-2.5 py-1 text-[10px] font-mono font-bold uppercase rounded-[3px] transition-all",
                  sidebarTab === "traders"
                    ? "bg-[#6B7685]/10 text-[#6B7685] border border-[#6B7685]/30"
                    : "text-[#6B7685] hover:text-[#F0F3F6] hover:bg-[#F0F3F6]/3 border border-[#232731] hover:border-[#F0F3F6]/20"
                )}
              >
                <Wallet className="h-3 w-3 mr-1" />
                Ví Trader
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("risky")}
                className={cn(
                  "px-2.5 py-1 text-[10px] font-mono font-bold uppercase rounded-[3px] transition-all",
                  sidebarTab === "risky"
                    ? "bg-[#FF3B00]/10 text-[#FF3B00] border border-[#FF3B00]/30"
                    : "text-[#6B7685] hover:text-[#F0F3F6] hover:bg-[#F0F3F6]/3 border border-[#232731] hover:border-[#F0F3F6]/20"
                )}
              >
                <ShieldAlert className="h-3 w-3 mr-1" />
                Ví Rủi Ro DB
              </button>
            </div>
          </div>

          {/* ── Search ── */}
          <div className="px-2.5 py-1.5 border-b border-[#232731]">
            <div className="relative">
              <input
                type="text"
                placeholder="Tìm ví (0x... hoặc nhãn)"
                value={searchWallet}
                onChange={(e) => setSearchWallet(e.target.value)}
                className="w-full bg-[#0D0F14] border border-[#232731] text-xs font-mono text-[#F0F3F6] px-2.5 py-1 pl-7 rounded-[3px] focus:border-[#6B7685] focus:outline-none placeholder:text-[#6B7685] transition-colors"
              />
              <Search className="absolute left-2 top-1.5 h-3 w-3 text-[#6B7685]" />
            </div>
          </div>

          {/* ── Wallet list ── */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 min-h-0">
            {loadingAccounts ? (
              <div className="text-center py-6 text-[#6B7685] text-xs font-mono">
                <RefreshCw className="h-4 w-4 mx-auto mb-1.5 animate-spin" />
                Querying wallet database…
              </div>
            ) : displayedAccounts.length === 0 ? (
              <div className="text-center py-6 text-[#6B7685] text-xs font-mono">
                No matching wallets found
              </div>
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
          </div>
        </aside>

        {/* ════════════════════════════════════════════════════════════════════════
            │ COL 2  —  Price Chart + Order Book / Market Depth
            ════════════════════════════════════════════════════════════════════════ */}
        <div className="lg:col-span-5 flex flex-col h-full min-h-0">

          {/* ── Price chart ── */}
          <section className="flex-1 flex flex-col min-h-0 bg-[#161922] border border-[#232731] rounded-[3px] overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#232731]">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[#F0F3F6] font-bold">
                  ETH / USDT
                </span>
                <span className="text-[9px] px-1.5 py-0.5 font-mono bg-[#6B7685]/5 text-[#6B7685] border border-[#6B7685]/20 rounded-[3px]">
                  SECURE
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Live / Demo indicator */}
                {isRealMarketData ? (
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono text-[#10B981] bg-[#10B981]/10 px-1.5 py-0.5 border border-[#10B981]/30 rounded-[3px]">
                    <Globe className="h-2.5 w-2.5" />
                    LIVE FEED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono text-[#6B7685] bg-[#6B7685]/5 px-1.5 py-0.5 border border-[#6B7685]/20 rounded-[3px]">
                    <Globe className="h-2.5 w-2.5" />
                    DEMO MODE
                  </span>
                )}

                {/* Price + trend */}
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-sm text-[#F0F3F6]">
                    ${currentPrice.toFixed(2)}
                  </span>
                  <span
                    className={cn(
                      "flex items-center gap-0.5 text-xs font-mono",
                      priceChange24h >= 0 ? "text-[#10B981]" : "text-[#FF3B00]"
                    )}
                  >
                    {priceChange24h >= 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {priceChange24h.toFixed(2)}%
                  </span>
                </div>

                {/* Timeframe buttons */}
                {(["1m", "5m", "15m", "1h"] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={cn(
                      "px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-[3px] transition-all",
                      timeframe === tf
                        ? "bg-[#F0F3F6]/5 text-[#F0F3F6] border border-[#F0F3F6]/20"
                        : "text-[#6B7685] hover:text-[#F0F3F6] hover:bg-[#F0F3F6]/3 border border-[#232731] hover:border-[#F0F3F6]/20"
                    )}
                  >
                    {tf.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {/* Chart area */}
            <div className="px-3 pt-2 pb-1 flex-1 min-h-0 flex flex-col">
              {!isMounted ? (
                <div className="flex-1 w-full min-h-[160px] flex items-center justify-center text-xs font-mono text-[#6B7685]">
                  <RefreshCw className="h-4 w-4 animate-spin mr-2" />
                  Loading chart...
                </div>
              ) : (
                <div className="flex-1 w-full min-h-[160px] relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={chartStroke} stopOpacity={0.16} />
                          <stop offset="100%" stopColor={chartStroke} stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="time"
                        tick={{ fill: C.textDim, fontSize: 10, fontFamily: "monospace" }}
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
                        tick={{ fill: C.textDim, fontSize: 10, fontFamily: "monospace" }}
                        axisLine={false}
                        tickLine={false}
                        width={55}
                        tickFormatter={(val: number) => `$${Number(val).toFixed(0)}`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: C.surface,
                          border: `1px solid ${C.border}`,
                          borderRadius: 3,
                          fontFamily: "monospace",
                          fontSize: 12,
                          color: C.text,
                        }}
                        formatter={(val: any) => [
                          `$${Number(val ?? 0).toFixed(2)}`,
                          "Price",
                        ]}
                        labelStyle={{ color: C.textDim, fontFamily: "monospace" }}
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

              {/* 24h stats */}
              <div className="grid grid-cols-4 gap-2 mt-1.5 text-[10px] font-mono shrink-0">
                <div>
                  H: <span className="text-[#F0F3F6] font-bold">${high24h.toFixed(1)}</span>
                </div>
                <div>
                  L: <span className="text-[#F0F3F6] font-bold">${low24h.toFixed(1)}</span>
                </div>
                <div>
                  Vol: <span className="text-[#F0F3F6] font-bold">{vol24h}</span>
                </div>
                <div className="text-right">
                  $<span className="text-[#F0F3F6] font-bold">{amountUsd}</span> ≈ {amount} ETH
                </div>
              </div>
            </div>
          </section>

          {/* ── Order book / Market trades tab bar ── */}
          <section className="h-[155px] min-h-0 bg-[#161922] border border-[#232731] border-t-0 rounded-b-[3px] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#232731]">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setCenterTab("orderbook")}
                  className={cn(
                    "px-2 py-1 text-[10px] font-mono font-bold uppercase rounded-[3px] transition-all",
                    centerTab === "orderbook"
                      ? "bg-[#F0F3F6]/5 text-[#F0F3F6] border border-[#F0F3F6]/20"
                      : "text-[#6B7685] hover:text-[#F0F3F6] border border-[#232731] hover:border-[#F0F3F6]/20"
                  )}
                >
                  Order Book
                </button>
                <button
                  type="button"
                  onClick={() => setCenterTab("trades")}
                  className={cn(
                    "px-2 py-1 text-[10px] font-mono font-bold uppercase rounded-[3px] transition-all",
                    centerTab === "trades"
                      ? "bg-[#F0F3F6]/5 text-[#F0F3F6] border border-[#F0F3F6]/20"
                      : "text-[#6B7685] hover:text-[#F0F3F6] border border-[#232731] hover:border-[#F0F3F6]/20"
                  )}
                >
                  Market Trades
                </button>
              </div>

              <span className="text-[10px] text-[#6B7685] font-mono flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#6B7685] animate-pulse" />
                STREAMING
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-2">
              {centerTab === "orderbook" ? (
                <div className="grid grid-cols-3 gap-[1px] text-xs font-mono">
                  {/* Asks (price decrease — light orange) */}
                  {orderBook.asks.map((ask) => (
                    <div
                      key={`ask-${ask.t}`}
                      className="flex items-center justify-between group"
                    >
                      <span
                        className="font-medium"
                        style={{ color: C.riskTextDim }}
                      >
                        ${ask.p.toFixed(2)}
                      </span>
                      <span className="text-[#6B7685]">
                        {ask.s.toFixed(2)} ETH
                      </span>
                      <div
                        className="h-2 rounded-[2px] transition-all group-hover:opacity-60"
                        style={{
                          width: `${Math.min(100, (ask.s / 18) * 100)}%`,
                          backgroundColor: C.riskBg,
                        }}
                      />
                    </div>
                  ))}

                  {/* Spread indicator */}
                  <div className="col-span-3 py-0.5 text-center text-[9px] text-[#4A5060]">
                    SPREAD ${" "}
                    {Math.max(0, (orderBook.asks[0]?.p ?? 0) - (orderBook.bids[0]?.p ?? 0)).toFixed(2)}
                  </div>

                  {/* Bids (price increase — emerald) */}
                  {orderBook.bids.map((bid) => (
                    <div
                      key={`bid-${bid.t}`}
                      className="flex items-center justify-between group"
                    >
                      <span className="font-medium text-[#6B7685]">
                        ${bid.p.toFixed(2)}
                      </span>
                      <span className="text-[#6B7685]">
                        {bid.s.toFixed(2)} ETH
                      </span>
                      <div
                        className="h-2 rounded-[2px] transition-all group-hover:opacity-60"
                        style={{
                          width: `${Math.min(100, (bid.s / 18) * 100)}%`,
                          backgroundColor: C.upBg,
                        }}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1">
                  {marketTrades.map((tr, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-1.5 text-xs font-mono"
                    >
                      <span className="text-[#6B7685] w-16">{tr.t}</span>
                      <span
                        className={cn(
                          "font-bold px-1",
                          tr.side === "BUY"
                            ? "text-[#6B7685]"
                            : "font-medium",
                        )}
                        style={
                          tr.side === "SELL" ? { color: C.riskTextDim } : undefined
                        }
                      >
                        {tr.side}
                      </span>
                      <span className="text-[#6B7685] text-right ml-auto">
                        ${tr.p.toFixed(2)}
                      </span>
                      <span className="text-[#6B7685] w-16 text-right">
                        {tr.amt.toFixed(2)} ETH
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ════════════════════════════════════════════════════════════════════════
            │ COL 3  —  AI Transaction Firewall / Pre-Flight Check
            ════════════════════════════════════════════════════════════════════════ */}
        <aside className="lg:col-span-4 flex flex-col h-full bg-[#161922] border border-[#232731] rounded-[3px] overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">

            {/* ── Sender Account ── */}
            <div>
              <label className="text-[10px] font-mono text-[#6B7685] uppercase tracking-wider mb-1.5 block">
                Sender Account
              </label>
              <div
                className={cn(
                  "border rounded-[3px] p-2.5 font-mono text-xs text-[#F0F3F6] flex items-center justify-between gap-2 break-all",
                  balance > 0
                    ? "border-[#6B7685]/20 bg-[#6B7685]/3"
                    : "border-[#232731]"
                )}
                title={fromAcc?.address || undefined}
              >
                <span className="truncate">
                  {fromAcc ? formatAddress(fromAcc.address) : "No wallet selected"}
                </span>

                <span
                  className={cn(
                    "text-[9px] font-mono font-bold px-1.5 py-0.5 border rounded-[3px]",
                    balance > 0
                      ? "text-[#6B7685] border-[#6B7685]/20"
                      : "text-[#6B7685] border-[#6B7685]/20"
                  )}
                >
                  {balance > 0 ? "AVAILABLE" : "INSUFFICIENT"}
                </span>
              </div>

              <div className="mt-1 text-[10px] text-[#6B7685] font-mono">
                Available: {fmtEth(balance)} ETH
                {" "}
                (~${(balance * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })})
              </div>
            </div>

            {/* ── Target Destination ── */}
            <div>
              <label className="text-[10px] font-mono text-[#6B7685] uppercase tracking-wider mb-1.5 block">
                Target Destination
              </label>

              {/* Risk badge for target */}
              {targetAddress && targetRiskInfo.score >= 60 && (
                <div className="mb-1.5">
                  <span className="text-[9px] font-mono px-1.5 py-0.5 text-[#FF3B00] bg-[#FF3B00]/10 border border-[#FF3B00]/30 rounded-[3px]">
                    {targetRiskInfo.label} • {targetRiskInfo.score.toFixed(0)}% RISK
                  </span>
                </div>
              )}

              {/* Risk target box — 100% Risk styling */}
              <div
                className={cn(
                  "border rounded-[3px] p-2.5 font-mono text-xs text-[#F0F3F6] break-all",
                  targetAddress && targetRiskInfo.score >= 70
                    ? "border-[#FF3B00] bg-[#FF3B00]/3"
                    : "border-[#232731]"
                )}
                title={targetAddress || undefined}
              >
                {targetAddress ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{targetAddress}</span>
                    {targetAddress && (
                      <button
                        type="button"
                        onClick={() =>
                          void navigator.clipboard.writeText(targetAddress)
                        }
                        className="p-0.5 text-[#6B7685] hover:text-[#F0F3F6] flex-shrink-0 border border-[#3A3F4B] hover:border-[#F0F3F6]/30 rounded"
                        title="Copy destination"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-[#6B7685]">No destination set</span>
                )}

                {targetAddress && (
                  <div className="text-[10px] text-[#6B7685] mt-1">
                    {targetRiskInfo.type} • Status: {targetRiskInfo.status}
                  </div>
                )}
              </div>

              {/* Custom address input */}
              <div className="mt-2">
                <input
                  type="text"
                  placeholder="Or enter destination address (0x...)"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="w-full bg-[#0D0F14] border border-[#232731] text-xs font-mono text-[#F0F3F6] px-3 py-1.5 rounded-[3px] focus:border-[#6B7685] focus:outline-none placeholder:text-[#6B7685] transition-colors"
                />
              </div>
            </div>

            {/* ── Transfer Payload ── */}
            <div>
              <label className="text-[10px] font-mono text-[#6B7685] uppercase tracking-wider mb-1.5 block">
                Transfer Payload
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-[#0D0F14] border border-[#232731] px-3 py-2 pr-12 text-sm font-mono text-[#F0F3F6] placeholder:text-[#6B7685] focus:border-[#6B7685] focus:outline-none rounded-[3px]"
                />
                <span className="absolute right-3 top-2.5 font-mono text-xs text-[#6B7685] font-bold">
                  ETH
                </span>
              </div>

              <div className="text-[10px] text-[#6B7685] font-mono mt-1">
                Max: {fmtEth(balance)} ETH
                {" "}
                ≈ ${(balance * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })}
              </div>

              {/* Quick % buttons */}
              <div className="grid grid-cols-4 gap-1.5 mt-1.5 font-mono">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() =>
                      setAmount(((balance * pct) / 100).toFixed(4))
                    }
                    className="bg-[#0D0F14] hover:bg-[#1A1E27] border border-[#232731] hover:border-[#F0F3F6]/20 py-1 text-[#6B7685] hover:text-[#F0F3F6] transition-colors rounded-[3px]"
                    disabled={!fromAcc}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* ── Pre-Flight Risk Score ── */}
            <div>
              <div className="text-[10px] font-mono text-[#6B7685] uppercase tracking-wider mb-1.5">
                AI Pre-Flight Risk Score
              </div>
              <div className="bg-[#0D0F14] border border-[#232731] p-3 space-y-2.5 rounded-[3px]">
                {/* Score row */}
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#6B7685] flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5" />
                    Target Risk Assessment
                  </span>
                  <span
                    className="font-bold"
                    style={{
                      color:
                        targetRiskInfo.score >= 70
                          ? C.risk
                          : targetRiskInfo.score >= 30
                          ? C.textDim
                          : C.up,
                    }}
                  >
                    {targetRiskInfo.score.toFixed(1)}% ─{" "}
                    {getRiskLevel(targetRiskInfo.score)}
                  </span>
                </div>

                {/* 3px precision bar */}
                <div className="relative h-[3px] w-full overflow-hidden">
                  <div className="absolute inset-0 h-full bg-[#090A0C] rounded-[2px]" />
                  <div
                    className="h-full transition-all duration-300 rounded-[2px]"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(3, targetRiskInfo.score)
                      )}%`,
                      backgroundColor: riskBarColor(targetRiskInfo.score),
                    }}
                  />
                </div>

                {/* Tick marks */}
                <div className="flex justify-between text-[8px] text-[#4A5060] font-mono">
                  <span>0 %</span>
                  <span>25 %</span>
                  <span>50 %</span>
                  <span>75 %</span>
                  <span>100 %</span>
                </div>

                {/* ML footer */}
                <div className="text-[9px] text-[#6B7685] font-mono flex items-center justify-between">
                  <span>ML Model: Active</span>
                  <span>Anti-Phishing: Engaged</span>
                </div>
              </div>
            </div>

            {/* ── Alert callout ── */}
            <div
              className={cn(
                "p-3 border rounded-[3px] text-[11px] font-mono flex items-start gap-2",
                targetRiskInfo.score >= 70
                  ? "border-[#FF3B00]/30 bg-[#FF3B00]/3 text-[#FF3B00]"
                  : "border-[#6B7685]/20 bg-[#6B7685]/3 text-[#6B7685]"
              )}
            >
              {targetRiskInfo.score >= 70 ? (
                <ShieldX className="h-4 w-4 flex-shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 mt-0.5" />
              )}
              <span>
                {targetRiskInfo.score >= 70
                  ? "MALICIOUS DESTINATION — AI Sentinel will intercept this transfer. Destination flagged as high-risk wallet."
                  : "Destination verified — Transfer approved by AI Sentinel. No risk patterns detected."}
              </span>
            </div>

            {/* ── Execute button ── */}
            <div className="pt-1">
              <button
                type="button"
                onClick={handleTransfer}
                disabled={
                  submitting || !activeFrom || !targetAddress || balance <= 0
                }
                className={cn(
                  "w-full py-3 px-4 font-mono font-bold text-xs tracking-wider transition-all flex items-center justify-center gap-2 border",
                  targetRiskInfo.score >= 70
                    ? "border-[#FF3B00] text-[#FF3B00] hover:bg-[#FF3B00]/3"
                    : "border-[#6B7685] text-[#6B7685] hover:bg-[#6B7685]/3",
                  submitting && "cursor-wait opacity-50"
                )}
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>AI SENTINEL SCANNING…</span>
                  </>
                ) : targetRiskInfo.score >= 70 ? (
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
              </button>
            </div>

            {/* ── Execution result ── */}
            {result && (
              <div
                className={cn(
                  "p-3.5 border font-mono text-xs space-y-2.5 rounded-[3px]",
                  result.allowed
                    ? "border-[#6B7685]/30 bg-[#6B7685]/3"
                    : "border-[#FF3B00]/30 bg-[#FF3B00]/3"
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {result.allowed ? (
                      <CheckCircle2 className="h-4 w-4 text-[#6B7685]" />
                    ) : (
                      <ShieldX className="h-4 w-4 text-[#FF3B00]" />
                    )}
                    <span className="font-bold text-sm text-[#F0F3F6]">
                      {result.allowed
                        ? "TRANSACTION APPROVED"
                        : "TRANSACTION INTERCEPTED"}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "px-2 py-0.5 text-[10px] font-bold uppercase",
                      result.allowed
                        ? "text-[#6B7685] border border-[#6B7685]/20"
                        : "text-[#FF3B00] border border-[#FF3B00]/20"
                    )}
                  >
                    {result.risk_level || "RISK EVALUATED"}
                  </span>
                </div>

                <p className="text-xs text-[#6B7685]">{result.message}</p>

                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-[#232731]">
                  <div>
                    <span className="text-[#6B7685] block">Risk Score</span>
                    <span className="font-bold text-[#F0F3F6]">
                      {result.risk_score?.toFixed(1) ?? "N/A"}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7685] block">New Balance</span>
                    <span
                      className={cn(
                        "font-bold",
                        result.allowed ? "text-[#6B7685]" : "text-[#F0F3F6]"
                      )}
                    >
                      {result.sender_balance_eth?.toFixed(4) ?? balance} ETH
                    </span>
                  </div>
                  {result.tx_hash && (
                    <div className="col-span-2 truncate">
                      <span className="text-[#6B7685]">Tx Hash:</span>{" "}
                      <span className="text-[#6B7685] font-mono">
                        {formatAddress(result.tx_hash, 8)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ── Transaction History ── */}
          <div className="h-[160px] min-h-0 border-t border-[#232731] p-2.5 overflow-hidden flex flex-col">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#6B7685]">
                <Clock className="h-3.5 w-3.5" />
                Transaction History
              </div>
              {fromAcc && (
                <span className="text-[10px] font-mono text-[#6B7685] truncate max-w-[180px]">
                  {formatAddress(fromAcc.address)}
                </span>
              )}
            </div>

            {history.length === 0 ? (
              <div className="text-[10px] text-[#6B7685] font-mono text-center py-2">
                No transactions recorded for this wallet.
              </div>
            ) : (
              <div className="overflow-y-auto min-h-0 flex-1 font-mono text-xs">
                <table className="w-full">
                  <thead className="sticky top-0 bg-[#161922]">
                    <tr className="border-b border-[#232731] text-[9px] text-[#6B7685] uppercase tracking-wider">
                      <th className="pb-1.5 pt-0.5 text-left">Time</th>
                      <th className="pb-1.5 pt-0.5 text-center">Direction</th>
                      <th className="pb-1.5 pt-0.5 text-left">Counterparty</th>
                      <th className="pb-1.5 pt-0.5 text-right">Amount</th>
                      <th className="pb-1.5 pt-0.5 text-center">AI Status</th>
                      <th className="pb-1.5 pt-0.5 text-left">Detection</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((tx) => (
                      <tr
                        key={tx.tx_hash}
                        className="border-b border-[#232731]/30 hover:bg-[#F0F3F6]/2"
                      >
                        <td className="py-1.5 text-[10px] text-[#6B7685] truncate">
                          {fmtTime(tx.timestamp)}
                        </td>
                        <td className="py-1.5 text-center">
                          <span
                            className={cn(
                              "px-1.5 py-0.5 text-[9px] font-mono border rounded-[3px]",
                              tx.direction === "sent"
                                ? "text-[#FF3B00] border-[#FF3B00]/20"
                                : "text-[#6B7685] border-[#6B7685]/20"
                            )}
                          >
                            {tx.direction === "sent" ? "SENT" : "RECEIVED"}
                          </span>
                        </td>
                        <td className="py-1.5 text-[10px] text-[#6B7685] max-w-[140px] truncate font-mono">
                          {formatAddress(tx.counterparty)}
                          {tx.counterparty_label && (
                            <span className="ml-1 opacity-60">
                              ({tx.counterparty_label})
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 text-right font-mono text-xs text-[#F0F3F6]">
                          {tx.value_eth?.toFixed(4) || "0.0000"}
                        </td>
                        <td className="py-1.5 text-center">
                          <span
                            className={cn(
                              "px-1.5 py-0.5 text-[9px] font-mono border rounded-[3px]",
                              tx.is_flagged
                                ? "text-[#FF3B00] border-[#FF3B00]/20"
                                : "text-[#6B7685] border-[#6B7685]/20"
                            )}
                          >
                            {tx.is_flagged ? "FLAGGED" : "SAFE"}
                          </span>
                        </td>
                        <td className="py-1.5 text-[10px] text-[#6B7685] max-w-[180px] truncate">
                          {tx.flag_reason || "No anomalies detected"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
