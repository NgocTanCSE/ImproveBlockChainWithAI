"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { fetchAPI } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/ui/empty";
import { MetricBlock } from "../dashboard-utils";

interface OrgItem {
  id: string | number;
  name: string;
  slug: string;
  category: "Banking" | "Exchange" | "Fintech" | "Sandbox";
  tier: "Tier 1 Enterprise" | "Global Exchange" | "Fintech Partner" | "Sandbox Gateway";
  status: "Active" | "STANDBY" | "MAINTENANCE";
  api_calls: number;
  sla: string;
  chains: string[];
}

function OrganizationPanel() {
  const [apiOrgs, setApiOrgs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const { notify } = useToast();


  const [configOrg, setConfigOrg] = useState<OrgItem | null>(null);
  const [editOrg, setEditOrg] = useState<OrgItem | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<OrgItem>>({});
  const [localOrgs, setLocalOrgs] = useState<Record<string, OrgItem>>({});

  const fetchOrgs = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetchAPI("/api/ops/system/organizations");
      if (!response.ok) throw new Error("Failed to fetch organizations");
      const payload = await response.json();
      const data = unwrapPayload<{ items: any[] }>(payload);
      setApiOrgs(data.items || []);
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrgs();
  }, [fetchOrgs]);



  const allOrgs = useMemo(() => {
    return apiOrgs
      .filter((o: any) => o && (typeof o.id === "string" || typeof o.id === "number") && o.id !== "")
      .map((o: any): OrgItem => ({
        id: o.id,
        name: o.name || "Unnamed Organization",
        slug: o.slug || "unnamed-org",
        category: o.category || "Fintech",
        tier: o.tier || "Fintech Partner",
        status: (["Active", "STANDBY", "MAINTENANCE"].includes(o.status)
          ? o.status
          : o.is_active
            ? "Active"
            : "STANDBY") as OrgItem["status"],
        api_calls: typeof o.api_calls === "number" ? o.api_calls : Number(o.api_calls || 0),
        sla: o.sla || "n/a",
        chains: Array.isArray(o.chains) ? (o.chains as string[]) : [],
      }));
  }, [apiOrgs]);

  const displayOrgs = useMemo(
    () => allOrgs.map((org) => localOrgs[org.id] ?? org),
    [allOrgs, localOrgs]
  );

  const filteredOrgs = useMemo(() => {
    return displayOrgs.filter((org) => {
      const matchSearch =
        org.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        org.slug.toLowerCase().includes(searchTerm.toLowerCase()) ||
        org.tier.toLowerCase().includes(searchTerm.toLowerCase());
      const matchCategory =
        categoryFilter === "All" || org.category === categoryFilter;
      return matchSearch && matchCategory;
    });
  }, [displayOrgs, searchTerm, categoryFilter]);

  const handleCreateOrg = async () => {
    const name = window.prompt("Enter organization name:");
    if (!name || !name.trim()) return;
    const slug = window.prompt("Enter unique slug (lowercase, e.g. partner-vault):");
    if (!slug || !slug.trim()) return;
    const contactEmail = window.prompt("Enter contact email (e.g. ops@partner.com):");
    if (!contactEmail || !contactEmail.trim()) return;

    try {
      const response = await fetchAPI("/api/ops/system/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim().toLowerCase(),
          contact_email: contactEmail.trim(),
          is_active: true,
        }),
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to create organization");
      }
      notify("Organization created successfully", "success");
      fetchOrgs();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const orgSla = useMemo(() => {
    const values = allOrgs
      .map((org) => Number.parseFloat(org.sla))
      .filter((value) => Number.isFinite(value));
    if (!values.length) return "n/a";
    return `${Math.min(...values).toFixed(2)}%`;
  }, [allOrgs]);

  const chainCount = useMemo(() => {
    const chains = new Set<string>();
    for (const org of allOrgs) {
      for (const chain of org.chains) chains.add(chain);
    }
    return chains.size;
  }, [allOrgs]);

  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
    <div className="space-y-4">
      <ZoneGrid cols={4} className="grid-cols-2 md:grid-cols-4">
        <ZoneCell><MetricBlock label="Total partners" value={String(allOrgs.length)} helper={`${allOrgs.filter(o => o.status === "Active").length} active gateways`} tone="teal" /></ZoneCell>
        <ZoneCell><MetricBlock label="30-day API calls" value={allOrgs.reduce((sum, o) => sum + (o.api_calls || 0), 0).toLocaleString()} helper="Across all partners" tone="slate" /></ZoneCell>
        <ZoneCell><MetricBlock label="Lowest partner SLA" value={orgSla} helper="Worst configured target" tone="teal" /></ZoneCell>
        <ZoneCell><MetricBlock label="Cross-chain rails" value={String(chainCount)} helper="Distinct chains in use" tone="slate" /></ZoneCell>
      </ZoneGrid>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
                        <input
              type="text"
              placeholder="Filter by name, slug, or tier..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-elev border border-hair rounded-none px-3 py-1.5 text-xs text-phosphor placeholder:text-ghost focus:outline-none focus:border-hazard-hair font-sans"
            />
          </div>

          <div className="flex items-center gap-1">
            {["All", "Banking", "Exchange", "Fintech"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "px-2.5 py-1 rounded-none text-[12px] font-mono transition-colors",
                  categoryFilter === cat
                    ? "border border-frame bg-elev text-phosphor font-semibold"
                    : "border border-transparent bg-transparent text-ghost hover:text-phosphor"
                )}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleCreateOrg}
          className="inline-flex min-h-9 items-center gap-2 border border-frame bg-phosphor px-3 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
        >
          Create organization
        </button>
      </div>

      <div className="shrink-0 overflow-x-auto">
        <div className="overflow-x-auto">
          {filteredOrgs.length === 0 ? (
            <Empty
              message={
                allOrgs.length === 0
                  ? "No organizations yet. Create one to issue API keys and track partner activity."
                  : "No organizations match the current filter."
              }
              action={
                allOrgs.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleCreateOrg}
                    className="inline-flex min-h-9 items-center gap-2 border border-frame bg-phosphor px-3 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
                  >
                    Create organization
                  </button>
                ) : undefined
              }
            />
          ) : (
          <table className="data-table text-left">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="px-4 py-3">Organization & Tier</th>
                <th className="px-4 py-3">Slug / Tenant ID</th>
                <th className="px-4 py-3">Ecosystem</th>
                <th className="px-4 py-3 text-right">API Calls (30d)</th>
                <th className="px-4 py-3 text-center">SLA</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-frame">
              {filteredOrgs.map((org) => (
                <tr
                  key={org.id}
                  className="hover:bg-elev/40 transition-colors group"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                                            <div>
                        <div className="font-sans text-[13px] font-semibold text-phosphor transition-colors group-hover:text-phosphor">
                          {org.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-ghost">
                          <span>{org.tier}</span>
                          <span className="text-hair">·</span>
                          <span className="font-mono">{org.chains.join(", ")}</span>
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-ghost text-[12px]">
                    <span className="font-mono text-[12px] text-dim">{org.slug}</span>
                  </td>

                  <td className="px-4 py-3">
                    <span className="text-[12px] text-dim font-sans font-medium">
                      {org.category}
                    </span>
                  </td>

                  <td className="px-4 py-3 text-right font-bold text-phosphor text-[12px]">
                    {org.api_calls.toLocaleString()}
                  </td>

                  <td className="px-4 py-3 text-center">
                    <span className="font-mono text-[12px] text-dim">{org.sla}</span>
                  </td>

                  <td className="px-4 py-3 text-center">
                    {org.status === "MAINTENANCE" ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-hazard-hair bg-hazard-glass font-mono text-[12px] font-semibold capitalize text-hazard">
                        <span className="h-1.5 w-1.5 rounded-none bg-hazard" />
                        {org.status.toLowerCase()}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-frame bg-panel font-mono text-[12px] font-semibold capitalize text-dim">
                        <span className="h-1.5 w-1.5 rounded-none bg-dim" />
                        {org.status.toLowerCase()}
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfigOrg(org)}
                        className="text-[12px] text-dim hover:text-phosphor cursor-pointer"
                      >
                        View
                      </button>
                      <span className="text-hair">·</span>
                      <button
                        type="button"
                        onClick={() => { setEditOrg(org); setEditDraft({ ...org }); }}
                        className="text-[12px] text-ghost hover:text-phosphor cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
      </div>

      {configOrg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(9,10,12,0.75)" }}
        >
          <div className="bg-panel border border-frame rounded-none w-full max-w-3xl p-5 text-phosphor mx-4 max-h-[85vh] overflow-y-auto">
            <h3 className="text-[12px] font-mono tracking-wider text-dim mb-3">
              Organization Overview
            </h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <span className="text-dim">Name</span>
                <div className="font-semibold text-phosphor">{configOrg.name}</div>
              </div>
              <div>
                <span className="text-dim">Slug</span>
                <div className="font-mono text-phosphor">{configOrg.slug}</div>
              </div>
              <div>
                <span className="text-dim">Tier</span>
                <div className="text-phosphor">{configOrg.tier}</div>
              </div>
              <div>
                <span className="text-dim">Status</span>
                <div className="text-phosphor">{configOrg.status}</div>
              </div>
              <div>
                <span className="text-dim">SLA</span>
                <div className="text-phosphor">{configOrg.sla}</div>
              </div>
              <div>
                <span className="text-dim">Chains</span>
                <div className="text-phosphor">{configOrg.chains.join(", ")}</div>
              </div>
              <div className="col-span-2">
                <span className="text-dim">API Calls (30d)</span>
                <div className="font-mono text-phosphor">
                  {configOrg.api_calls.toLocaleString()}
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setConfigOrg(null)}
                className="px-3 py-1.5 text-xs font-bold rounded-none bg-hazard text-canvas hover:bg-hazard/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {editOrg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(9,10,12,0.75)" }}
        >
          <div className="bg-panel border border-frame rounded-none w-full max-w-2xl p-5 text-phosphor mx-4 max-h-[85vh] overflow-y-auto">
            <h3 className="text-[12px] font-mono tracking-wider text-dim mb-3">
              Edit Organization
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="text-dim">Name</label>
                <input
                  className="mt-1 w-full bg-canvas border border-frame rounded-none px-2 py-1 text-phosphor font-mono"
                  value={editDraft.name ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                />
              </div>
              <div className="col-span-2">
                <label className="text-dim">Slug</label>
                <input
                  className="mt-1 w-full bg-canvas border border-frame rounded-none px-2 py-1 text-phosphor font-mono"
                  value={editDraft.slug ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, slug: e.target.value })}
                />
              </div>
              <div>
                <label className="text-dim">Tier</label>
                <select
                  className="mt-1 w-full bg-canvas border border-frame rounded-none px-2 py-1 text-phosphor font-mono"
                  value={editDraft.tier ?? ""}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, tier: e.target.value as OrgItem["tier"] })
                  }
                >
                  {(["Tier 1 Enterprise", "Global Exchange", "Fintech Partner", "Sandbox Gateway"] as OrgItem["tier"][]).map(
                    (t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="text-dim">Status</label>
                <select
                  className="mt-1 w-full bg-canvas border border-frame rounded-none px-2 py-1 text-phosphor font-mono"
                  value={editDraft.status ?? ""}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      status: e.target.value as OrgItem["status"],
                    })
                  }
                >
                  {(["Active", "STANDBY", "MAINTENANCE"] as OrgItem["status"][]).map(
                    (s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-dim">SLA</label>
                <input
                  className="mt-1 w-full bg-canvas border border-frame rounded-none px-2 py-1 text-phosphor font-mono"
                  value={editDraft.sla ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, sla: e.target.value })}
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditOrg(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded-none border border-frame text-phosphor hover:bg-panel"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const updated = { ...editOrg, ...editDraft } as OrgItem;
                  const previous = editOrg;

                  setLocalOrgs((prev) => ({ ...prev, [updated.id]: updated }));

                  try {
                    const res = await fetchAPI(
                      `/api/ops/system/organizations/${encodeURIComponent(String(updated.id))}`,
                      {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(updated),
                      }
                    );
                    if (!res.ok) {
                      const err = await res.json().catch(() => ({}));
                      throw new Error(err.detail || "Failed to update organization");
                    }
                    notify(`Organization "${updated.name}" updated`, "success");
                    setEditOrg(null);
                    fetchOrgs();
                  } catch (err: any) {
                    // Roll the optimistic row back so the table never shows an
                    // edit the backend rejected.
                    setLocalOrgs((prev) => {
                      const next = { ...prev };
                      if (previous) next[String(previous.id)] = previous;
                      else delete next[String(updated.id)];
                      return next;
                    });
                    notify(err?.message || "Failed to update organization", "error");
                  }
                }}
                className="px-3 py-1.5 text-xs font-bold rounded-none bg-hazard text-canvas hover:bg-hazard/90"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
      </ZoneBody>
    </Zone>
  );
}

export default OrganizationPanel;
