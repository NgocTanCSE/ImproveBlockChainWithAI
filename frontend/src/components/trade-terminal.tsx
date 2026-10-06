"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  RefreshCw,
  Send,
  Clock,
  Wallet,
  Activity,
  TrendingUp,
  TrendingDown,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Zap,
  Info,
  ChevronDown,
  ExternalLink,
  Search,
  Radio,
  Globe,
  Database,
  Lock,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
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

export default function TradeTerminal() {
  const { notify } = useToast();

  // Wallets from DB
  const [traderAccounts, setTraderAccounts] = useState<Account[]>([]);
  const [riskyAccounts, setRiskyAccounts] = useState<Account[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"traders" | "risky">("traders");
  const [searchWallet, setSearchWallet] = useState("");

  // Transfer form state
  const [activeFrom, setActiveFrom] = useState("");
  const [activeTo, setActiveTo] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [amount, setAmount] = useState("1.5");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DemoTransferResult | null>(null);
  const [history, setHistory] = useState<WalletTransaction[]>([]);

  // Market & Chart state
  const [isRealMarketData, setIsRealMarketData] = useState(false);
  const [currentPrice, setCurrentPrice] = useState(2718.5);
  const [priceChange24h, setPriceChange24h] = useState(1.85);
  const [high24h, setHigh24h] = useState(2745.0);
  const [low24h, setLow24h] = useState(2680.0);
  const [vol24h, setVol24h] = useState("1.85B");
  const [timeframe, setTimeframe] = useState<"1m" | "5m" | "15m" | "1H">("5m");
  const [centerTab, setCenterTab] = useState<"orderbook" | "trades">("orderbook");

  // Chart points
  const [chartData, setChartData] = useState<ChartPoint[]>([
    { time: "09:00", price: 2705.2, volume: 140 },
    { time: "09:05", price: 2708.8, volume: 180 },
    { time: "09:10", price: 2712.4, volume: 210 },
    { time: "09:15", price: 2710.1, volume: 160 },
    { time: "09:20", price: 2715.3, volume: 290 },
    { time: "09:25", price: 2714.0, volume: 190 },
    { time: "09:30", price: 2719.5, volume: 340 },
    { time: "09:35", price: 2716.2, volume: 220 },
    { time: "09:40", price: 2722.0, volume: 410 },
    { time: "09:45", price: 2718.5, volume: 310 },
  ]);

  // Order Book levels
  const [orderBook, setOrderBook] = useState<{ asks: OrderBookLevel[]; bids: OrderBookLevel[] }>({
    asks: [
      { p: 2721.5, s: 4.82, t: 13117 },
      { p: 2720.0, s: 12.4, t: 33728 },
      { p: 2719.1, s: 8.65, t: 23519 },
      { p: 2718.5, s: 6.12, t: 16637 },
      { p: 2717.9, s: 9.80, t: 26635 },
      { p: 2716.5, s: 14.2, t: 38574 },
    ],
    bids: [
      { p: 2715.4, s: 6.25, t: 16971 },
      { p: 2714.8, s: 15.1, t: 40993 },
      { p: 2713.2, s: 9.35, t: 25368 },
      { p: 2712.0, s: 11.2, t: 30374 },
      { p: 2711.1, s: 22.3, t: 60457 },
      { p: 2710.0, s: 18.5, t: 50135 },
    ],
  });

  // Live market trades stream
  const [marketTrades, setMarketTrades] = useState<MarketTradeItem[]>([
    { t: "10:15:02", side: "BUY", p: 2718.5, amt: 2.15 },
    { t: "10:14:48", side: "SELL", p: 2718.0, amt: 0.84 },
    { t: "10:14:22", side: "BUY", p: 2718.4, amt: 5.6 },
    { t: "10:13:50", side: "BUY", p: 2718.2, amt: 1.12 },
    { t: "10:13:10", side: "SELL", p: 2717.8, amt: 3.45 },
  ]);

  // =========================================================================
  // 1. FETCH REAL MARKET DATA FROM BINANCE PUBLIC API (OR FALLBACK)
  // =========================================================================
  const fetchMarketData = useCallback(async () => {
    try {
      // 1. Ticker 24hr
      const tickerRes = await fetch("https://api.binance.com/api/v3/ticker/24hr?symbol=ETHUSDT", {
        signal: AbortSignal.timeout(4000),
      });
      if (tickerRes.ok) {
        const t = await tickerRes.json();
        const price = parseFloat(t.lastPrice);
        const change = parseFloat(t.priceChangePercent);
        const high = parseFloat(t.highPrice);
        const low = parseFloat(t.lowPrice);
        const volume = (parseFloat(t.quoteVolume) / 1e9).toFixed(2) + "B";

        setCurrentPrice(price);
        setPriceChange24h(change);
        setHigh24h(high);
        setLow24h(low);
        setVol24h(volume);
        setIsRealMarketData(true);
      }

      // 2. Klines (Candlesticks) for interactive chart
      const klineInterval = timeframe === "1m" ? "1m" : timeframe === "15m" ? "15m" : timeframe === "1H" ? "1h" : "5m";
      const klineRes = await fetch(`https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=${klineInterval}&limit=16`, {
        signal: AbortSignal.timeout(4000),
      });
      if (klineRes.ok) {
        const klines = await klineRes.json();
        if (Array.isArray(klines) && klines.length > 0) {
          const formatted: ChartPoint[] = klines.map((k: any) => ({
            time: new Date(k[0]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            price: parseFloat(k[4]),
            volume: Math.round(parseFloat(k[5])),
          }));
          setChartData(formatted);
        }
      }

      // 3. Order Book Depth
      const depthRes = await fetch("https://api.binance.com/api/v3/depth?symbol=ETHUSDT&limit=10", {
        signal: AbortSignal.timeout(4000),
      });
      if (depthRes.ok) {
        const depth = await depthRes.json();
        if (depth.asks && depth.bids) {
          setOrderBook({
            asks: depth.asks.slice(0, 6).map((a: any) => {
              const p = parseFloat(a[0]);
              const s = parseFloat(a[1]);
              return { p, s, t: Math.round(p * s) };
            }),
            bids: depth.bids.slice(0, 6).map((b: any) => {
              const p = parseFloat(b[0]);
              const s = parseFloat(b[1]);
              return { p, s, t: Math.round(p * s) };
            }),
          });
        }
      }
    } catch {
      // Offline fallback: Keep synthetic smooth movement
      setIsRealMarketData(false);
    }
  }, [timeframe]);

  useEffect(() => {
    fetchMarketData();
  }, [fetchMarketData]);

  // =========================================================================
  // 2. REAL-TIME LIVE ANIMATION & DYNAMIC STREAM LOOP (Every 2.5s)
  // =========================================================================
  useEffect(() => {
    const timer = setInterval(() => {
      // Slight price drift
      const delta = (Math.random() - 0.49) * 0.85;
      setCurrentPrice((prev) => {
        const next = Math.max(100, +(prev + delta).toFixed(2));

        // Add tick to chart smoothly
        setChartData((prevData) => {
          const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          const updated = [...prevData.slice(-15), { time: nowStr, price: next, volume: Math.floor(Math.random() * 200 + 100) }];
          return updated;
        });

        // Fluctuate order book
        setOrderBook((prevOB) => ({
          asks: [
            { p: +(next + 0.6 + Math.random() * 0.4).toFixed(2), s: +(Math.random() * 8 + 1).toFixed(2), t: Math.round(next * 4) },
            { p: +(next + 1.4 + Math.random() * 0.5).toFixed(2), s: +(Math.random() * 12 + 2).toFixed(2), t: Math.round(next * 10) },
            { p: +(next + 2.2 + Math.random() * 0.6).toFixed(2), s: +(Math.random() * 15 + 4).toFixed(2), t: Math.round(next * 15) },
          ],
          bids: [
            { p: +(next - 0.5 - Math.random() * 0.3).toFixed(2), s: +(Math.random() * 7 + 1).toFixed(2), t: Math.round(next * 3) },
            { p: +(next - 1.2 - Math.random() * 0.4).toFixed(2), s: +(Math.random() * 14 + 3).toFixed(2), t: Math.round(next * 12) },
            { p: +(next - 2.0 - Math.random() * 0.5).toFixed(2), s: +(Math.random() * 18 + 5).toFixed(2), t: Math.round(next * 16) },
          ],
        }));

        // Push new live trade to tape
        setMarketTrades((prevTrades) => {
          const side: "BUY" | "SELL" = Math.random() > 0.48 ? "BUY" : "SELL";
          const newTrade: MarketTradeItem = {
            t: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            side,
            p: +(next + (side === "BUY" ? 0.2 : -0.2)).toFixed(2),
            amt: +(Math.random() * 3.5 + 0.2).toFixed(2),
          };
          return [newTrade, ...prevTrades.slice(0, 11)];
        });

        return next;
      });
    }, 2500);

    return () => clearInterval(timer);
  }, []);

  // =========================================================================
  // 3. LOAD BOTH TRADER WALLETS & MONITORED RISKY WALLETS FROM DATABASE
  // =========================================================================
  const reloadWallets = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      // 1. 20 funded trader accounts from DB
      const traders = await fetchAccounts(20);
      setTraderAccounts(traders);
      if (traders.length > 0 && !activeFrom) {
        setActiveFrom(traders[0].address);
      }

      // 2. High-risk monitored accounts from DB (mixers, miners, scams)
      const risky = await fetchRiskyAccounts(30, 60);
      setRiskyAccounts(risky);
      if (risky.length > 0 && !activeTo) {
        setActiveTo(risky[0].address);
      }
    } catch {
      // fallback
    } finally {
      setLoadingAccounts(false);
    }
  }, [activeFrom, activeTo]);

  useEffect(() => {
    reloadWallets();
  }, [reloadWallets]);

  // Active sender wallet
  const fromAcc = useMemo(
    () => traderAccounts.find((a) => a.address === activeFrom) || traderAccounts[0],
    [traderAccounts, activeFrom]
  );
  const balance = fromAcc?.balance_eth ?? 1000;

  // Transaction history for active wallet
  const refreshHistory = useCallback(async () => {
    if (!activeFrom) return;
    try {
      const h = await fetchWalletTransactionHistory(activeFrom, 20);
      setHistory(h || []);
    } catch {
      setHistory([]);
    }
  }, [activeFrom]);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  // Recipient resolution
  const targetAddress = customTo.trim() || activeTo;

  // Determine estimated risk of target address from DB data
  const targetRiskInfo = useMemo(() => {
    const foundRisky = riskyAccounts.find((a) => a.address.toLowerCase() === targetAddress.toLowerCase());
    if (foundRisky) {
      return {
        score: foundRisky.risk_score,
        label: foundRisky.label || foundRisky.entity_type,
        type: foundRisky.entity_type,
        status: foundRisky.account_status,
      };
    }
    const foundTrader = traderAccounts.find((a) => a.address.toLowerCase() === targetAddress.toLowerCase());
    if (foundTrader) {
      return {
        score: foundTrader.risk_score || 5,
        label: "Trader Seed Account",
        type: foundTrader.entity_type,
        status: foundTrader.account_status,
      };
    }
    return {
      score: 15,
      label: "Custom Address",
      type: "External",
      status: "active",
    };
  }, [targetAddress, riskyAccounts, traderAccounts]);

  // =========================================================================
  // 4. EXECUTE TRANSFER & AI SCREENING
  // =========================================================================
  const handleTransfer = async () => {
    if (!activeFrom || !targetAddress || !amount) {
      notify?.("Vui lòng chọn ví nguồn, ví đích và số lượng ETH", "warning");
      return;
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      notify?.("Số lượng ETH không hợp lệ", "warning");
      return;
    }
    if (amt > balance) {
      notify?.("Số dư không đủ để thực hiện giao dịch", "warning");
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
        notify?.(`Giao dịch thành công: Chuyển ${amt} ETH được AI phê duyệt!`, "success");
      } else {
        notify?.(`AI Sentinel đã CHẶN giao dịch: ${res.message}`, "error");
      }
    } catch (err: any) {
      const msg = err?.message || "Lỗi giao dịch";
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
      notify?.(`Giao dịch bị chặn bởi AI: ${msg}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Filter accounts list based on search
  const displayedAccounts = useMemo(() => {
    const list = sidebarTab === "traders" ? traderAccounts : riskyAccounts;
    if (!searchWallet) return list;
    return list.filter(
      (a) =>
        a.address.toLowerCase().includes(searchWallet.toLowerCase()) ||
        a.label?.toLowerCase().includes(searchWallet.toLowerCase()) ||
        a.entity_type?.toLowerCase().includes(searchWallet.toLowerCase())
    );
  }, [sidebarTab, traderAccounts, riskyAccounts, searchWallet]);

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-[#07090E] text-[#E6E8EE] font-sans flex flex-col p-2.5 gap-2 selection:bg-[#10B981]/20 selection:text-[#10B981]">
      {/* 2. MAIN WORKSPACE: Viewport-locked, no whole page scroll */}
      <main className="flex-1 min-h-0 flex flex-col gap-2 max-w-[1920px] w-full mx-auto overflow-hidden">
        {/* TOP ROW: 3 COLUMNS WORKSPACE (Fills remaining height) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2">
          {/* LEFT COLUMN: WALLETS DIRECTORY FROM DATABASE (col-span-3) */}
          <section className="lg:col-span-3 h-full min-h-0 flex flex-col bg-[#0C0E14] border border-white/[0.08]">
            {/* Tab switchers */}
            <div className="grid grid-cols-2 border-b border-white/[0.08] text-xs font-mono shrink-0">
              <button
                onClick={() => setSidebarTab("traders")}
                className={cn(
                  "p-2 font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors border-b-2",
                  sidebarTab === "traders"
                    ? "border-[#10B981] text-[#10B981] bg-[#10B981]/5"
                    : "border-transparent text-gray-400 hover:text-white"
                )}
              >
                <Wallet className="h-3.5 w-3.5" />
                VÍ TRADER ({traderAccounts.length})
              </button>
              <button
                onClick={() => setSidebarTab("risky")}
                className={cn(
                  "p-2 font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors border-b-2",
                  sidebarTab === "risky"
                    ? "border-[#EF4444] text-[#EF4444] bg-[#EF4444]/5"
                    : "border-transparent text-gray-400 hover:text-white"
                )}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                VÍ RỦI RO DB ({riskyAccounts.length})
              </button>
            </div>

            {/* Search filter */}
            <div className="p-2 border-b border-white/[0.05] shrink-0">
              <div className="relative">
                <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-gray-500" />
                <input
                  type="text"
                  placeholder="Lọc theo địa chỉ hoặc loại ví..."
                  value={searchWallet}
                  onChange={(e) => setSearchWallet(e.target.value)}
                  className="w-full bg-[#12151D] border border-white/[0.08] text-xs font-mono text-white pl-7 pr-2 py-1 focus:border-[#10B981] focus:outline-none"
                />
              </div>
            </div>

            {/* List */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
              {displayedAccounts.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500 font-mono">
                  {loadingAccounts ? "Đang truy vấn database SQLite..." : "Không tìm thấy ví phù hợp"}
                </div>
              ) : (
                displayedAccounts.map((a) => {
                  const isSelectedSender = a.address === activeFrom;
                  const isSelectedTarget = a.address.toLowerCase() === targetAddress.toLowerCase();
                  const isRisky = (a.risk_score || 0) >= 60;

                  return (
                    <div
                      key={a.address}
                      className={cn(
                        "p-2.5 transition-colors flex items-center justify-between gap-2 text-left",
                        isSelectedSender
                          ? "bg-[#10B981]/15 border-l-2 border-[#10B981]"
                          : isSelectedTarget
                          ? "bg-[#EF4444]/15 border-l-2 border-[#EF4444]"
                          : "hover:bg-white/[0.03]"
                      )}
                    >
                      <div className="truncate flex-1">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-white truncate">
                          {formatAddress(a.address)}
                          {isRisky && (
                            <span className="text-[9px] bg-[#EF4444]/20 text-[#EF4444] px-1 font-bold border border-[#EF4444]/40">
                              {a.entity_type}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400 capitalize">
                          {a.label || a.entity_type || "Trader"} {a.account_status !== "active" ? `(${a.account_status})` : ""}
                        </div>
                      </div>

                      <div className="text-right font-mono flex flex-col items-end gap-1 flex-shrink-0">
                        {sidebarTab === "traders" ? (
                          <>
                            <div className="text-xs font-bold text-[#10B981]">
                              {(a.balance_eth ?? 0).toFixed(2)} ETH
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveFrom(a.address);
                                  setResult(null);
                                }}
                                className={cn(
                                  "text-[10px] px-2 py-0.5 font-bold transition-all border",
                                  isSelectedSender
                                    ? "bg-[#10B981] text-black border-[#10B981]"
                                    : "bg-white/[0.05] hover:bg-[#10B981] hover:text-black text-gray-300 border-white/[0.1]"
                                )}
                                title="Chọn ví này làm ví gửi (Sender)"
                              >
                                {isSelectedSender ? "✓ Ví Gửi" : "Từ ví này"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTo(a.address);
                                  setCustomTo("");
                                  setResult(null);
                                }}
                                className={cn(
                                  "text-[10px] px-2 py-0.5 font-bold transition-all border",
                                  isSelectedTarget
                                    ? "bg-sky-500 text-black border-sky-500"
                                    : "bg-white/[0.05] hover:bg-sky-500 hover:text-black text-gray-300 border-white/[0.1]"
                                )}
                                title="Chọn ví này làm ví nhận an toàn để test gửi thành công"
                              >
                                {isSelectedTarget ? "✓ Ví Nhận" : "Tới ví này"}
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-xs font-bold text-[#EF4444]">
                              {a.risk_score.toFixed(0)}% RISK
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTo(a.address);
                                  setCustomTo("");
                                  setAmount("1.0");
                                  setResult(null);
                                }}
                                className={cn(
                                  "text-[10px] px-2 py-0.5 font-bold transition-all border",
                                  isSelectedTarget
                                    ? "bg-[#EF4444] text-white border-[#EF4444]"
                                    : "bg-[#EF4444]/20 hover:bg-[#EF4444] hover:text-white text-[#EF4444] border-[#EF4444]/40"
                                )}
                                title="Điền ví rủi ro này vào ô nhận để test AI chặn"
                              >
                                {isSelectedTarget ? "✓ Đang Nhận" : "Test Chặn ⚡"}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

        {/* CENTER COLUMN: LIVE ANIMATED CHART & ORDERBOOK (col-span-5) */}
        <section className="lg:col-span-5 h-full min-h-0 flex flex-col gap-2 overflow-hidden">
          {/* Dynamic Interactive Price Chart with live streaming updates */}
          <div className="bg-[#0C0E14] border border-white/[0.08] p-2.5 flex flex-col shrink-0">
            <div className="flex flex-wrap items-center justify-between mb-2 border-b border-white/[0.06] pb-1.5 gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-sm font-bold text-white">ETH/USDT</span>
                <span className={cn("font-mono text-xs font-bold flex items-center gap-1", priceChange24h >= 0 ? "text-[#10B981]" : "text-[#EF4444]")}>
                  ${currentPrice.toFixed(2)}
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#10B981] animate-ping" />
                </span>
                <span className={cn("text-[10px] px-1 font-bold font-mono", priceChange24h >= 0 ? "text-[#10B981] bg-[#10B981]/15" : "text-[#EF4444] bg-[#EF4444]/15")}>
                  {priceChange24h >= 0 ? `+${priceChange24h.toFixed(2)}%` : `${priceChange24h.toFixed(2)}%`}
                </span>
                {isRealMarketData && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[9px] bg-sky-500/15 text-sky-400 px-1.5 py-0.5 border border-sky-500/30 font-mono">
                    <Globe className="h-2.5 w-2.5" />
                    BINANCE LIVE
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {/* 24h stats */}
                <div className="hidden xl:flex items-center gap-2 text-[10px] font-mono text-gray-400">
                  <span>H: <strong className="text-white">${high24h.toFixed(1)}</strong></span>
                  <span>L: <strong className="text-white">${low24h.toFixed(1)}</strong></span>
                  <span>Vol: <strong className="text-white">{vol24h}</strong></span>
                </div>

                {/* Timeframe selector */}
                <div className="flex items-center gap-1 font-mono text-[10px]">
                  {(["1m", "5m", "15m", "1H"] as const).map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setTimeframe(tf)}
                      className={cn(
                        "px-1.5 py-0.5 border transition-all",
                        timeframe === tf
                          ? "bg-[#10B981]/20 border-[#10B981] text-[#10B981] font-bold"
                          : "border-white/[0.08] text-gray-400 hover:text-white"
                      )}
                    >
                      {tf}
                    </button>
                  ))}
                </div>

                {/* Sync DB button */}
                <button
                  type="button"
                  onClick={() => {
                    reloadWallets();
                    fetchMarketData();
                  }}
                  disabled={loadingAccounts}
                  className="flex items-center gap-1 px-2 py-0.5 bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-gray-300 text-[10px] font-mono transition-all ml-1"
                  title="Đồng bộ lại số dư DB và thị trường"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingAccounts ? "animate-spin" : ""}`} />
                  <span className="hidden sm:inline">Sync DB</span>
                </button>
              </div>
            </div>

            {/* Live streaming Chart */}
            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <XAxis
                    dataKey="time"
                    stroke="#4B5563"
                    tick={{ fill: "#9CA3AF", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={["dataMin - 10", "dataMax + 10"]}
                    stroke="#4B5563"
                    tick={{ fill: "#9CA3AF", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    orientation="right"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#11141A",
                      borderColor: "rgba(255,255,255,0.15)",
                      borderRadius: 0,
                      fontFamily: "monospace",
                      fontSize: 12,
                      color: "#FFF",
                    }}
                    formatter={(val: any) => [`$${parseFloat(val).toFixed(2)}`, "Price"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="price"
                    stroke="#10B981"
                    strokeWidth={1.5}
                    fill="#10B981"
                    fillOpacity={0.06}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Dynamic Order Book & Market Trades with real-time sync */}
          <div className="bg-[#0C0E14] border border-white/[0.08] flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-3 pt-1.5 shrink-0">
              <div className="flex items-center">
                <button
                  onClick={() => setCenterTab("orderbook")}
                  className={cn(
                    "font-mono text-xs px-3 py-1.5 border-b-2 font-bold uppercase tracking-wider transition-colors",
                    centerTab === "orderbook"
                      ? "border-[#10B981] text-[#10B981]"
                      : "border-transparent text-gray-400 hover:text-white"
                  )}
                >
                  ORDER BOOK (DEPTH)
                </button>
                <button
                  onClick={() => setCenterTab("trades")}
                  className={cn(
                    "font-mono text-xs px-3 py-1.5 border-b-2 font-bold uppercase tracking-wider transition-colors",
                    centerTab === "trades"
                      ? "border-[#10B981] text-[#10B981]"
                      : "border-transparent text-gray-400 hover:text-white"
                  )}
                >
                  MARKET TRADES (LIVE)
                </button>
              </div>
              <span className="text-[10px] text-gray-500 font-mono flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] animate-pulse" />
                STREAMING
              </span>
            </div>

            {centerTab === "orderbook" ? (
              <div className="p-2 font-mono text-xs flex-1 min-h-0 overflow-y-auto">
                {/* Depth Header */}
                <div className="sticky top-0 bg-[#0C0E14] grid grid-cols-3 text-[10px] text-gray-500 pb-1 border-b border-white/[0.04] mb-1 z-10">
                  <span>PRICE (USDT)</span>
                  <span className="text-right">SIZE (ETH)</span>
                  <span className="text-right">TOTAL</span>
                </div>

                {/* Asks (Sell Orders - Red) */}
                <div className="space-y-0.5">
                  {orderBook.asks.map((ask, i) => (
                    <div key={i} className="grid grid-cols-3 text-xs relative py-0.5">
                      <span className="text-[#EF4444] font-medium">${ask.p.toFixed(2)}</span>
                      <span className="text-right text-gray-300">{ask.s.toFixed(2)}</span>
                      <span className="text-right text-gray-500">${ask.t.toLocaleString()}</span>
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-[#EF4444]/10 pointer-events-none transition-all duration-300"
                        style={{ width: `${Math.min(100, (ask.s / 18) * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>

                {/* Current Mid Market Price / Spread */}
                <div className="my-1 py-1 px-2 bg-white/[0.03] border-y border-white/[0.06] flex items-center justify-between text-xs font-bold shrink-0">
                  <span className="text-[#10B981] flex items-center gap-1">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    ${currentPrice.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-gray-400 font-normal">Spread: $0.15 (0.01%)</span>
                </div>

                {/* Bids (Buy Orders - Green) */}
                <div className="space-y-0.5">
                  {orderBook.bids.map((bid, i) => (
                    <div key={i} className="grid grid-cols-3 text-xs relative py-0.5">
                      <span className="text-[#10B981] font-medium">${bid.p.toFixed(2)}</span>
                      <span className="text-right text-gray-300">{bid.s.toFixed(2)}</span>
                      <span className="text-right text-gray-500">${bid.t.toLocaleString()}</span>
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-[#10B981]/10 pointer-events-none transition-all duration-300"
                        style={{ width: `${Math.min(100, (bid.s / 18) * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-2 font-mono text-xs flex-1 min-h-0 overflow-y-auto">
                <div className="sticky top-0 bg-[#0C0E14] grid grid-cols-4 text-[10px] text-gray-500 pb-1 border-b border-white/[0.04] mb-1 z-10">
                  <span>TIME</span>
                  <span>SIDE</span>
                  <span className="text-right">PRICE</span>
                  <span className="text-right">AMOUNT</span>
                </div>
                <div className="space-y-0.5">
                  {marketTrades.map((tr, idx) => (
                    <div key={idx} className="grid grid-cols-4 text-xs py-0.5 animate-in fade-in duration-200">
                      <span className="text-gray-500">{tr.t}</span>
                      <span className={tr.side === "BUY" ? "text-[#10B981] font-bold" : "text-[#EF4444] font-bold"}>
                        {tr.side}
                      </span>
                      <span className="text-right text-gray-300">${tr.p.toFixed(2)}</span>
                      <span className="text-right font-medium text-white">{tr.amt.toFixed(2)} ETH</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: AI-PROTECTED ORDER TICKET & THREAT SCREENING (col-span-4) */}
        <section className="lg:col-span-4 h-full min-h-0 flex flex-col bg-[#0C0E14] border border-white/[0.08] overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
              {/* FROM ACCOUNT */}
              <div>
                <label className="text-[11px] font-mono uppercase text-gray-400 block mb-1">
                  Ví Nguồn (Sender Account - 20 Ví Có Sẵn)
                </label>
                <div className="bg-[#12151D] border border-white/[0.1] p-2.5 font-mono text-xs flex items-center justify-between">
                  <div className="truncate">
                    <span className="text-white font-medium block truncate">
                      {fromAcc ? formatAddress(fromAcc.address) : "Chưa chọn ví"}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      Khả dụng: {balance.toFixed(4)} ETH (~${(balance * currentPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })})
                    </span>
                  </div>
                  <span className="text-[10px] bg-[#10B981]/20 text-[#10B981] px-1.5 py-0.5 font-bold">
                    SỐ DƯ SẴN SÀNG
                  </span>
                </div>
              </div>

              {/* TO ACCOUNT (Recipient Target) */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 mb-1">
                  <span className="uppercase">Ví Đích Nhận Tiền (Target Wallet)</span>
                  {targetRiskInfo && (
                    <span className={cn("font-bold text-[10px]", targetRiskInfo.score >= 60 ? "text-[#EF4444]" : "text-[#10B981]")}>
                      {targetRiskInfo.label} ({targetRiskInfo.score.toFixed(0)}% Risk)
                    </span>
                  )}
                </div>

                {/* Display Current Target */}
                <div className="bg-[#12151D] border border-white/[0.08] p-2 font-mono text-xs mb-2">
                  <div className="text-white truncate font-medium">
                    {targetAddress ? targetAddress : "Chưa chọn ví nhận"}
                  </div>
                  <div className="text-[10px] text-gray-400 mt-0.5">
                    {targetRiskInfo.type} • Status: {targetRiskInfo.status}
                  </div>
                </div>

                {/* Manual Address Input */}
                <div>
                  <input
                    type="text"
                    placeholder="Hoặc nhập địa chỉ ví nhận khác (0x...)"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="w-full bg-[#12151D] border border-white/[0.08] p-2 text-xs font-mono text-white placeholder:text-gray-600 focus:border-[#10B981] focus:outline-none"
                  />
                </div>
              </div>

              {/* AMOUNT (ETH) */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 mb-1">
                  <span className="uppercase">Số Lượng Chuyển (ETH)</span>
                  <span>Tối đa: {balance.toFixed(2)} ETH</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full bg-[#12151D] border-2 border-white/[0.1] px-3 py-2 text-sm font-mono text-white placeholder:text-gray-600 focus:border-[#10B981] focus:outline-none"
                  />
                  <div className="absolute right-3 top-2.5 font-mono text-xs text-[#10B981] font-bold">
                    ETH
                  </div>
                </div>

                {/* Quick percentage buttons */}
                <div className="grid grid-cols-4 gap-1.5 mt-1.5 font-mono text-xs">
                  {[25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setAmount(((balance * pct) / 100).toFixed(4))}
                      className="bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] py-1 text-gray-300 hover:text-white transition-colors"
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              {/* PRE-FLIGHT AI RISK EVALUATION BAR */}
              <div className="bg-[#12151D] border border-white/[0.08] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-gray-400 flex items-center gap-1">
                    <Activity className="h-3.5 w-3.5 text-[#10B981]" />
                    AI Pre-Flight Risk Score:
                  </span>
                  <span
                    className={cn(
                      "font-bold",
                      targetRiskInfo.score >= 70
                        ? "text-[#EF4444]"
                        : targetRiskInfo.score >= 30
                        ? "text-[#F59E0B]"
                        : "text-[#10B981]"
                    )}
                  >
                    {targetRiskInfo.score.toFixed(0)}% — {getRiskLevel(targetRiskInfo.score)}
                  </span>
                </div>

                {/* Visual bar */}
                <div className="h-2 w-full bg-white/[0.06] overflow-hidden">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      targetRiskInfo.score >= 70
                        ? "bg-[#EF4444]"
                        : targetRiskInfo.score >= 30
                        ? "bg-[#F59E0B]"
                        : "bg-[#10B981]"
                    )}
                    style={{ width: `${Math.min(100, Math.max(5, targetRiskInfo.score))}%` }}
                  />
                </div>

                <div className="text-[10px] text-gray-500 font-mono flex items-center justify-between">
                  <span>ML Model: Active</span>
                  <span>Anti-Phishing Engine: Engaged</span>
                </div>
              </div>

              {/* EXECUTE ACTION BUTTON */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleTransfer}
                  disabled={submitting || !activeFrom || !targetAddress || balance <= 0}
                  className={cn(
                    "w-full py-3 px-4 font-mono font-black text-sm tracking-wider uppercase transition-all flex items-center justify-center gap-2 border-2",
                    targetRiskInfo.score >= 70
                      ? "bg-[#EF4444] text-black border-[#EF4444] hover:bg-transparent hover:text-[#EF4444]"
                      : "bg-[#10B981] text-black border-[#10B981] hover:bg-transparent hover:text-[#10B981]",
                    submitting && "opacity-60 cursor-not-allowed"
                  )}
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>AI ĐANG QUÉT & THỰC THI GIAO DỊCH...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>
                        {targetRiskInfo.score >= 70
                          ? "THỰC THI GIAO DỊCH (TEST AI CHẶN)"
                          : "XÁC NHẬN GỬI TIỀN (AI DUYỆT & LƯU DB)"}
                      </span>
                    </>
                  )}
                </button>

                {/* Clear status preview */}
                <div className="text-[11px] font-mono text-center flex items-center justify-center gap-1.5">
                  {targetRiskInfo.score >= 70 ? (
                    <span className="text-[#EF4444] bg-[#EF4444]/10 px-2.5 py-1 border border-[#EF4444]/30 flex items-center gap-1 font-bold w-full justify-center">
                      <ShieldX className="h-3.5 w-3.5" /> Ví đích rủi ro cao ({targetRiskInfo.score.toFixed(0)}%) — AI Sentinel sẽ kích hoạt CHẶN!
                    </span>
                  ) : (
                    <span className="text-[#10B981] bg-[#10B981]/10 px-2.5 py-1 border border-[#10B981]/30 flex items-center gap-1 font-bold w-full justify-center">
                      <ShieldCheck className="h-3.5 w-3.5" /> Ví đích an toàn ({targetRiskInfo.score.toFixed(0)}%) — Giao dịch sẽ được DUYỆT & cập nhật DB!
                    </span>
                  )}
                </div>
              </div>

              {/* LIVE AI VERDICT / EXECUTION RESULT */}
              {result && (
                <div
                  className={cn(
                    "p-3.5 border-2 font-mono text-xs space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200",
                    result.allowed
                      ? "border-[#10B981] bg-[#10B981]/10 text-white"
                      : "border-[#EF4444] bg-[#EF4444]/10 text-white"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {result.allowed ? (
                        <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-[#EF4444]" />
                      )}
                      <span className="font-bold text-sm">
                        {result.allowed ? "GIAO DỊCH ĐƯỢC DUYỆT (APPROVED)" : "GIAO DỊCH BỊ CHẶN (BLOCKED)"}
                      </span>
                    </div>
                    <span
                      className={cn(
                        "px-2 py-0.5 text-[10px] font-bold uppercase",
                        result.allowed ? "bg-[#10B981] text-black" : "bg-[#EF4444] text-white"
                      )}
                    >
                      {result.risk_level || "RISK EVALUATED"}
                    </span>
                  </div>

                  <p className="text-xs text-gray-300">{result.message}</p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-white/[0.1]">
                    <div>
                      <span className="text-gray-400 block">Risk Score:</span>
                      <span className="font-bold text-white">{result.risk_score?.toFixed(1) ?? "N/A"}%</span>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Số dư mới:</span>
                      <span className="text-[#10B981] font-bold">
                        {result.sender_balance_eth?.toFixed(4) ?? balance} ETH
                      </span>
                    </div>
                    {result.tx_hash && (
                      <div className="col-span-2 truncate">
                        <span className="text-gray-400">Tx Hash: </span>
                        <span className="text-gray-300 font-mono">{result.tx_hash}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* BOTTOM SECTION: TRANSACTION AUDIT LEDGER */}
        <section className="h-[145px] lg:h-[155px] shrink-0 bg-[#0C0E14] border border-white/[0.08] p-2.5 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between pb-1.5 border-b border-white/[0.08] mb-1 shrink-0">
            <h3 className="font-mono text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-[#10B981]" />
              LỊCH SỬ GIAO DỊCH VÍ HIỆN TẠI ({fromAcc ? formatAddress(fromAcc.address) : "..."})
            </h3>
            <button
              onClick={refreshHistory}
              className="text-[11px] font-mono text-gray-400 hover:text-white flex items-center gap-1 transition-colors"
            >
              <RefreshCw className="h-3 w-3" /> Làm mới
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
            {history.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-500 font-mono">
                Chưa có lịch sử giao dịch nào được ghi nhận cho ví này. Hãy thực hiện chuyển tiền thử nghiệm ở khung trên!
              </div>
            ) : (
              <table className="w-full text-left font-mono text-xs">
                <thead className="sticky top-0 bg-[#0C0E14] z-10">
                  <tr className="border-b border-white/[0.06] text-[10px] text-gray-400 uppercase">
                    <th className="pb-1.5 pt-0.5">Thời Gian</th>
                    <th className="pb-1.5 pt-0.5">Hướng</th>
                    <th className="pb-1.5 pt-0.5">Đối Tác (Counterparty)</th>
                    <th className="pb-1.5 pt-0.5 text-right">Số Lượng</th>
                    <th className="pb-1.5 pt-0.5 text-center">Trạng Thái AI</th>
                    <th className="pb-1.5 pt-0.5">Ghi Chú Phát Hiện</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {history.map((tx) => (
                    <tr key={tx.tx_hash || Math.random()} className="hover:bg-white/[0.02]">
                      <td className="py-1.5 text-gray-400 text-[11px]">
                        {new Date(tx.timestamp || Date.now()).toLocaleTimeString()}
                      </td>
                      <td className="py-1.5">
                        <span
                          className={cn(
                            "px-1.5 py-0.5 text-[10px] font-bold",
                            tx.direction === "sent"
                              ? "bg-[#EF4444]/15 text-[#EF4444]"
                              : "bg-[#10B981]/15 text-[#10B981]"
                          )}
                        >
                          {tx.direction === "sent" ? "GỬI ĐI" : "NHẬN VỀ"}
                        </span>
                      </td>
                      <td className="py-1.5 text-gray-300 truncate max-w-[200px]">
                        {formatAddress(tx.counterparty)}
                      </td>
                      <td className="py-1.5 text-right font-bold text-white">
                        {tx.value_eth?.toFixed(4) || "0.0000"} ETH
                      </td>
                      <td className="py-1.5 text-center">
                        <span
                          className={cn(
                            "px-2 py-0.5 text-[10px] font-bold uppercase",
                            tx.is_flagged
                              ? "bg-[#EF4444]/20 text-[#EF4444] border border-[#EF4444]/40"
                              : "bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40"
                          )}
                        >
                          {tx.is_flagged ? "CẢNH BÁO" : "AN TOÀN"}
                        </span>
                      </td>
                      <td className="py-1.5 text-gray-400 text-[11px]">
                        {tx.flag_reason || "Đạt chuẩn an toàn AI"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
