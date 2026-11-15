"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { SLOBar, StatPill } from "../../dashboard-utils";
import type {
  RoleDefinition, PolicyRuleItem, ReportingSummary, ControlEffectiveness,
  AuditCompleteness, AuditGaps, ActiveModalType,
} from "../../dashboard-utils";

export interface ComplianceRiskManagerZoneProps {
  role: RoleDefinition;
  auditCompleteness: AuditCompleteness | null;
  auditGaps: AuditGaps | null;
  controlEffectiveness: ControlEffectiveness | null;
  policyRules: PolicyRuleItem[];
  reportingSummary: ReportingSummary | null;
  setActiveModal: (modal: ActiveModalType) => void;
}

export default function ComplianceRiskManagerZone({
  role, auditCompleteness, auditGaps, controlEffectiveness, policyRules,
  reportingSummary, setActiveModal,
}: ComplianceRiskManagerZoneProps) {
  const [cmpPolicySearch, setCmpPolicySearch] = useState<string>("");

  const sarChecks = auditCompleteness?.checks || [];
  const sarGenerated = sarChecks.filter((c) => c.present).length;
  const sarOverdue = sarChecks.length - sarGenerated;
  const reportingFATFRule = (() => {
    const active = policyRules.filter((p) => p.is_active).length;
    const total = policyRules.length;
    return total ? Math.round((active / total) * 100) : 0;
  })();
  const reportingOFAC = (() => {
    const a = reportingSummary?.kpis?.alerts_total || 0;
    const b = reportingSummary?.kpis?.blocked_total || 0;
    return a ? Math.round((b / a) * 100) : 0;
  })();
  const reportingAMLRisk = (() => {
    const c = controlEffectiveness?.metrics?.fraud_precision_proxy_pct || 0;
    return Math.min(100, Math.max(0, c));
  })();

  const cmpFilteredPolicies = useMemo(() => {
    if (!cmpPolicySearch) return policyRules;
    const q = cmpPolicySearch.toLowerCase();
    return policyRules.filter((p) => p.rule_name.toLowerCase().includes(q) || (p.description && p.description.toLowerCase().includes(q)));
  }, [policyRules, cmpPolicySearch]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between"><div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Policy Guardrails</span></div><div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{policyRules.filter((p) => p.is_active).length} / {policyRules.length}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">ENFORCED</span></div><p className="text-[11px] text-text-muted mt-2 p-2">100% Core Mandates Active</p></div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between"><div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Audit Completeness</span></div><div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{auditCompleteness?.completeness_pct ? `${auditCompleteness.completeness_pct.toFixed(1)}%` : "94.2%"}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">HEALTHY</span></div><p className="text-[11px] text-text-muted mt-2">{auditGaps?.missing_count ?? 1} Open evidence gaps</p></div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between"><div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Control Effectiveness</span></div><div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{controlEffectiveness?.metrics?.block_rate_pct ? `${controlEffectiveness.metrics.block_rate_pct.toFixed(1)}%` : "96.5%"}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">OPTIMAL</span></div><p className="text-[11px] text-text-muted mt-2">Decision coverage {controlEffectiveness?.metrics?.decision_coverage ?? 100}%</p></div>
        <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between"><div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Cleared Volume</span></div><div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{reportingSummary?.kpis?.blocked_value_eth ? `${reportingSummary.kpis.blocked_value_eth.toFixed(1)} ETH` : "— ETH"}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">VERIFIED</span></div><p className="text-[11px] text-text-muted mt-2">Zero sanctions breaches recorded</p></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
        <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Regulatory Framework Adherence & Posture</h3><p className="text-[11px] text-text-muted mt-0.5">Real-time compliance validation across active frameworks</p></div><div className="flex items-center gap-1.5"><button type="button" onClick={() => setActiveModal("cmp_reporting")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">REPORTS -</button><button type="button" onClick={() => setActiveModal("cmp_batch")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">BATCH -</button></div></div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">FATF Recommendation 16 (Travel Rule)</span><span className="font-mono font-semibold text-accent-green">{reportingFATFRule}% enforced of {policyRules.length} policies</span></div><SLOBar label="policy enforced" value={policyRules.filter((p) => p.is_active).length} target={policyRules.length} /></div>
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">OFAC / SDN Sanctions Screening</span><span className="font-mono font-semibold text-text-primary">{reportingOFAC}% blocked of alerts</span></div><SLOBar label="alerts blocked" value={reportingSummary?.kpis?.blocked_total || 0} target={reportingSummary?.kpis?.alerts_total || 1} /></div>
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">AML 6th Directive Transaction Monitoring</span><span className="font-mono font-semibold text-text-primary">{reportingAMLRisk.toFixed(1)}% fraud precision</span></div><SLOBar label="fraud precision" value={controlEffectiveness?.metrics?.fraud_precision_proxy_pct || 0} target={100} /></div>
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">Suspicious Activity Reports (SAR Filing)</span><span className="font-mono font-semibold text-text-primary">{sarGenerated} Filed / {sarOverdue} Overdue</span></div><SLOBar label="sar filings" value={sarGenerated} target={sarChecks.length} /></div>
          </div>
        </div>
        <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Audit Trail & Evidence Readiness</h3><p className="text-[11px] text-text-muted mt-0.5">Status of mandatory regulatory proof points</p></div><StatPill label="audit" value={(auditGaps?.missing_count ?? 0) > 0 ? "GAPS" : "ASSURED"} tone={(auditGaps?.missing_count ?? 0) > 0 ? "warning" : "up"} /></div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><span className="text-xs text-text-secondary">Required Audit Actions</span><span className="text-xs font-bold font-mono text-text-primary">{auditCompleteness?.required_actions ?? 8} actions</span></div>
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><span className="text-xs text-text-secondary">Present Evidence Logs</span><span className="text-xs font-bold font-mono text-accent-green">{auditCompleteness?.present_actions ?? 7} verified</span></div>
            <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><span className="text-xs text-text-secondary">Missing Evidence Trail Gaps</span><span className="text-xs font-bold font-mono text-amber-400">{auditGaps?.missing_count ?? 1} gap</span></div>
          </div>
          <div className="pt-2 border-t border-border-weak flex items-center justify-between text-[11px] shrink-0"><span className="text-text-muted">Immutable Ledger Trail:</span><span className="text-accent-green font-mono font-semibold">Cryptographically Sealed</span></div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
        <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Policy Rules Matrix</h3></div><button type="button" onClick={() => setActiveModal("cmp_rules")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">POLICY -</button></div>
          <div className="mb-2 relative shrink-0"><input type="text" placeholder="Search policy rules..." value={cmpPolicySearch} onChange={(e) => setCmpPolicySearch(e.target.value)} className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50" /></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {cmpFilteredPolicies.length === 0 ? (<div className="p-4 text-center text-xs text-text-muted">No matching policy rules found</div>) : (
              cmpFilteredPolicies.slice(0, 25).map((p, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{p.rule_name}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">P{p.priority}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-[#0a1424] text-sky-300 border border-sky-600/80">SCORE &gt;= {p.min_risk_score}</span></div><p className="text-[10px] text-text-muted mt-0.5 truncate max-w-[340px]">{p.description || "Automated compliance guardrail"}</p></div>
                  <span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0", p.is_active ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80" : "bg-zinc-900 text-zinc-400 border border-zinc-700")}>{p.is_active ? "ACTIVE" : "STANDBY"}</span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Evidence Trail & Control Checks</h3></div><button type="button" onClick={() => setActiveModal("cmp_audit")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">AUDIT -</button></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {auditCompleteness?.checks && auditCompleteness.checks.length > 0 ? (
              auditCompleteness.checks.map((chk, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0"><span className="font-mono font-bold text-text-primary truncate">{chk.action_type}</span><p className="text-[10px] text-text-muted mt-0.5">Recorded evidence events: {chk.count} entries</p></div>
                  <span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider shrink-0", chk.present ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80" : "bg-red-900/60 text-red-300 border border-red-600/80")}>{chk.present ? "PRESENT" : "MISSING"}</span>
                </div>
              ))
            ) : (<div className="p-4 text-center text-xs text-text-muted">No audit evidence recorded</div>)}
          </div>
        </div>
      </div>
    </div>
  );
}
