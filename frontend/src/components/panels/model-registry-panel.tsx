"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { ModelRegistryItem } from "../dashboard-utils";

import { Zone, ZoneBody } from "@/components/ui/zone";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

export default function ModelRegistryPanel({ modelRegistry }: { modelRegistry?: ModelRegistryItem[] }) {
  const [search, setSearch] = useState<string>("");
  const filtered = useMemo(() => {
    if (!search) return modelRegistry ?? [];
    const q = search.toLowerCase();
    return (modelRegistry ?? []).filter((m) => m.model_name.toLowerCase().includes(q) || m.version.toLowerCase().includes(q) || m.framework.toLowerCase().includes(q));
  }, [modelRegistry, search]);

  return (
    <Zone label="MODEL REGISTRY">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="relative">
          <Input placeholder="Search models, versions, or frameworks..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-7" />
          <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
        </div>

        <div className="border border-frame rounded-none overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs font-mono text-ghost">NO MODELS FOUND IN THE REGISTRY</div>
          ) : (
            <div className="divide-y divide-frame">
              {filtered.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 p-3 text-xs bg-panel hover:bg-elev/40 transition-colors">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-phosphor truncate">{m.model_name}</span>
                      <span className="px-1.5 py-0.5 rounded-none text-[9px] font-mono uppercase bg-panel text-dim border border-frame">{m.version}</span>
                      <span className="px-1.5 py-0.5 rounded-none text-[9px] font-mono uppercase bg-panel text-dim border border-frame">{m.framework}</span>
                    </div>
                    <p className="text-[11px] text-ghost mt-0.5 truncate">
                      {m.promoted_at ? `Promoted ${new Date(m.promoted_at).toLocaleDateString()} by ${m.promoted_by || "system"}` : "Staged in candidate registry"}
                    </p>
                  </div>
                  <span className={cn(
                    "px-2 py-0.5 rounded-none text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 border",
                    m.is_active ? "bg-hazard-glass text-hazard border-hazard-hair" : "bg-hair/40 text-ghost border-frame"
                  )}>
                    {m.is_active ? "SERVING" : "STANDBY"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="text-[11px] text-ghost font-mono">
          {filtered.length} of {modelRegistry?.length || 0} MODELS REGISTERED
        </div>
      </ZoneBody>
    </Zone>
  );
}