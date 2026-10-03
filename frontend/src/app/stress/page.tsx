"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import {
  Play, Square, Gauge, Clock, RefreshCw, Hash, SendHorizontal,
  ShieldAlert, Target, TrendingUp, BarChart3, Activity,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  StressCommand,
  StressEvent,
  StressStatus,
  Account,
  controlStressTest,
  fetchStressStatus,
  fetchStressEvents,
  fetchAccounts,
} from "@/lib/api";
import {
  BrutalistPanel,
  StatusBadge,
  MetricCard,
} from "@/components/ui/brutalist-components";
import { formatAddress, cn } from "@/lib/utils";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell,
  PieChart, Pie, Legend,
} from "recharts";

const ACCENT_GREEN = "#4AF626";
const ACCENT_RED = "#E61919";

const ACCURACY_QUERY_INTERVAL = 1500; // ms — "real-time" polling

function StatusDot({ on, label }: { on: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase">
      <span
        className={cn(
          "block h-2.5 w-2.5 border border-border-weak",
          on ? "bg-accent-green" : "bg-text-muted",
        )}
      />
      <span className={on ? "text-accent-green" : "text-text-muted"}>{label}</span>
    </span>
  );
}

export default function StressTestConsole() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [rate, setRate] = useState(5);
  const [duration, setDuration] = useState(0);
  const [seed, setSeed] = useState("sentinel-stress");
  const [caseMix, setCaseMix] = useState<"mixed" | "threats" | "normal">("mixed");
  const [status, setStatus] = useState<StressStatus>({
    running: false, rate: 0, case_mix: "mixed", injected: 0, detected: 0,
    blocked: 0, accuracy: 0, true_positives: 0, false_positives: 0, uptime_s: 0,
  });
  const [events, setEvents] = useState<StressEvent[]>([]);
  const [controlling, setControlling] = useState(false);

  // initial account roster
  useEffect(() => {
    fetchAccounts(20).then(setAccounts).catch(() => setAccounts([]));
  }, []);

  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const refresh = async () => {
    const [s, ev] = await Promise.all([
      fetchStressStatus().catch(() => status),
      fetchStressEvents(50).catch(() => []),
    ]);
    setStatus(s);
    setEvents(ev);
  };

  useEffect(() => {
    refresh();
    pollRef.current = setInterval(refresh, ACCURACY_QUERY_INTERVAL);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    if (status.running) {
      await controlStressTest({ action: "stop" });
    } else {
      await controlStressTest({
        action: "start", rate, case_mix: caseMix, duration, seed,
      });
    }
    await refresh();
  };

  // Per-case accuracy (TP rate) for the bar chart
  const caseStats = useMemo(() => {
    const agg: Record<string, { total: number; tp: number; label: string }> = {};
    for (const e of events) {
      const key = e.case_type;
      if (!agg[key]) agg[key] = { total: 0, tp: 0, label: e.case_label };
      agg[key].total += 1;
      if (e.is_tp) agg[key].tp += 1;
    }
    return Object.entries(agg).map(([k, v]) => ({
      case: k,
      label: v.label,
      tp_rate: v.total ? Math.round((v.tp / v.total) * 100) : 0,
      total: v.total,
    }));
  }, [events]);

  const pieData = [
    { name: "Phát hiện", value: status.detected, color: ACCENT_GREEN },
    { name: "Không phát hiện", value: status.injected - status.detected, color: "#0A0A0A" },
  ];

  const RISK_CELL = ({ row }: { row: StressEvent }) => {
    if (!row.detected) return <span className="text-xs text-text-muted">OK</span>;
    if (row.is_tp) return <Badge className="border-accent-green/20 bg-accent-green/10 text-accent-green">TP</Badge>;
    if (row.is_fp) return <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">FP</Badge>;
    return <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">ALERT</Badge>;
  };

  return (
    <div className="space-y-6 font-mono">
      <BrutalistPanel
        label="[ STRESS TEST CONSOLE // REALISTIC MIXED-TRANSACTION INJECTION ]"
        className="border-4 border-border-strong bg-bg-panel p-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-tighter text-text-primary">
              STRESS TEST
            </h1>
            <p className="text-xs text-text-muted">
              Sinh giao dịch ngẫu nhiên thực tế (8 case-profile) → chạm pipeline AI detection → đo accuracy thời gian thực.
            </p>
          </div>
          <StatusDot on={status.running} label={status.running ? "ĐANG CHẠY" : "DỨT"} />
        </div>
      </BrutalistPanel>

      {/* Controls */}
      <BrutalistPanel label="[ ĐIỀU KIỂN // THÔNG SỐ ]" className="p-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="space-y-1">
            <label className="text-[0.6rem] uppercase tracking-wider text-text-muted">TẦN SUẤT (txn/s)</label>
            <div className="flex items-center gap-2">
              <Input
                type="number" min={1} max={200} value={rate}
                onChange={(e) => setRate(Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1)))}
                className="border-2 border-border-weak bg-bg-elevated font-mono text-accent-green"
              />
              <input
                type="range" min={1} max={50} value={rate}
                onChange={(e) => setRate(parseInt(e.target.value, 10))}
                className="w-24 accent-accent-green"
                disabled={status.running}
              />
            </div>
            <p className="text-[0.65rem] text-text-muted">1–200 txn/s (giới hạn 200)</p>
          </div>

          <div className="space-y-1">
            <label className="text-[0.6rem] uppercase tracking-wider text-text-muted">THỜI GIAN (s)</label>
            <Input
              type="number" min={0} max={3600} value={duration}
              onChange={(e) => setDuration(parseInt(e.target.value, 10) || 0)}
              className="border-2 border-border-weak bg-bg-elevated font-mono text-accent-green"
              disabled={status.running}
            />
            <p className="text-[0.65rem] text-text-muted">0 = chạy đến khi dừng</p>
          </div>

          <div className="space-y-1">
            <label className="text-[0.6rem] uppercase tracking-wider text-text-muted">MẪU TEST</label>
            <select
              value={caseMix} onChange={(e) => setCaseMix(e.target.value as any)}
              className="w-full border-2 border-border-weak bg-bg-elevated px-2 py-2 font-mono text-accent-green focus:outline-none focus:border-accent-green"
              disabled={status.running}
            >
              <option value="mixed">MIXED (tất cả 8 case)</option>
              <option value="threats">CHỈ THREAT</option>
              <option value="normal">CHỈ BÌNH THƯỜNG</option>
            </select>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label className="text-[0.6rem] uppercase tracking-wider text-text-muted">SEED RANDOM</label>
            <Input
              value={seed} onChange={(e) => setSeed(e.target.value)}
              className="border-2 border-border-weak bg-bg-elevated font-mono text-accent-green"
              disabled={status.running}
            />
            <p className="text-[0.65rem] text-text-muted">cố định seed → kết quả tái lệp</p>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <Button
            onClick={toggle} disabled={controlling || status.running}
            className={cn(
              "border-2 font-black uppercase",
              status.running
                ? "border-accent-red bg-accent-red text-bg-primary hover:bg-transparent hover:text-accent-green"
                : "border-accent-green bg-accent-green text-bg-primary hover:border-accent-red hover:text-accent-green",
            )}
          >
            {status.running ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span className="ml-2">{status.running ? "DỪNG" : "KHỞI ĐỘNG"}</span>
          </Button>
          <Button
            variant="secondary" size="sm"
            onClick={refresh}
            className="border-border-weak text-text-secondary hover:border-accent-green hover:text-accent-green"
          >
            <RefreshCw className="h-3 w-3" /> <span className="ml-1">SYNC</span>
          </Button>
          <StatusDot on={status.running} label="" />
        </div>
      </BrutalistPanel>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <MetricCard label="GDF. TIẾP" value={String(status.injected)} size="md" />
        <MetricCard label="PHÁT HIỆN" value={String(status.detected)} size="md" />
        <MetricCard label="BỊ CHẶN" value={String(status.blocked)} size="md" />
        <MetricCard
          label="ACCURACY"
          value={`${status.accuracy.toFixed(1)}%`}
          size="md"
          risk={status.accuracy >= 90 ? "low" : status.accuracy >= 70 ? "medium" : "high"}
        />
        <MetricCard label="TP / FP" value={`${status.true_positives}/${status.false_positives}`} size="md" />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BrutalistPanel label="[ ACCURACY THEO CASE ]" className="p-3">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={caseStats} margin={{ top: 16, right: 8, left: 8, bottom: 24 }}>
              <XAxis dataKey="case" tick={{ fill: "var(--tw-colors-text-muted)" }} fontSize={10} />
              <YAxis domain={[0, 100]} tick={{ fill: "var(--tw-colors-text-muted)" }} fontSize={10} />
              <Tooltip
                contentStyle={{ background: "#0A0A0A", border: "2px solid var(--tw-colors-border-weak)" }}
                itemStyle={{ color: ACCENT_GREEN }}
              />
              <Bar dataKey="tp_rate" fill={ACCENT_GREEN}>
                {caseStats.map((_, i) => <Cell key={`c-${i}`} fill={ACCENT_GREEN} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </BrutalistPanel>

        <BrutalistPanel label="[ PHÂN BỐ PHÁT HIỆN ]" className="p-3">
          <ResponsiveContainer width="100%" height={200}>
            <PieChart margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
              <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}
                   paddingAngle={2} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                {pieData.map((_, i) => <Cell key={`p-${i}`} fill={pieData[i].color} stroke="#0A0A0A" />)}
              </Pie>
              <Tooltip
                contentStyle={{ background: "#0A0A0A", border: "2px solid var(--tw-colors-border-weak)" }}
                itemStyle={{ color: ACCENT_GREEN }}
              />
              <Legend wrapperStyle={{ color: "var(--tw-colors-text-muted)", fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </BrutalistPanel>
      </div>

      {/* Live log */}
      <BrutalistPanel label="[ LOG GIAO DỊCH // REALTIME ]" className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[0.65rem] uppercase tracking-wider text-text-muted">
            {events.length} sự kiện (poll {ACCURACY_QUERY_INTERVAL}ms) · {accounts.length} accounts được nạp
          </p>
          <StatusDot on={status.running} label="LIVE" />
        </div>
        <div className="overflow-x-auto">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th>THỜI GIAN</th>
                <th>TX HASH</th>
                <th>TỪ → ĐẾN</th>
                <th>CASE</th>
                <th className="text-right">GIÁ TRỊ</th>
                <th>RỦI RO</th>
                <th>VERDICT</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-text-secondary">
                    Chưa có giao dịch · nhấn KHỞI ĐỘNG
                  </td>
                </tr>
              ) : (
                events.map((e) => (
                  <tr key={e.tx_hash} className="border-b border-border-weak font-mono text-xs">
                    <td className="text-text-muted">{new Date(e.timestamp).toLocaleTimeString()}</td>
                    <td className="text-text-secondary">{e.tx_hash.slice(0, 10)}…</td>
                    <td>
                      <span className="text-accent-green">{formatAddress(e.from)}</span>
                      {" → "}
                      <span className="text-accent-red">{formatAddress(e.to)}</span>
                    </td>
                    <td>
                      <span className={cn(
                        "font-black",
                        e.is_threat ? "text-accent-red" : "text-accent-green",
                      )}>
                        {e.case_label}
                      </span>
                    </td>
                    <td className="text-right">{e.value_eth.toFixed(4)}</td>
                    <td>
                      <span className={cn(
                        "font-black",
                        e.risk_score >= 80 ? "text-accent-red" :
                        e.risk_score >= 40 ? "text-accent-green" : "text-text-muted",
                      )}>
                        {e.risk_score.toFixed(0)}
                      </span>
                    </td>
                    <td><RISK_CELL row={e} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </BrutalistPanel>

      {/* Seed account reference */}
      <BrutalistPanel label="[ TÀI KHOẢN THAM CHIẾU // 20 ]" className="p-3">
        <div className="grid grid-cols-[repeat(20,1fr)] gap-1">
          {accounts.map((a) => (
            <button
              key={a.address}
              onClick={() => {
                if (!status.running) setSeed(a.address + "-" + Date.now());
              }}
              className="border border-border-weak bg-bg-elevated px-1 py-0.5 font-mono text-[0.6rem] text-text-primary transition hover:border-accent-green"
              title={a.address}
            >
              {a.address.slice(2, 8)}
            </button>
          ))}
        </div>
      </BrutalistPanel>
    </div>
  );
}
