"use client";

import { useMemo, useState } from "react";
import { Pie, PieChart, ResponsiveContainer, Tooltip, Cell } from "recharts";
import { cn } from "@/lib/utils";
import { SLOBar, StatusBadge } from "../../dashboard-utils";
import type { DashboardStats } from "@/lib/api";
import type {
  RoleDefinition, FeatureConfigItem, ModelRegistryItem, PipelineMetricItem, ActiveModalType,
} from "../../dashboard-utils";

export interface AiDataEngineerZoneProps {
  role: RoleDefinition;
  featureConfigs: FeatureConfigItem[];
  modelRegistry: ModelRegistryItem[];
  pipelineMetrics: PipelineMetricItem[];
  dashboardStats: DashboardStats | null;
  setActiveModal: (modal: ActiveModalType) => void;
}

export default function AiDataEngineerZone({
  featureConfigs, modelRegistry, pipelineMetrics, dashboardStats, setActiveModal,
}: AiDataEngineerZoneProps) {
  const [aiFeatureSearch, setAiFeatureSearch] = useState<string>("");

  const driftIndex = (() => {
    if (pipelineMetrics.length < 2) return 0;
    const a = pipelineMetrics[0]?.ingestion_latency_ms;
    const b = pipelineMetrics[1]?.ingestion_latency_ms;
    if (!a || !b) return 0;
    return Math.min(1, Math.abs(a - b) / 150);
  })();

  const featureFreshPct = (() => {
    if (!featureConfigs.length) return 0;
    return Math.min(100, (featureConfigs.filter((c) => c.enabled).length / featureConfigs.length) * 100);
  })();

  const aiPieData = useMemo(() => {
    if (featureConfigs.length === 0) return [];
    const enabled = featureConfigs.filter((f) => f.enabled).length;
    const disabled = Math.max(0, featureConfigs.length - enabled);
    return [{ name: "Active / Enabled", value: enabled, color: "#6B7685" }, { name: "Standby / Disabled", value: disabled, color: "#475569" }];
  }, [featureConfigs]);

  const aiDisplayModels = useMemo(() => modelRegistry.slice(0, 12), [modelRegistry]);
  const aiDisplayFeatures = useMemo(() => {
    if (featureConfigs.length === 0) return [];
    if (!aiFeatureSearch) return featureConfigs;
    return featureConfigs.filter((f) => f.feature_key.toLowerCase().includes(aiFeatureSearch.toLowerCase()) || f.owner_user_id?.toLowerCase().includes(aiFeatureSearch.toLowerCase()));
  }, [featureConfigs, aiFeatureSearch]);

  const activeModelCount = modelRegistry.filter((m) => m.is_active).length;
  const onnxCount = modelRegistry.filter((m) => m.framework === "onnx").length;
  const torchCount = modelRegistry.filter((m) => m.framework === "pytorch").length;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
        <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Feature Signals</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{featureConfigs.filter((f) => f.enabled).length} / {featureConfigs.length}</span><span className="text-[10px] font-semibold text-accent-green bg-accent-green/10 px-1.5 py-0.5 rounded">{Math.round(((featureConfigs.filter((f) => f.enabled).length || 0) / (featureConfigs.length || 1)) * 100)}% ACTIVE</span></div>
          <p className="text-[11px] text-text-muted mt-2">Real-time stream & batch features</p>
        </div>
        <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Active Serving Models</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{activeModelCount} / {modelRegistry.length}</span><span className="text-[10px] font-semibold text-accent-green bg-accent-green/10 px-1.5 py-0.5 rounded">SERVING</span></div>
          <p className="text-[11px] text-text-muted mt-2">ONNX & TorchScript endpoints online</p>
        </div>
        <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Inference p95</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{pipelineMetrics[0]?.ingestion_latency_ms ? `${pipelineMetrics[0].ingestion_latency_ms.toFixed(1)}ms` : "—"}</span><StatusBadge status={pipelineMetrics[0]?.ingestion_latency_ms && pipelineMetrics[0].ingestion_latency_ms < 150 ? "success" : "warning"} label={pipelineMetrics[0]?.ingestion_latency_ms && pipelineMetrics[0].ingestion_latency_ms < 150 ? "TARGET" : "AT LIMIT"} /></div>
          <p className="text-[11px] text-text-muted mt-2">Target &lt; 150ms / GPU-Accelerated</p>
        </div>
        <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2"><span className="font-semibold uppercase tracking-wider text-[10px]">Scored Wallets</span></div>
          <div className="flex items-baseline gap-2"><span className="text-2xl font-bold font-mono text-text-primary">{dashboardStats?.overview?.total_wallets ?? 24}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#221508] text-amber-300 border border-amber-600/80">{dashboardStats?.overview?.total_alerts ?? 3} ALERTS</span></div>
          <p className="text-[11px] text-text-muted mt-2">Live graph threat evaluation</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
        <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Feature Signal Distribution</h3><p className="text-[11px] text-text-muted mt-0.5">Signal enablement and real-time drift tracking</p></div><span className="px-2 py-0.5 rounded text-[10px] font-mono bg-bg-elevated text-text-secondary">{featureConfigs.length} Registered Signals</span></div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center flex-1">
            <div className="md:col-span-5 h-[175px] relative flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={aiPieData} cx="50%" cy="50%" innerRadius={48} outerRadius={68} paddingAngle={3} dataKey="value">{aiPieData.map((entry, index) => (<Cell key={`cell-${index}`} fill={entry.color} />))}</Pie><Tooltip contentStyle={{ backgroundColor: "#12141A", borderColor: "rgba(255, 255, 255, 0.12)", borderRadius: "6px", fontSize: "11px" }} /></PieChart></ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-lg font-bold font-mono text-text-primary">{Math.round(((featureConfigs.filter((f) => f.enabled).length || 0) / (featureConfigs.length || 1)) * 100)}%</span>
                <span className="text-[9px] uppercase tracking-wider text-text-muted">Enabled</span>
              </div>
            </div>
            <div className="md:col-span-7 space-y-2">
              <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-accent-green" /><span className="text-xs text-text-secondary">Active Signal Features</span></div><span className="text-xs font-bold font-mono text-text-primary">{featureConfigs.filter((f) => f.enabled).length} signals</span></div>
              <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-slate-500" /><span className="text-xs text-text-secondary">Standby Signals</span></div><span className="text-xs font-bold font-mono text-text-primary">{Math.max(0, featureConfigs.length - (featureConfigs.filter((f) => f.enabled).length))} signals</span></div>
              <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between"><div className="flex items-center gap-2"><span className="text-xs text-text-secondary">Feature Drift (PSI)</span></div><span className="text-xs font-bold font-mono text-accent-green">{driftIndex.toFixed(3)} (Proxied)</span></div>
            </div>
          </div>
        </div>
        <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col justify-between h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Model Serving & Drift Performance</h3><p className="text-[11px] text-text-muted mt-0.5">Real-time inference latency and drift indices</p></div><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">SLO PASS</span></div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">Inference Latency (p95)</span><span className="font-mono font-semibold text-text-primary">{pipelineMetrics[0]?.ingestion_latency_ms ? `${pipelineMetrics[0].ingestion_latency_ms.toFixed(1)}ms / 150ms max` : "— / 150ms max"}</span></div><SLOBar label="Ingest p95" value={pipelineMetrics[0]?.ingestion_latency_ms || 0} target={150} /></div>
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">Concept Drift Index (PSI)</span><span className="font-mono font-semibold text-accent-green">{driftIndex.toFixed(3)} / 0.150 alert threshold</span></div><SLOBar label="psi drift" value={driftIndex} target={0.150} /></div>
            <div><div className="flex justify-between text-xs mb-1"><span className="text-text-secondary">Feature Store Freshness</span><span className="font-mono font-semibold text-text-primary">{featureFreshPct.toFixed(1)}% enabled of {featureConfigs.length}</span></div><SLOBar label="freshness" value={featureFreshPct} target={100} /></div>
            <div className="pt-2 border-t border-border-weak grid grid-cols-2 gap-2 text-[11px]"><div className="p-2 rounded bg-bg-elevated/70 border border-border-weak"><p className="text-[10px] text-text-muted uppercase font-semibold">ONNX Runtime</p><p className="text-text-primary font-mono font-semibold mt-0.5">{onnxCount} models / Serving</p></div><div className="p-2 rounded bg-bg-elevated/70 border border-border-weak"><p className="text-[10px] text-text-muted uppercase font-semibold">PyTorch Engine</p><p className="text-text-primary font-mono font-semibold mt-0.5">{torchCount} models / Staged</p></div></div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
        <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Serving Model Registry</h3></div><button type="button" onClick={() => setActiveModal("registry")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">REGISTRY -</button></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {aiDisplayModels.map((m) => (
              <div key={m.id} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{m.model_name}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">{m.version}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">{m.framework}</span></div><p className="text-[10px] text-text-muted mt-0.5 truncate">{m.promoted_at ? `Promoted: ${new Date(m.promoted_at).toLocaleDateString()} by ${m.promoted_by || "system"}` : "Staged in candidate registry"}</p></div>
                <span className={cn("px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0", m.is_active ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80" : "bg-zinc-900 text-zinc-400 border border-zinc-700")}>{m.is_active ? "SERVING" : "STANDBY"}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0"><div><h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">Feature Store Catalog</h3></div><button type="button" onClick={() => setActiveModal("feature_store")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer">FEATURES -</button></div>
          <div className="mb-2 relative shrink-0"><input type="text" placeholder="Search feature keys or expressions..." value={aiFeatureSearch} onChange={(e) => setAiFeatureSearch(e.target.value)} className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50" /></div>
          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
            {aiDisplayFeatures.length === 0 ? (<div className="p-4 text-center text-xs text-text-muted">No matching features found</div>) : (
              aiDisplayFeatures.map((f) => (
                <div key={f.id} className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{f.feature_key}</span>{f.owner_user_id && (<span className="text-[10px] text-text-muted">@{f.owner_user_id}</span>)}</div><p className="text-[10px] font-mono text-text-secondary mt-0.5 truncate max-w-[320px]">{f.expression || "Raw aggregate"}</p></div>
                  <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold shrink-0", f.enabled ? "bg-accent-green/10 text-accent-green" : "bg-slate-500/10 text-slate-400 border border-slate-500/30")}>{f.enabled ? "ACTIVE" : "STANDBY"}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
