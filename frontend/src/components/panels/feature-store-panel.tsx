"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { FeatureConfigItem } from "../dashboard-utils";
import { formatDateTime } from "../dashboard-utils";

import { Panel } from "@/components/dashboard/dash-primitives";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Cpu, Search } from "lucide-react";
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
      <Panel
        padded={false}
        toolbar={
          <>
            <div className="relative min-w-[240px] flex-1">
              <Input placeholder="Search feature keys, expressions, or owners" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-dim" />
            </div>
            <span className="font-mono text-[12px] text-ghost">
              {filtered.length} of {featureConfigs?.length || 0} indexed
            </span>
          </>
        }
      >
        {filtered.length === 0 ? (
          <div className="empty-note">
            <Cpu className="h-5 w-5 text-ghost" />
            <p className="text-[13px] text-dim">No features match the query</p>
            <p className="text-[12px] text-ghost">Feature definitions registered in the store appear here.</p>
          </div>
        ) : (
          <div className="divide-y divide-hair">
            {filtered.map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-elev/30">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-mono text-[13px] font-semibold text-phosphor">{f.feature_key}</span>
                    {f.owner_user_id ? <span className="text-[12px] text-ghost">@{f.owner_user_id}</span> : null}
                  </div>
                  <p className="mt-1 max-w-[520px] truncate font-mono text-[12px] text-dim">{f.expression || "Raw aggregate"}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className={cn("text-[12px] font-medium", f.enabled ? "text-phosphor" : "text-ghost")}>
                    {f.enabled ? "Active" : "Standby"}
                  </span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(f)}>
                    View
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <DetailDialog
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.feature_key : "FEATURE"}
        subtitle={selected ? (selected.enabled ? "Active" : "Standby") : undefined}
      >
        {selected ? (
          <div>
            <DetailRow label="Feature key" value={selected.feature_key} />
            <DetailRow label="Status" value={selected.enabled ? "Active" : "Standby"} hazard={selected.enabled} />
            <DetailRow label="Expression" value={selected.expression || "Raw aggregate"} />
            <DetailRow label="Owner" value={selected.owner_user_id || "system"} />
            <DetailRow label="Updated" value={selected.updated_at ? formatDateTime(selected.updated_at) : "—"} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}