"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { FeatureConfigItem } from "../dashboard-utils";
import { formatDateTime } from "../dashboard-utils";

import { Zone, ZoneBody } from "@/components/ui/zone";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";

export default function FeatureStorePanel({ featureConfigs }: { featureConfigs?: FeatureConfigItem[] }) {
  const [search, setSearch] = useState<string>("");
  const [selected, setSelected] = useState<FeatureConfigItem | null>(null);

  const filtered = useMemo(() => {
    if (!search) return featureConfigs ?? [];
    const q = search.toLowerCase();
    return (featureConfigs ?? []).filter((f) => f.feature_key.toLowerCase().includes(q) || (f.expression && f.expression.toLowerCase().includes(q)));
  }, [featureConfigs, search]);

  return (
    <>
      <Zone label="FEATURE STORE">
        <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
          <div className="relative shrink-0">
            <Input placeholder="Search feature keys, expressions, or owners..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-7" />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>

          <div className="shrink-0 border border-frame rounded-none">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-xs font-mono text-ghost">NO FEATURES MATCH THE QUERY</div>
            ) : (
              <div className="divide-y divide-frame">
                {filtered.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-3 p-3 text-xs bg-panel hover:bg-elev/40 transition-colors">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-phosphor truncate">{f.feature_key}</span>
                        {f.owner_user_id && <span className="text-[10px] text-ghost">@{f.owner_user_id}</span>}
                      </div>
                      <p className="text-[11px] font-mono text-dim mt-0.5 truncate max-w-[400px]">{f.expression || "Raw aggregate"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-none text-[10px] font-mono font-bold uppercase tracking-wider border",
                          f.enabled ? "bg-hazard-glass text-hazard border-hazard-hair" : "bg-hair/40 text-ghost border-frame"
                        )}
                      >
                        {f.enabled ? "ACTIVE" : "STANDBY"}
                      </span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(f)}>
                        VIEW
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="shrink-0 text-[11px] text-ghost font-mono">
            {filtered.length} of {featureConfigs?.length || 0} FEATURES INDEXED
          </div>
        </ZoneBody>
      </Zone>

      <DetailDialog
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.feature_key : "FEATURE"}
        subtitle={selected ? (selected.enabled ? "ACTIVE" : "STANDBY") : undefined}
      >
        {selected ? (
          <div>
            <DetailRow label="Feature key" value={selected.feature_key} />
            <DetailRow label="Status" value={selected.enabled ? "ACTIVE" : "STANDBY"} hazard={selected.enabled} />
            <DetailRow label="Expression" value={selected.expression || "Raw aggregate"} />
            <DetailRow label="Owner" value={selected.owner_user_id || "system"} />
            <DetailRow label="Updated" value={selected.updated_at ? formatDateTime(selected.updated_at) : "—"} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}