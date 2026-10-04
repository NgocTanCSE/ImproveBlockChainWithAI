"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Shield, ShieldAlert, BarChart3, PieChart, Activity, Database,
  RefreshCw, Clock, Users, Zap, Eye,
} from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, PieChart as RePie, Pie, Legend,
} from "recharts";
import {
  Account, StressEvent, StressStatus, Alert, BlockedTransfer,
  controlStressTest, fetchAccounts, fetchRecentAlerts, fetchBlockedTransfers,
  fetchStressStatus, fetchStressEvents,
} from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { formatAddress, formatDate, cn } from "@/lib/utils";

const POLL = 1500;
const GREEN = "#4af626";
const RED = "#e61919";
type Role = "user" | "analyst" | "admin" | "system_admin";
const ROLES: Role[] = ["user", "analyst", "admin", "system_admin"];

export default function AdminPlatform() {
  const [role, setRole] = useState<Role>("system_admin");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [events, setEvents] = useState<StressEvent[]>([]);
  const [status, setStatus] = useState<StressStatus>(({
    running: false, rate: 0, case_mix: "mixed", injected: 0, detected: 0,
    blocked: 0, accuracy: 0, true_positives: 0, false_positives: 0, uptime_s: 0,
  } as StressStatus) | null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [alertsStats, setAlertsStats] = useState<{ total_alerts_today?: number; critical_count?: number }>({});
  const [blocked, setBlocked] = useState<BlockedTransfer[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const [accts, ev, st, al, blk] = await Promise.all([
        fetchAccounts(20).catch(() => []),
        fetchStressEvents(50).catch(() => []),
        fetchStressStatus().catch(() => null),
        fetchRecentAlerts().catch(() => ({ alerts: [], statistics: {} })),
        fetchBlockedTransfers().catch(() => ({ blocked_transfers: [], statistics: {} })),
      ]);
      setAccounts(accts);
      setEvents(ev);
      if (st) setStatus(st);
      setAlerts(Array.isArray(al) ? al : (al as any)?.alerts || []);
      setAlertsStats((al as any)?.statistics || {});
      setBlocked(Array.isArray(blk) ? blk : (blk as any)?.blocked_transfers || []);
    } finally { setRefreshing(false); }
  };

  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, POLL);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canSee = (min: Role) => {
    const order = ["user", "analyst", "admin", "system_admin"];
    return order.indexOf(role) >= order.indexOf(min);
  };

  const riskBuckets = useMemo(() => {
    const b = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const e of events) {
      if (e.risk_score >= 90) b.CRITICAL += 1;
      else if (e.risk_score >= 70) b.HIGH += 1;
      else if (e.risk_score >= 40) b.MEDIUM += 1;
      else b.LOW += 1;
    }
    return [
      { name: "CRITICAL", value: b.CRITICAL, color: RED },
      { name: "HIGH", value: b.HIGH, color: "#ff8833" },
      { name: "MEDIUM", value: b.MEDIUM, color: "#f5a623" },
      { name: "LOW", value: b.LOW, color: GREEN },
    ];
  }, [events]);

  const caseBar = useMemo(() => {
    const agg: Record<string, { total: number; detected: number; label: string }> = {};
    for (const e of events) {
      if (!agg[e.case_type]) agg[e.case_type] = { total: 0, detected: 0, label: e.case_label };
      agg[e.case_type].total += 1;
      if (e.detected) agg[e.case_type].detected += 1;
    }
    return Object.entries(agg).map(([k, v]) => ({
      name: k, label: v.label, rate: v.total ? Math.round((v.detected / v.total) * 100) : 0,
    }));
  }, [events]);

  return (
    <div className="space-y-4">
      {/* Header + role selector */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-black text-text-primary">Observation Platform</h1>
          <p className="text-sm text-text-secondary">
            Direct link /dashboard-platform - no login required - role-based views.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs uppercase text-text-secondary">Role:</span>
          {ROLES.map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={cn(
                "border-2 px-3 py-1 font-mono text-xs font-black uppercase transition",
                role === r
                  ? "border-[#4af626] bg-[#14141a] text-[#4af626]"
                  : "border-border-weak bg-bg-elevated text-text-secondary hover:border-[#4af626] hover:text-[#4af626]",
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Accounts" value={String(accounts.length)} icon={Users} />
        <Stat label="Alerts (today)" value={String(alertsStats?.total_alerts_today ?? alerts.length)} icon={ShieldAlert} />
        <Stat label="Critical" value={String(alertsStats?.critical_count ?? 0)} icon={Shield} color="text-[#e61919]" />
        <Stat label="Blocked" value={String(blocked.length)} icon={Database} color="text-[#e61919]" />
        <Stat
          label="Accuracy"
          value={status ? `${status.accuracy.toFixed(1)}%` : "--"}
          icon={Activity}
          color={status && status.accuracy >= 90 ? "text-[#4af626]" : status && status.accuracy >= 70 ? "text-[#ff8833]" : status ? "text-[#e61919]" : undefined}
        />
      </div>

      {/* Charts (analyst+) */}
      {canSee("analyst") && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="bg-bg-panel">
            <CardHeader>
              <CardTitle className="text-sm font-medium uppercase text-text-secondary">Risk distribution</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={180}>
                <RePie>
                  <Pie data={riskBuckets} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78}
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                    {riskBuckets.map((_, i) => <Cell key={`rb-${i}`} fill={riskBuckets[i].color} stroke="#0a0b0d" />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: "#0a0b0d", border: "1px solid #24242c" }} itemStyle={{ color: GREEN }} />
                  <Legend wrapperStyle={{ color: "#9697a3", fontSize: 11 }} />
                </RePie>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card className="bg-bg-panel">
            <CardHeader>
              <CardTitle className="text-sm font-medium uppercase text-text-secondary">Detection rate by case</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={caseBar}>
                  <XAxis dataKey="name" tick={{ fill: "#9697a3" }} fontSize={10} />
                  <YAxis domain={[0, 100]} tick={{ fill: "#9697a3" }} fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: "#0a0b0d", border: "1px solid #24242c" }} itemStyle={{ color: GREEN }} />
                  <Bar dataKey="rate" fill={GREEN}>
                    {caseBar.map((_, i) => <Cell key={`cb-${i}`} fill={GREEN} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Live events feed (analyst+) */}
      {canSee("analyst") && (
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Live feed</CardTitle>
            <CardDescription>{events.length} events - poll {POLL}ms - role: {role}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Separator className="bg-border-weak" />
            <div className="max-h-[360px] overflow-y-auto">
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
                    <TableRow><TableCell colSpan={7} className="py-8 text-center text-text-secondary">No events.</TableCell></TableRow>
                  ) : events.map((e) => (
                    <TableRow key={e.tx_hash} className="font-mono text-xs">
                      <TableCell className="text-text-secondary"><Clock className="mr-1 h-3 w-3 inline" />{new Date(e.timestamp).toLocaleTimeString()}</TableCell>
                      <TableCell className="text-text-secondary">{e.tx_hash.slice(0, 10)}…</TableCell>
                      <TableCell>
                        <span className="text-[#4af626]">{formatAddress(e.from)}</span> → <span className="text-[#e25858]">{formatAddress(e.to)}</span>
                      </TableCell>
                      <TableCell>
                        <span className={cn("font-bold", e.is_threat ? "text-[#e61919]" : "text-[#4af626]")}>{e.case_label}</span>
                      </TableCell>
                      <TableCell className="text-right">{e.value_eth.toFixed(4)}</TableCell>
                      <TableCell>
                        <RiskPill score={e.risk_score} />
                      </TableCell>
                      <TableCell>
                        {e.detected ? (
                          e.is_tp ? <Badge className="border-[#4af626]/30 bg-[#4af626]/10 text-[#4af626]">TP</Badge>
                          : e.is_fp ? <Badge className="border-[#e61919]/30 bg-[#e61919]/10 text-[#e61919]">FP</Badge>
                          : <Badge className="border-[#e61919]/30 bg-[#e61919]/10 text-[#e61919]">ALERT</Badge>
                        ) : <span className="text-xs text-text-secondary">OK</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Alerts (analyst+) */}
      {canSee("analyst") && (
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Alerts</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Separator className="bg-border-weak" />
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time</TableHead><TableHead>Wallet</TableHead><TableHead>Type</TableHead><th className="text-right">Risk</TableHead><TableHead>Message</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="py-6 text-center text-text-secondary">No alerts.</TableCell></TableRow>
                ) : alerts.map((a, i) => (
                  <TableRow key={(a as any).alert_id || i} className="font-mono text-xs">
                    <TableCell className="text-text-secondary">{formatDate(new Date((a as any).detected_at || (a as any).created_at))}</TableCell>
                    <TableCell className="text-[#4af626]">{formatAddress((a as any).wallet_address)}</TableCell>
                    <TableCell className="text-text-secondary">{(a as any).alert_type}</TableCell>
                    <TableCell className="text-right">
                      <RiskPill score={(a as any).risk_score ?? 0} />
                    </TableCell>
                    <TableCell className="text-text-secondary">{(a as any).message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Blocked transfers (admin+) */}
      {canSee("admin") && (
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">Blocked transfers</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Separator className="bg-border-weak" />
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time</TableHead><TableHead>Tx</TableHead><TableHead>From → To</TableHead><TableHead className="text-right">Value</TableHead><TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {blocked.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="py-6 text-center text-text-secondary">No blocked transfers.</TableCell></TableRow>
                ) : blocked.map((b, i) => (
                  <TableRow key={(b as any).tx_hash || i} className="font-mono text-xs">
                    <TableCell className="text-text-secondary">{(b as any).timestamp || "-"}</TableCell>
                    <TableCell className="text-text-secondary">{(b as any).tx_hash || "-"}</TableCell>
                    <TableCell>
                      <span className="text-[#4af626]">{formatAddress((b as any).from_address)}</span> →{" "}
                      <span className="text-[#e25858]">{formatAddress((b as any).to_address)}</span>
                    </TableCell>
                    <TableCell className="text-right">{(b as any).value_eth ?? (b as any).amount_eth ?? "-"}</TableCell>
                    <TableCell className="text-[#e61919]">{(b as any).reason || "risk_threshold"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* System_admin controls + seed */}
      {canSee("system_admin") && (
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">System - seed & injector</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs uppercase text-text-secondary">Seed accounts</label>
                <div className="mt-1 grid grid-cols-[repeat(20,1fr)] gap-1">
                  {accounts.map((a) => (
                    <button key={a.address} title={a.address}
                      className="border border-border-weak bg-bg-elevated px-1 py-0.5 font-mono text-[0.6rem] text-text-primary hover:border-[#4af626]">
                      {a.address.slice(2, 8)}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-text-secondary">
                  {accounts.reduce((s, a) => s + (a.balance_eth ?? 0), 0).toFixed(2)} ETH total seed.
                </p>
              </div>
              <div className="flex items-end">
                <Button
                  variant="default"
                  onClick={async () => {
                    await controlStressTest(status?.running ? { action: "stop" } : { action: "start", rate: 5 });
                    await refresh();
                  }}
                  className={cn(
                    "border-2 font-black uppercase",
                    status?.running
                      ? "border-[#e61919] bg-[#e61919] text-[#0a0b0d] hover:bg-transparent hover:text-[#e61919]"
                      : "border-[#4af626] bg-[#4af626] text-[#0a0b0d] hover:border-[#e61919] hover:bg-transparent hover:text-[#4af626]",
                  )}
                >
                  {status?.running ? "STOP INJECT" : "RUN INJECT"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* user-level view */}
      {!canSee("analyst") && (
        <Card className="bg-bg-panel">
          <CardHeader>
            <CardTitle className="text-sm font-medium uppercase text-text-secondary">User view</CardTitle>
            <CardDescription>
              Role {role} - upgrade to analyst or above to see live feed, alerts and blocked transfers.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {accounts.slice(0, 8).map((a) => (
                <div key={a.address} className="border border-border-weak bg-bg-elevated p-2">
                  <span className="block font-mono text-xs text-text-primary">{formatAddress(a.address)}</span>
                  <span className="block text-[0.65rem] text-text-secondary">{a.balance_eth.toFixed(4)} ETH</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, icon: Icon, color }: { label: string; value: string; icon: any; color?: string }) {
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

function RiskPill({ score }: { score: number }) {
  const bg = score >= 80 ? "bg-[#e61919]/10 text-[#e61919]" : score >= 40 ? "bg-[#ff8833]/10 text-[#ff8833]" : "bg-[#4af626]/10 text-[#4af626]";
  return (
    <Badge className={cn("border-0 font-mono", bg)}>
      {score.toFixed(0)}%
    </Badge>
  );
}
