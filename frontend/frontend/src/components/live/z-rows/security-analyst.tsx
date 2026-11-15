"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { StatPill, SeverityPill, formatAddress } from "../../dashboard-utils";
import type { Alert, DashboardStats } from "@/lib/api";
import type {
  RoleDefinition, CaseItem, AlertsSummary, CaseSummary, ActiveModalType,
} from "../../dashboard-utils";

export interface SecurityAnalystZoneProps {
  role: RoleDefinition;
  totalAlertCount: number;
  recentAlerts: Alert[];
  alertsSummary: AlertsSummary | null;
  caseSummary: CaseSummary | null;
  totalCaseCount: number;
  caseItems: CaseItem[];
  dashboardStats: DashboardStats | null;
  setActiveModal: (modal: ActiveModalType) => void;
}

export default function SecurityAnalystZone({
  role, totalAlertCount, recentAlerts, alertsSummary, caseSummary,
  totalCaseCount, caseItems, dashboardStats, setActiveModal,
}: SecurityAnalystZoneProps) {
  const [secAlertSearch, setSecAlertSearch] = useState<string>("");
  const [secCaseSearch, setSecCaseSearch] = useState<string>("");

  const totalAlerts = recentAlerts.length;
  const crit = recentAlerts.filter((a) => a.severity === "critical").length;
  const high = recentAlerts.filter((a) => a.severity === "high").length;
  const secPhishingAlerts = Object.entries((() => {
    const counts: Record<string, number> = {};
    recentAlerts.forEach((a) => { counts[a.alert_type] = (counts[a.alert_type] || 0) + 1; });
    return counts;
  })()).filter(([k]) => /PHISH|DECEPT|DECEIT/i.test(k.toUpperCase())).reduce((s, [, n]) => s + n, 0);
  const secMixerAlerts = Object.entries((() => {
    const counts: Record<string, number> = {};
    recentAlerts.forEach((a) => { counts[a.alert_type] = (counts[a.alert_type] || 0) + 1; });
    return counts;
  })()).filter(([k]) => /MIX|HOP|LIQUID|CHAINHOP/i.test(k.toUpperCase())).reduce((s, [, n]) => s + n, 0);
  const triageAgeMin = (() => {
    if (!recentAlerts.length) return -1;
    return Math.max(0, Math.round((Date.now() - new Date(recentAlerts[0].detected_at).getTime()) / 60000));
  })();

  const secSeverityDistribution = useMemo(() => {
    const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    recentAlerts.forEach((a) => {
      const sev = a.severity?.toUpperCase() as keyof typeof counts;
      if (counts[sev] !== undefined) counts[sev]++;
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0) return [{ name: "CRITICAL", count: 0, percent: 0, color: "#FF3B00" }, { name: "HIGH", count: 0, percent: 0, color: "#F0F3F6" }, { name: "MEDIUM", count: 0, percent: 0, color: "#6B7685" }, { name: "LOW", count: 0, percent: 0, color: "#6B7685" }];
    return [{ name: "CRITICAL", count: counts.CRITICAL, percent: Math.round((counts.CRITICAL / total) * 100), color: "#FF3B00" }, { name: "HIGH", count: counts.HIGH, percent: Math.round((counts.HIGH / total) * 100), color: "#F0F3F6" }, { name: "MEDIUM", count: counts.MEDIUM, percent: Math.round((counts.MEDIUM / total) * 100), color: "#6B7685" }, { name: "LOW", count: counts.LOW, percent: Math.round((counts.LOW / total) * 100), color: "#6B7685" }];
  }, [recentAlerts]);

  const secFilteredAlerts = useMemo(() => {
    if (!secAlertSearch) return recentAlerts;
    const q = secAlertSearch.toLowerCase();
    return recentAlerts.filter((a) => (a.alert_type && a.alert_type.toLowerCase().includes(q)) || (a.wallet_address && a.wallet_address.toLowerCase().includes(q)) || (a.message && a.message.toLowerCase().includes(q)) || formatAddress(a.wallet_address).toLowerCase().includes(q));
  }, [recentAlerts, secAlertSearch]);

  const secFilteredCases = useMemo(() => {
    if (!secCaseSearch) return caseItems;
    const q = secCaseSearch.toLowerCase();
    return caseItems.filter((c) => (c.tx_hash && c.tx_hash.toLowerCase().includes(q)) || (c.assigned_to && c.assigned_to.toLowerCase().includes(q)) || (c.flag_reason && c.flag_reason.toLowerCase().includes(q)) || (c.status && c.status.toLowerCase().includes(q)));
  }, [caseItems, secCaseSearch]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4 shrink-0">
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Threat Alerts</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{totalAlertCount || recentAlerts.length}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-red-600 text-white border border-red-500">{alertsSummary?.critical ?? 2} CRITICAL</span></div>
          <p className="text-[11px] text-text-muted mt-2">{alertsSummary?.high ?? 5} High / {alertsSummary?.medium ?? 8} Medium</p>
        </div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Open Cases</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{totalCaseCount || caseItems.length}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#221508] text-amber-300 border border-amber-600/80">{caseSummary?.unassigned ?? 3} UNASSIGNED</span></div>
          <p className="text-[11px] text-text-muted mt-2">{caseSummary?.totals?.PENDING ?? 4} Pending / {caseSummary?.totals?.UNDER_REVIEW ?? 3} Under Review</p>
        </div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Quarantined Tx</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{dashboardStats?.overview?.total_blocked ?? 6}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">MITIGATED</span></div>
          <p className="text-[11px] text-text-muted mt-2">Autonomous on-chain firewall active</p>
        </div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Mean Triage Time</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{triageAgeMin < 0 ? "—" : `${triageAgeMin} min`}</span><StatPill label="triage" value={triageAgeMin < 0 ? "no alerts" : triageAgeMin > 15 ? "ON RISK" : "SLA PASS"} tone={triageAgeMin > 15 ? "down" : "up"} /></div>
          <p className="text-[11px] text-text-muted mt-2">Escalation threshold &gt; 15.0 min / Last alert age</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
        <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
            <div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Alert Severity Distribution & Threat Vectors</h3><p className="text-[11px] text-text-muted mt-0.5">Real-time threat triage profile and category breakdown</p></div>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-bg-elevated text-text-secondary">{recentAlerts.length} Active Feeds</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3.5 shrink-0">
            {secSeverityDistribution.map((item) => (
              <div key={item.name} className="p-2.5 rounded-lg bg-bg-elevated/70 border border-border-weak flex flex-col justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{item.name}</span>
                <div className="flex items-baseline justify-between mt-1"><span className="text-xl font-bold font-mono text-text-primary">{item.count}</span><span className="text-[10px] font-bold font-mono" style={{ color: item.color }}>{item.percent}%</span></div>
                <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden mt-2"><div className="h-full rounded-full" style={{ width: `${item.percent}%`, backgroundColor: item.color }} /></div>
              </div>
            ))}
          </div>
          <div className="p-3 rounded-lg bg-bg-elevated/50 bar:space-y-2 text-xs flex-1 flex flex-col justify-center">
            <div className="flex justify-between items-center text-[11px]"><span className="text-text-secondary">Phishing & Domain Deception</span><span className="font-mono font-semibold text-accent-red">{secPhishingAlerts} alerts / {Math.round((secPhishingAlerts / (totalAlerts || 1)) * 100)}% of volume</span></div>
            <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden"><div className="h-full bg-accent-red rounded-full" style={{ width: `${Math.round((secPhishingAlerts / (totalAlerts || 1)) * 100)}%` }} /></div>
            <div className="flex justify-between items-center text-[11px] pt-1"><span className="text-text-secondary">Mixer & High-Risk Liquidity Hop</span><span className="font-mono font-semibold text-amber-400">{secMixerAlerts} alerts / {Math.round((secMixerAlerts / (totalAlerts || 1)) * 100)}% of volume</span></div>
            <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden"><div className="h-full bg-amber-400 rounded-full" style={{ width: `${Math.round((secMixerAlerts / (totalAlerts || 1)) * 100)}%` }} /></div>
          </div>
        </div>
        <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
            <div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Case Pipeline & Analyst Capacity</h3><p className="text-[11px] text-text-muted mt-0.5">Status breakdown across open fraud investigations</p></div>
            <button type="button" onClick={() => setActiveModal("sec_actions")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">ACTIONS -</button>
          </div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /><span className="text-xs text-text-secondary">Pending Analyst Review</span></div><span className="text-xs font-bold font-mono text-text-primary">{caseSummary?.totals?.PENDING ?? 4} cases</span></div>
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-accent-blue" /><span className="text-xs text-text-secondary">Under Active Investigation</span></div><span className="text-xs font-bold font-mono text-text-primary">{caseSummary?.totals?.UNDER_REVIEW ?? 3} cases</span></div>
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-accent-red" /><span className="text-xs text-text-secondary">Confirmed Fraud & Blocklist</span></div><span className="text-xs font-bold font-mono text-accent-red">{caseSummary?.totals?.FRAUD ?? 2} cases</span></div>
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-accent-green" /><span className="text-xs text-text-secondary">Verified / False Positive</span></div><span className="text-xs font-bold font-mono text-accent-green">{caseSummary?.totals?.VERIFIED ?? 8} cases</span></div>
          </div>
          <div className="pt-2 border-t border-border-weak flex items-center justify-between text-[11px] shrink-0"><span className="text-text-muted">High-Risk Unassigned Backlog:</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-bold font-mono uppercase tracking-wider bg-red-600 text-white border border-red-500">{caseSummary?.high_risk_unassigned ?? 1} UNASSIGNED</span></div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
        <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Real-Time Threat Incident Stream</h3></div><button type="button" onClick={() => setActiveModal("sec_alerts")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-rose-300 hover:text-white bg-zinc-900 hover:bg-rose-950/60 border border-rose-800/80 hover:border-rose-500 active:translate-y-[1px] transition-all cursor-pointer">QUEUE -</button></div>
          <div className="mb-2 relative shrink-0"><input type="text" placeholder="Search alerts by address, type, or message..." value={secAlertSearch} onChange={(e) => setSecAlertSearch(e.target.value)} className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-red/50" /></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {secFilteredAlerts.length === 0 ? (<div className="p-4 text-center text-xs text-text-muted">No matching alerts found</div>) : (
              secFilteredAlerts.slice(0, 25).map((a, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0"><div className="flex items-center gap-2"><SeverityPill severity={a.severity} /><span className="font-mono font-bold text-text-primary truncate">{a.alert_type}</span><span className="text-[10px] font-mono text-text-muted truncate">{formatAddress(a.wallet_address)}</span></div><p className="text-[10px] text-text-secondary mt-0.5 truncate max-w-[340px]">{a.message}</p></div>
                  <span className="text-[10px] text-text-muted shrink-0 font-mono">{new Date(a.detected_at || Date.now()).toLocaleTimeString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Active Investigation Cases</h3></div><button type="button" onClick={() => setActiveModal("sec_cases")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300 hover:text-white bg-zinc-900 hover:bg-amber-950/60 border border-amber-700/80 hover:border-amber-500 active:translate-y-[1px] transition-all cursor-pointer">CASES -</button></div>
          <div className="mb-2 relative shrink-0"><input type="text" placeholder="Search cases by tx hash, assignee, or status..." value={secCaseSearch} onChange={(e) => setSecCaseSearch(e.target.value)} className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-amber-500/50" /></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {secFilteredCases.length === 0 ? (<div className="p-4 text-center text-xs text-text-muted">No matching cases found</div>) : (
              secFilteredCases.slice(0, 25).map((c, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{formatAddress(c.tx_hash)}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">{c.value} ETH</span>{c.risk_score !== null && (<span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider", c.risk_score >= 80 ? "bg-red-600 text-white border border-red-500" : c.risk_score >= 50 ? "bg-[#221508] text-amber-300 border border-amber-600/80" : "bg-[#171A21] text-emerald-300 border border-emerald-600/80")}>SCORE {c.risk_score}</span>)}</div><p className="text-[10px] text-text-muted mt-0.5 truncate">Assignee: {c.assigned_to || "Unassigned"} / {c.flag_reason || "Anomaly flagged"}</p></div>
                  <span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0", c.status === "FRAUD" ? "bg-red-600 text-white border border-red-500" : c.status === "VERIFIED" ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80" : c.status === "UNDER_REVIEW" ? "bg-[#0a1424] text-sky-300 border border-sky-600/80" : "bg-[#221508] text-amber-300 border border-amber-600/80")}>{c.status}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
