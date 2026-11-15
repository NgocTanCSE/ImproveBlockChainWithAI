"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { FeatureConfigItem } from "../dashboard-utils";

export default function FeatureStorePanel({ featureConfigs }: { featureConfigs?: FeatureConfigItem[] }) {
  const [search, setSearch] = useState<string>("");
  const filtered = useMemo(() => {
    if (!search) return featureConfigs ?? [];
    const q = search.toLowerCase();
    return (featureConfigs ?? []).filter((f) => f.feature_key.toLowerCase().includes(q) || (f.expression && f.expression.toLowerCase().includes(q)));
  }, [featureConfigs, search]);
  return (
    <div className="flex flex-col gap-4"><div className="relative"><input type="text" placeholder="Search feature keys, expressions, or owners..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-lg px-10 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50" /></div>
      <div className="divide-y divide-border-weak border border-border-weak rounded-lg overflow-hidden">
        {filtered.length === 0 ? (<div className="p-8 text-center text-xs text-text-muted">No features found</div>) : (
          filtered.map((f) => (
            <div key={f.id} className="p-3 flex items-center justify-between gap-3 text-xs bg-bg-elevated/30 hover:bg-bg-elevated/60 transition-colors">
              <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{f.feature_key}</span>{f.owner_user_id && (<span className="text-[10px] text-text-muted">@{f.owner_user_id}</span>)}</div><p className="text-[11px] font-mono text-text-secondary mt-0.5 truncate max-w-[400px]">{f.expression || "Raw aggregate"}</p></div>
              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold shrink-0", f.enabled ? "bg-accent-green/10 text-accent-green" : "bg-slate-500/10 text-slate-400 border border-slate-500/30")}>{f.enabled ? "ACTIVE" : "STANDBY"}</span>
            </div>
          ))
        )}
      </div>
      <div className="text-[11px] text-text-muted">{filtered.length} of {featureConfigs?.length || 0} features</div>
    </div>
  );
}
