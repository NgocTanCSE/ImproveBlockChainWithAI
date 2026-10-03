"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Shield, ShieldAlert, ShieldCheck, BarChart3, Activity, Database,
  Clock, RefreshCw, Server, Users, FileX2, Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Account,
  StressEvent,
  StressStatus,
  Alert,
  BlockedTransfer,
  controlStressTest,
  fetchAccounts,
  fetchRecentAlerts,
  fetchBlockedTransfers,
  fetchStressStatus,
  fetchStressEvents,
} from "@/lib/api";
import {
  BrutalistPanel,
  StatusBadge,
  MetricCard,
} from "@/components/ui/brutalist-components";
import { formatAddress, cn, formatDate } from "@/lib/utils";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell,
  PieChart, Pie, Legend,
} from "recharts";

const ACCENT_GREEN = "#4AF626";
const ACCENT_RED = "#E61919";
const POLL_MS = 1500;

type Role = "user" | "analyst" | "admin" | "system_admin";
const ROLES: Role[] = ["user", "analyst", "admin", "system_admin"];

export default function AdminPlatform() {
  const [role, setRole] = useState<Role>("system_admin");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [events, setEvents] = useState<StressEvent[]>([]);
  const [status, setStatus] = useState<StressStatus>(null as any);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [alertsStats, setAlertsStats] = useState<{ total_alerts_today: number; critical_count: number; total_matching: number } | null>(null);
  const [blocked, setBlocked] = useState<BlockedTransfer[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const [accts, ev, st, al, blk] = await Promise.all([
        fetchAccounts(20).catch(() => []),
        fetchStressEvents(50).catch(() => []),
        fetchStressStatus().catch(() => null),
        fetchRecentAlerts().catch(() => []),
        fetchBlockedTransfers().catch(() => []),
      ]);
      setAccounts(accts);
      setEvents(ev);
      if (st) setStatus(st);
      setAlerts(Array.isArray(al) ? al : (al as any)?.alerts || []);
      if (al && typeof al === "object" && "statistics" in al)
        setAlertsStats((al as any).statistics);
      setBlocked(Array.isArray(blk) ? blk : (blk as any)?.blocked_transfers || blk || []);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, POLL_MS);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const riskBuckets = useMemo(() => {
    const b = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
    for (const e of events) {
      if (e.risk_score >= 90) b.CRITICAL += 1;
      else if (e.risk_score >= 70) b.HIGH += 1;
      else if (e.risk_score >= 40) b.MEDIUM += 1;
      else b.LOW += 1;
    }
    return [{ name: "CRITICAL", value: b.CRITICAL, color: ACCENT_RED },
            { name: "HIGH", value: b.HIGH, color: "#FF8833" },
            { name: "MEDIUM", value: b.MEDIUM, color: ACCENT_GREEN },
            { name: "LOW", value: b.LOW, color: "#0A0A0A" }];
  }, [events]);

  const caseBar = useMemo(() => {
    const agg: Record<string, { total: number; detected: number; label: string }> = {};
    for (const e of events) {
      if (!agg[e.case_type]) agg[e.case_type] = { total: 0, detected: 0, label: e.case_label };
      agg[e.case_type].total += 1;
      if (e.detected) agg[e.case_type].detected += 1;
    }
    return Object.entries(agg).map(([k, v]) => ({
      name: k,
      label: v.label,
      rate: v.total ? Math.round((v.detected / v.total) * 100) : 0,
    }));
  }, [events]);

  const canSee = (min: Role) => {
    const order = ["user", "analyst", "admin", "system_admin"];
    return order.indexOf(role) >= order.indexOf(min);
  };

  const StatRow = () => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <MetricCard label="TÀI KHOẢN" value={String(accounts.length)} size="md" />
      <MetricCard label="CẢNH BÁO HT" value={String(alertsStats?.total_alerts_today ?? alerts.length)} size="md" />
      <MetricCard label="CRITICAL" value={String(alertsStats?.critical_count ?? 0)} size="md" />
      <MetricCard label="BỊ CHẶN" value={String(blocked.length)} size="md" />
      <MetricCard
        label="ACCURACY"
        value={status ? `${status.accuracy.toFixed(1)}%` : "--"}
        size="md"
        risk={status && status.accuracy >= 90 ? "low" : status && status.accuracy >= 70 ? "medium" : "high"}
      />
    </div>
  );

  return (
    <div className="space-y-6 font-mono">
      {/* Header + role selector */}
      <BrutalistPanel
        label="[ ADMIN OBSERVATION PLATFORM // DIRECT URL — NO LOGIN ]"
        className="border-4 border-border-strong bg-bg-panel p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-tighter text-text-primary">
              DASHBOARD PLATFORM
            </h1>
            <p className="text-xs text-text-muted">
              Giám sát thời gian thực • Direct URL: <code className="text-accent-green">/dashboard-platform</code> • Không cần tài khoản
            </p>
          </div>
          {/* Role selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.6rem] uppercase tracking-wider text-text-muted">ROLE:</span>
            {ROLES.map((r) => (
              <button
                key={r}
                onClick={() => setRole(r)}
                className={cn(
                  "border-2 px-3 py-1 font-mono text-xs font-black uppercase transition",
                  role === r
                    ? "border-accent-red bg-bg-primary text-accent-green"
                    : "border-border-weak bg-bg-elevated text-text-secondary hover:border-accent-green",
                )}
                disabled={ refreshing && role === r }
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </BrutalistPanel>

      <StatRow />

      {/* Charts row */}
      {canSee("analyst") && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <BrutalistPanel label="[ RỦI RO // PHÂN BỐ ]" className="p-3">
            <ResponsiveContainer width="100%" height={180}>
              <PieChart margin={{ top: 4, right: 4, left: 4, bottom: 4 }}>
                <Pie data={riskBuckets} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76}
                     label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                  {riskBuckets.map((_, i) => <Cell key={`rb-${i}`} fill={riskBuckets[i].color} stroke="#0A0A0A" />)}
                </Pie>
                <Tooltip contentStyle={{ background: "#0A0A0A", border: "2px solid var(--tw-colors-border-weak)" }} />
                <Legend wrapperStyle={{ color: "var(--tw-colors-text-muted)", fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </BrutalistPanel>

          <BrutalistPanel label="[ DETECTION // TÀN SỐ THEO CASE ]" className="p-3">
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={caseBar}>
                <XAxis dataKey="name" tick={{ fill: "var(--tw-colors-text-muted)" }} fontSize={10} />
                <YAxis domain={[0, 100]} tick={{ fill: "var(--tw-colors-text-muted)" }} fontSize={10} />
                <Tooltip contentStyle={{ background: "#0A0A0A", border: "2px solid var(--tw-colors-border-weak)" }}
                         itemStyle={{ color: ACCENT_GREEN }} />
                <Bar dataKey="rate" fill={ACCENT_GREEN}>
                  {caseBar.map((_, i) => <Cell key={`cb-${i}`} fill={ACCENT_GREEN} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </BrutalistPanel>
        </div>
      )}

      {/* Live injection feed */}
      {canSee("analyst") && (
        <BrutalistPanel label="[ LIVE FEED // EVENTS ]" className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[0.65rem] uppercase tracking-wider text-text-muted">
              {events.length} sự kiện · poll {POLL_MS}ms · role: {role}
            </p>
            <div className="flex items-center gap-2">
              <StatusBadge level={status?.running ? "SAFE" : "SAFE"}>
                {status?.running ? "INJECTING" : "IDLE"}
              </StatusBadge>
              <Button variant="ghost" size="sm" onClick={refresh} disabled={refreshing}>
                <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th>THỜI GIAN</th>
                  <th>TX</th>
                  <th>TỪ → ĐẾN</th>
                  <th>CASE</th>
                  <th className="text-right">GIÁ TRỊ</th>
                  <th>RỦI RO</th>
                  <th>VERDICT</th>
                </tr>
              </thead>
              <tbody>
                {events.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-text-secondary">Chưa có sự kiện.</td></tr>
                ) : events.map((e) => (
                  <tr key={e.tx_hash} className="border-b border-border-weak font-mono text-xs">
                    <td className="text-text-muted">{new Date(e.timestamp).toLocaleTimeString()}</td>
                    <td className="text-text-secondary">{e.tx_hash.slice(0, 10)}…</td>
                    <td>
                      <span className="text-accent-green">{formatAddress(e.from)}</span> →{" "}
                      <span className="text-accent-red">{formatAddress(e.to)}</span>
                    </td>
                    <td>
                      <span className={cn("font-black", e.is_threat ? "text-accent-red" : "text-accent-green")}>
                        {e.case_label}
                      </span>
                    </td>
                    <td className="text-right">{e.value_eth.toFixed(4)}</td>
                    <td>
                      <StatusBadge level={e.risk_score >= 80 ? "HIGH" : e.risk_score >= 40 ? "MEDIUM" : "LOW"}>
                        {e.risk_score.toFixed(0)}%
                      </StatusBadge>
                    </td>
                    <td>
                      {e.detected ? (
                        e.is_tp ? <Badge className="border-accent-green/20 bg-accent-green/10 text-accent-green">TP</Badge>
                        : e.is_fp ? <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">FP</Badge>
                        : <Badge className="border-accent-red/20 bg-accent-red/10 text-accent-red">ALERT</Badge>
                      ) : <span className="text-xs text-text-muted">OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BrutalistPanel>
      )}

      {/* Alerts table — analyst+ */}
      {canSee("analyst") && (
        <BrutalistPanel label="[ CẢNH BÁO // ALERTS ]" className="p-3">
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th>THỜI GIAN</th><th>VÍ</th><th>LOẠI</th><th>MỨC ĐỘ</th><th>THÔNG ĐIỆP</th>
                </tr>
              </thead>
              <tbody>
                {alerts.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-text-secondary">Không có cảnh báo.</td></tr>
                ) : alerts.map((a) => (
                  <tr key={(a as any).alert_id || a.id} className="border-b border-border-weak font-mono text-xs">
                    <td className="text-text-muted">{formatDate(new Date((a as any).detected_at || (a as any).created_at))}</td>
                    <td className="text-accent-green">{formatAddress((a as any).wallet_address)}</td>
                    <td className="text-text-secondary">{(a as any).alert_type}</td>
                    <td>
                      <StatusBadge level={(a as any).severity as any}>
                        {(a as any).severity}
                      </StatusBadge>
                    </td>
                    <td className="text-text-secondary">{(a as any).message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BrutalistPanel>
      )}

      {/* Blocked transfers — admin+ */}
      {canSee("admin") && (
        <BrutalistPanel label="[ BƯỚC CHẶN // BLOCKED TRANSFERS ]" className="p-3">
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th>THỜI GIAN</th><th>TX</th><th>TỪ → ĐẾN</th><th>GIÁ TRỊ</th><th>LÝ DO</th>
                </tr>
              </thead>
              <tbody>
                {blocked.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-text-secondary">Chưa có giao dịch bị chặn.</td></tr>
                ) : blocked.map((b, i) => (
                  <tr key={(b as any).tx_hash || i} className="border-b border-border-weak font-mono text-xs">
                    <td className="text-text-muted">{(b as any).timestamp || "-"}</td>
                    <td className="text-text-secondary">{(b as any).tx_hash || "-"}</td>
                    <td>
                      <span className="text-accent-green">{formatAddress((b as any).from_address)}</span> →{" "}
                      <span className="text-accent-red">{formatAddress((b as any).to_address)}</span>
                    </td>
                    <td className="text-right">{(b as any).value_eth ?? (b as any).amount_eth ?? "-"}</td>
                    <td className="text-accent-red">{(b as any).reason || "risk_threshold"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BrutalistPanel>
      )}

      {/* System_admin: seed + control panel */}
      {canSee("system_admin") && (
        <BrutalistPanel label="[ SYSTEM // SEED + CONTROLS ]" className="p-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[0.6rem] uppercase tracking-wider text-text-muted">SEED ACCOUNTS (IDEMPOTENT)</label>
              <div className="grid grid-cols-[repeat(20,1fr)] gap-1">
                {accounts.map((a) => (
                  <button key={a.address} title={a.address}
                    className="border border-border-weak bg-bg-elevated px-1 py-0.5 font-mono text-[0.6rem] text-text-primary hover:border-accent-green">
                    {a.address.slice(2, 8)}
                  </button>
                ))}
              </div>
              <p className="text-[0.65rem] text-text-secondary">
                {accounts.reduce((s, a) => s + (a.balance_eth ?? 0), 0).toFixed(2)} ETH tổng số dư seed.
              </p>
            </div>
            <div className="flex items-end">
              <Button
                variant={status?.running ? "destructive" : "default"}
                onClick={async () => {
                  await controlStressTest(status?.running ? { action: "stop" } : { action: "start", rate: 5 });
                  await refresh();
                }}
                className="border-2 font-black uppercase"
              >
                {status?.running ? <span>● DỪNG INJECT</span> : <span>▶ CHẠY INJECT</span>}
              </Button>
            </div>
          </div>
        </BrutalistPanel>
      )}

      {/* user: own wallet activity note */}
      {!canSee("analyst") && (
        <BrutalistPanel label="[ NGƯỜI DÙNG // TRUY CẬP HẠN CHẾ ]" className="p-3">
          <p className="text-sm text-text-secondary">
            Với quyền <b className="text-text-primary">{role}</b> bạn chỉ thấy tổng quan tài khoản.
            Chuyển lên <b className="text-accent-green">analyst</b> trở lên để xem feed/alerts/chặn.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {accounts.slice(0, 8).map((a) => (
              <div key={a.address} className="border border-border-weak bg-bg-elevated p-2">
                <span className="block font-mono text-xs text-text-primary">{formatAddress(a.address)}</span>
                <span className="block text-[0.65rem] text-text-muted">{a.balance_eth.toFixed(4)} ETH</span>
              </div>
            ))}
          </div>
        </BrutalistPanel>
      )}
    </div>
  );
}
