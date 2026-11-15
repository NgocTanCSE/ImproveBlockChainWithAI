"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { ModelRegistryItem } from "../dashboard-utils";

export default function ModelRegistryPanel({ modelRegistry }: { modelRegistry?: ModelRegistryItem[] }) {
  const [search, setSearch] = useState<string>("");
  const filtered = useMemo(() => {
    if (!search) return modelRegistry ?? [];
    const q = search.toLowerCase();
    return (modelRegistry ?? []).filter((m) => m.model_name.toLowerCase().includes(q) || m.version.toLowerCase().includes(q) || m.framework.toLowerCase().includes(q));
  }, [modelRegistry, search]);
  return (
    <div className="flex flex-col gap-4"><div className="relative"><input type="text" placeholder="Search models, versions, or frameworks..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-lg px-10 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-blue/50" /></div>
      <div className="divide-y divide-border-weak border border-border-weak rounded-lg overflow-hidden">
        {filtered.length === 0 ? (<div className="p-8 text-center text-xs text-text-muted">No models found</div>) : (
          filtered.map((m) => (
            <div key={m.id} className="p-3 flex items-center justify-between gap-3 text-xs bg-bg-elevated/30 hover:bg-bg-elevated/60 transition-colors">
              <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono font-bold text-text-primary truncate">{m.model_name}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">{m.version}</span><span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">{m.framework}</span></div><p className="text-[11px] text-text-muted mt-0.5 truncate">{m.promoted_at ? `Promoted ${new Date(m.promoted_at).toLocaleDateString()} by ${m.promoted_by || "system"}` : "Staged in candidate registry"}</p></div>
              <span className={cn("px-2 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider shrink-0", m.is_active ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80" : "bg-zinc-900 text-zinc-400 border border-zinc-700")}>{m.is_active ? "SERVING" : "STANDBY"}</span>
            </div>
          ))
        )}
      </div>
      <div className="text-[11px] text-text-muted">{filtered.length} of {modelRegistry?.length || 0} models</div>
    </div>
  );
}
