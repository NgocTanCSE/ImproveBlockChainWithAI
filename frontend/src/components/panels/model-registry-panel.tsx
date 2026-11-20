"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { ModelRegistryItem } from "../dashboard-utils";
import { formatDateTime } from "../dashboard-utils";

import { Panel } from "@/components/dashboard/dash-primitives";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Server } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";

export default function ModelRegistryPanel({ modelRegistry }: { modelRegistry?: ModelRegistryItem[] }) {
  const [search, setSearch] = useState<string>("");
  const [selected, setSelected] = useState<ModelRegistryItem | null>(null);

  const filtered = useMemo(() => {
    if (!search) return modelRegistry ?? [];
    const q = search.toLowerCase();
    return (modelRegistry ?? []).filter((m) => m.model_name.toLowerCase().includes(q) || m.version.toLowerCase().includes(q) || m.framework.toLowerCase().includes(q));
  }, [modelRegistry, search]);

  return (
    <>
      <Panel
        padded={false}
        toolbar={
          <>
            <div className="relative min-w-[240px] flex-1">
              <Input placeholder="Search models, versions, or frameworks" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-dim" />
            </div>
            <span className="font-mono text-[12px] text-ghost">
              {filtered.length} of {modelRegistry?.length || 0} registered
            </span>
          </>
        }
      >
        {filtered.length === 0 ? (
          <div className="empty-note">
            <Server className="h-5 w-5 text-ghost" />
            <p className="text-[13px] text-dim">No models found in the registry</p>
            <p className="text-[12px] text-ghost">Register a model artifact to see its version and deployment posture here.</p>
          </div>
        ) : (
          <div className="divide-y divide-hair">
            {filtered.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-elev/30">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-mono text-[13px] font-semibold text-phosphor">{m.model_name}</span>
                    <span className="font-mono text-[11.5px] text-dim">{m.version}</span>
                    <span className="font-mono text-[11.5px] text-ghost">{m.framework}</span>
                  </div>
                  <p className="mt-1 text-[12px] text-ghost">
                    {m.promoted_at ? `Promoted ${new Date(m.promoted_at).toLocaleDateString()} by ${m.promoted_by || "system"}` : "Staged in candidate registry"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span
                    className={cn(
                      "text-[12px] font-medium",
                      m.is_active ? "text-phosphor" : "text-ghost",
                    )}
                  >
                    {m.is_active ? "Serving" : "Standby"}
                  </span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(m)}>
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
        title={selected ? selected.model_name : "MODEL"}
        subtitle={selected ? `${selected.version} · ${selected.framework}` : undefined}
      >
        {selected ? (
          <div>
            <DetailRow label="Model" value={selected.model_name} />
            <DetailRow label="Version" value={selected.version} />
            <DetailRow label="Framework" value={selected.framework} />
            <DetailRow label="Artifact URI" value={selected.artifact_uri} />
            <DetailRow label="Status" value={selected.is_active ? "Serving" : "Standby"} hazard={selected.is_active} />
            <DetailRow label="Promoted by" value={selected.promoted_by || "system"} />
            <DetailRow label="Promoted at" value={selected.promoted_at ? formatDateTime(selected.promoted_at) : "—"} />
            <DetailRow label="Created" value={selected.created_at ? formatDateTime(selected.created_at) : "—"} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}