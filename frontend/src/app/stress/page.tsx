"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { Play, Square, RefreshCw, BarChart3, PieChart, Timer, Gauge, Activity } from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, PieChart as RePie, Pie, Legend,
} from "recharts";
import {
  Account, StressCommand, StressEvent, StressStatus,
  controlStressTest, fetchStressStatus, fetchStressEvents, fetchAccounts,
} from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { formatAddress, cn } from "@/lib/utils";

const POLL = 1500;
const GREEN = "#4af626";
const RED = "#e61919";

export default function StressConsole() {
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
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchAccounts(20).then(setAccounts).catch(() => setAccounts([]));
  }, []);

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
    const iv = setInterval(refresh, POLL);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (status.running) {
        await controlStressTest({ action: "stop" });
      } else {
        await controlStressTest({ action: "start", rate, case_mix: caseMix, duration, seed });
      }
      await refresh();
    } finally { setBusy(false); }
  };

  const caseStats = useMemo(() => {
    const agg: Record<string, { total: number; tp: number; label: string }> = {};
    for (const e of events) {
      if (!agg[e.case_type]) agg[e.case_type] = { total: 0, tp: 0, label: e.case_label };
      agg[e.case_type].total += 1;
      if (e.is_tp) agg[e.case_type].tp += 1;
    }
    return Object.entries(agg).map(([k, v]) => ({
      case: k, label: v.label, rate: v.total ? Math.round((v.tp / v.total) * 100) : 0, total: v.total,
    }));
  }, [events]);

  const pieData = [
    { name: "Detected", value: status.detected, color: GREEN },
    { name: "Passed", value: Math.max(0, status.injected - status.detected), color: "#24242c" },
  ];

  const verdict = (e: StressEvent) => {
    if (!e.detected) return <span className="text-xs text-text-secondary">OK</span>;
    if (e.is_tp) return <Badge className="border-[#4af626]/30 bg-[#4af626]/10 text-[#4af626]">TP</Badge>;
    if (e.is_fp) return <Badge className="border-[#e61919]/30 bg-[#e61919]/10 text-[#e61919]">FP</Badge>;
    return <Badge className="border-[#e61919]/30 bg-[#e61919]/10 text-[#e61919]">ALERT</Badge>;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-black text-text-primary">Stress Test Console</h1>
          <p className="text-sm text-text-secondary">
            Inject realistic mixed blockchain transactions and measure detector accuracy in real time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Activity className={cn("h-5 w-5", status.running ? "text-[#4af626] animate-pulse" : "text-text-secondary")} />
          <span className="font-mono text-sm text-text-primary">
            {status.running ? "RUNNING" : "IDLE"}
          </span>
        </div>
      </div>

      {/* Controls */}
      <Card className="bg-bg-panel">
        <CardHeader>
          <CardTitle className="text-sm font-medium uppercase text-text-secondary">Injection parameters</CardTitle>
          <CardDescription>8 case profiles (normal, chain-hop, dusting, mixing, flash-loan, pump-group, bridge-hop, AI-evasion).</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="text-xs uppercase text-text-secondary">Rate (txn/s)</label>
              <div className="mt-1 flex items-center gap-2">
                <Input
                  type="number" min={1} max={200} value={rate}
                  onChange={(e) => setRate(Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1)))}
                  className="border-2 border-border-weak bg-bg-elevated font-mono text-[#4af626]"
                  disabled={status.running}
                />
                <input
                  type="range" min={1} max={50} value={rate}
                  onChange={(e) => setRate(parseInt(e.target.value, 10))}
                  className="w-24 accent-[#4af626]" disabled={status.running}
                />
              </div>
            </div>
            <div>
              <label className="text-xs uppercase text-text-secondary">Duration (s)</label>
              <Input
                type="number" min={0} max={3600} value={duration}
                onChange={(e) => setDuration(parseInt(e.target.value, 10) || 0)}
                className="mt-1 border-2 border-border-weak bg-bg-elevated font-mono text-[#4af626]" disabled={status.running}
              />
              <p className="mt-1 text-xs text-text-secondary">0 = run until stopped</p>
            </div>
            <div>
              <label className="text-xs uppercase text-text-secondary">Case mix</label>
              <select
                value={caseMix} onChange={(e) => setCaseMix(e.target.value as any)}
                className="mt-1 block w-full border-2 border-border-weak bg-bg-elevated font-mono text-[#4af626] focus:border-[#4af626] focus:outline-none" disabled={status.running}
              >
                <option value="mixed">Mixed (all 8)</option>
                <option value="threats">Threats only</option>
                <option value="normal">Normal only</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs uppercase text-text-secondary">Seed</label>
              <Input
                value={seed} onChange={(e) => setSeed(e.target.value)}
                className="mt-1 border-2 border-border-weak bg-bg-elevated font-mono text-[#4af626]" disabled={status.running}
              />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <Button
              onClick={toggle} disabled={busy}
              className={cn(
                "border-2 font-black",
                status.running
                  ? "border-[#e61919] bg-[#e61919] text-[#0a0b0d] hover:bg-transparent hover:text-[#e61919]"
                  : "border-[#4af626] bg-[#4af626] text-[#0a0b0d] hover:border-[#e61919] hover:bg-transparent hover:text-[#4af626]",
              )}
            >
              {status.running ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span className="ml-2">{status.running ? "STOP" : "START"}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={refresh}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Metric label="Injected" value={String(status.injected)} icon={Activity} />
        <Metric label="Detected" value={String(status.detected)} color="text-[#e61919]" icon={Gauge} />
        <Metric label="Blocked" value={String(status.blocked)} color="text-accent-red" icon={Timer} />
        <Metric
          label="Accuracy"
          value={`${status.accuracy.toFixed(1)}%`}
          color={status.accuracy >= 90 ? "text-[#4af626]" : status.accuracy >= 70 ? "text-[#ff8833]" : "text-[#e61919]"}
          icon={BarChart3}
        />
        <Metric label="TP / FP" value={`${status.true_positives}/${status.false_positives}`} icon={PieChart} />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Accuracy by case</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={caseStats}>
                <XAxis dataKey="case" tick={{ fill: "#9697a3" }} fontSize={10} />
                <YAxis domain={[0, 100]} tick={{ fill: "#9697a3" }} fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: "#0a0b0d", border: "1px solid #24242c" }} itemStyle={{ color: GREEN }} />
                <Bar dataKey="rate" fill={GREEN}>
                  {caseStats.map((_, i) => <Cell key={`c-${i}`} fill={GREEN} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Detection distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <RePie>
                <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78}
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                  {pieData.map((_, i) => <Cell key={`p-${i}`} fill={pieData[i].color} stroke="#0a0b0d" />)}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#0a0b0d", border: "1px solid #24242c" }} itemStyle={{ color: GREEN }} />
                <Legend wrapperStyle={{ color: "#9697a3", fontSize: 11 }} />
              </RePie>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Live log */}
      <Card className="bg-bg-panel">
        <CardHeader>
          <CardTitle className="text-sm font-medium uppercase text-text-secondary">Live log</CardTitle>
          <CardDescription>{events.length} events (poll {POLL}ms)</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Separator className="bg-border-weak" />
          <div className="max-h-[380px] overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-[#14141a]">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time</TableHead>
                  <TableHead>Tx</TableHead>
                  <TableHead>From → To</TableHead>
                  <TableHead>Case</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Risk</TableHead>
                  <TableHead>Verdict</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-text-secondary">No events yet.</TableCell>
                  </TableRow>
                ) : events.map((e) => (
                  <TableRow key={e.tx_hash} className="font-mono text-xs">
                    <TableCell className="text-text-secondary">{new Date(e.timestamp).toLocaleTimeString()}</TableCell>
                    <TableCell className="text-text-secondary">{e.tx_hash.slice(0, 10)}…</TableCell>
                    <TableCell>
                      <span className="text-[#4af626]">{formatAddress(e.from)}</span> → <span className="text-[#e25858]">{formatAddress(e.to)}</span>
                    </TableCell>
                    <TableCell>
                      <span className={cn("font-bold", e.is_threat ? "text-[#e61919]" : "text-[#4af626]")}>{e.case_label}</span>
                    </TableCell>
                    <TableCell className="text-right">{e.value_eth.toFixed(4)}</TableCell>
                    <TableCell>
                      <span className={cn("font-bold", e.risk_score >= 80 ? "text-[#e61919]" : e.risk_score >= 40 ? "text-[#ff8833]" : "text-[#4af626]")}>
                        {e.risk_score.toFixed(0)}
                      </span>
                    </TableCell>
                    <TableCell>{verdict(e)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Seed reference */}
      <Card className="bg-bg-panel">
        <CardHeader>
          <CardTitle className="text-sm font-medium uppercase text-text-secondary">Seed accounts ({accounts.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-[repeat(20,1fr)] gap-1">
            {accounts.map((a) => (
              <button
                key={a.address} title={a.address}
                onClick={() => setSeed(a.address + "-" + Date.now())}
                disabled={status.running}
                className="border border-border-weak bg-bg-elevated px-1 py-0.5 font-mono text-[0.65rem] text-text-primary hover:border-[#4af626]"
              >
                {a.address.slice(2, 8)}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Metric({ label, value, color, icon: Icon }: {
  label: string; value: string; color?: string; icon: any;
}) {
  return (
    <Card className="bg-bg-panel">
      <CardContent className="pt-4">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-text-secondary" />
          <span className="text-xs uppercase text-text-secondary">{label}</span>
        </div>
        <div className={cn("mt-1 text-2xl font-black", color ?? "text-text-primary")}>{value}</div>
      </CardContent>
    </Card>
  );
}
