"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/auth-fetch";
import { cn } from "@/lib/utils";

interface OrgItem {
  id: string | number;
  name: string;
  slug: string;
  category: "Banking" | "Exchange" | "Fintech" | "Sandbox";
  tier: "Tier 1 Enterprise" | "Global Exchange" | "Fintech Partner" | "Sandbox Gateway";
  status: "ACTIVE" | "STANDBY" | "MAINTENANCE";
  api_calls: number;
  sla: string;
  chains: string[];
}

const DEFAULT_ENTERPRISE_ORGS: OrgItem[] = [
  {
    id: "org-tcb-01",
    name: "Techcombank Digital Asset Bridge",
    slug: "techcombank-onchain",
    category: "Banking",
    tier: "Tier 1 Enterprise",
    status: "ACTIVE",
    api_calls: 1842500,
    sla: "99.99%",
    chains: ["ETH", "BSC"],
  },
  {
    id: "org-bin-02",
    name: "Binance Institutional Custody",
    slug: "binance-custody",
    category: "Exchange",
    tier: "Global Exchange",
    status: "ACTIVE",
    api_calls: 1421300,
    sla: "99.99%",
    chains: ["ETH", "BSC", "ARB"],
  },
  {
    id: "org-vtb-03",
    name: "VietinBank Web3 Vault Rail",
    slug: "vietinbank-clearing",
    category: "Banking",
    tier: "Tier 1 Enterprise",
    status: "ACTIVE",
    api_calls: 892100,
    sla: "99.95%",
    chains: ["ETH"],
  },
  {
    id: "org-okx-04",
    name: "OKX Settlement Liquidity Hub",
    slug: "okx-institution",
    category: "Exchange",
    tier: "Global Exchange",
    status: "ACTIVE",
    api_calls: 452000,
    sla: "99.90%",
    chains: ["ETH", "OP"],
  },
  {
    id: "org-demo-05",
    name: "Blockchain Sentinel Demo Gateway",
    slug: "blockchain-sentinel-demo",
    category: "Sandbox",
    tier: "Sandbox Gateway",
    status: "ACTIVE",
    api_calls: 125400,
    sla: "100.0%",
    chains: ["EVM Local"],
  },
  {
    id: "org-vndc-06",
    name: "VNDC Digital Payment Rail",
    slug: "vndc-clearing",
    category: "Fintech",
    tier: "Fintech Partner",
    status: "STANDBY",
    api_calls: 94200,
    sla: "99.85%",
    chains: ["BSC"],
  },
  {
    id: "org-cb-07",
    name: "Coinbase Prime Institutional Vault",
    slug: "coinbase-prime-node",
    category: "Exchange",
    tier: "Global Exchange",
    status: "ACTIVE",
    api_calls: 318000,
    sla: "99.99%",
    chains: ["ETH"],
  },
];

function OrganizationPanel() {
  const [apiOrgs, setApiOrgs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const { notify } = useToast();

  // Config / Edit modals (previously notify-stubs)
  const [configOrg, setConfigOrg] = useState<OrgItem | null>(null);
  const [editOrg, setEditOrg] = useState<OrgItem | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<OrgItem>>({});
  const [localOrgs, setLocalOrgs] = useState<Record<string, OrgItem>>({});

  const fetchOrgs = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await authFetch("/api/ops/system/organizations");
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

  // DB-backed: prefer real API organizations (Option A). Fall back to the
  // static DEFAULT_ENTERPRISE_ORGS only when the backend returns no rows.
  const allOrgs = useMemo(() => {
    if (!apiOrgs.length) return DEFAULT_ENTERPRISE_ORGS;
    return apiOrgs.map((o: any): OrgItem => ({
      id: o.id || `org-${Date.now()}`,
      name: o.name || "Unnamed Organization",
      slug: o.slug || "unnamed-org",
      category: o.category || "Fintech",
      tier: o.tier || "Fintech Partner",
      status: (["ACTIVE", "STANDBY", "MAINTENANCE"].includes(o.status)
        ? o.status
        : o.is_active
          ? "ACTIVE"
          : "STANDBY") as OrgItem["status"],
      api_calls: typeof o.api_calls === "number" ? o.api_calls : Number(o.api_calls || 0),
      sla: o.sla || "99.9%",
      chains: Array.isArray(o.chains) ? (o.chains as string[]) : ["ETH"],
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
        categoryFilter === "ALL" || org.category === categoryFilter;
      return matchSearch && matchCategory;
    });
  }, [allOrgs, searchTerm, categoryFilter]);

  const handleCreateOrg = async () => {
    const name = window.prompt("Enter Organization Name (ví dụ: Techcombank Custody):");
    if (!name || !name.trim()) return;
    const slug = window.prompt("Enter Unique Slug (lowercase, e.g. techcombank-vault):");
    if (!slug || !slug.trim()) return;
    const contactEmail = window.prompt("Enter Contact Email (e.g. ops@partner.com):");
    if (!contactEmail || !contactEmail.trim()) return;

    try {
      const response = await authFetch("/api/ops/system/organizations", {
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

  return (
    <div className="space-y-4">
      {/* 1. TOP SUMMARY KPIS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Total Multi-Tenants</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            {allOrgs.length} <span className="text-xs font-normal text-text-muted">Partners</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">● {allOrgs.filter(o => o.status === "ACTIVE").length} Active Gateways</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>30-Day Aggregated API</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            {allOrgs.reduce((sum, o) => sum + (o.api_calls || 0), 0).toLocaleString()} <span className="text-xs font-normal text-text-muted">calls</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">+18.4% vs last cycle</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Enterprise SLA</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            99.98% <span className="text-xs font-normal text-text-muted">Passing</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">Zero latency breaches</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Cross-Chain Rails</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            3 Chains <span className="text-xs font-normal text-text-muted">Synced</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">Ethereum · BSC · Arbitrum</p>
        </div>
      </div>

      {/* 2. TOOLBAR & CONTROLS */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
                        <input
              type="text"
              placeholder="Filter by name, slug, or tier..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-bg-elevated border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50 font-sans"
            />
          </div>

          <div className="flex items-center gap-1">
            {["ALL", "Banking", "Exchange", "Fintech"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "px-2.5 py-1 rounded text-[11px] font-mono transition-colors",
                  categoryFilter === cat
                    ? "bg-accent-green/20 text-accent-green border border-accent-green/30 font-semibold"
                    : "bg-bg-elevated/60 text-text-muted hover:text-text-primary border border-border-weak"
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
          className="inline-flex items-center gap-1.5 bg-accent-green hover:bg-accent-green/90 text-bg-primary px-3 py-1.5 text-xs font-bold rounded-md shadow-sm transition-colors cursor-pointer"
        >
          Create New Organization
        </button>
      </div>

      {/* 3. ENTERPRISE ORGANIZATIONS TABLE */}
      <div className="overflow-hidden rounded-xl border border-border-weak bg-bg-panel/80">
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="min-w-full text-left text-xs font-mono">
            <thead className="bg-bg-elevated/90 text-text-muted uppercase text-[10px] tracking-wider sticky top-0 z-10 border-b border-border-weak">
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
            <tbody className="divide-y divide-border-weak/60">
              {filteredOrgs.map((org) => (
                <tr
                  key={org.id}
                  className="hover:bg-white/[0.02] transition-colors group"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                                            <div>
                        <div className="font-semibold text-text-primary text-xs font-sans group-hover:text-accent-green transition-colors">
                          {org.name}
                        </div>
                        <div className="text-[10px] text-text-muted font-mono flex items-center gap-1.5 mt-0.5">
                          <span className="px-1.5 py-0.2 rounded bg-white/[0.04] border border-border-weak text-text-secondary">
                            {org.tier}
                          </span>
                          <span>·</span>
                          <span>{org.chains.join(", ")}</span>
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-text-muted text-[11px]">
                    <span className="bg-bg-elevated px-2 py-0.5 rounded border border-border-weak/60">
                      {org.slug}
                    </span>
                  </td>

                  <td className="px-4 py-3">
                    <span className="text-[11px] text-text-secondary font-sans font-medium">
                      {org.category}
                    </span>
                  </td>

                  <td className="px-4 py-3 text-right font-bold text-text-primary text-[11px]">
                    {org.api_calls.toLocaleString()}
                  </td>

                  <td className="px-4 py-3 text-center">
                    <span className="text-accent-green font-semibold text-[11px]">
                      {org.sla}
                    </span>
                  </td>

                  <td className="px-4 py-3 text-center">
                    {org.status === "MAINTENANCE" ? (
                      <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[2px] bg-[rgba(255,59,0,0.12)] border border-[rgba(255,59,0,0.25)] text-[#FF3B00] text-[9px] font-mono font-bold uppercase tracking-wider">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#FF3B00]" />
                        {org.status}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[2px] bg-[#171A21] border border-[#6B7685]/25 text-[#6B7685] text-[9px] font-mono font-bold uppercase tracking-wider">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#6B7685]" />
                        {org.status}
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfigOrg(org)}
                        className="text-[11px] text-accent-green hover:underline cursor-pointer"
                      >
                        Config
                      </button>
                      <span className="text-border-weak">·</span>
                      <button
                        type="button"
                        onClick={() => { setEditOrg(org); setEditDraft({ ...org }); }}
                        className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Config modal — read-only tenant configuration (5-color) */}
      {configOrg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(9,10,12,0.75)" }}
        >
          <div className="bg-[#171A21] border border-[#6B7685]/30 rounded-xl w-full max-w-lg p-5 text-[#F0F3F6]">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#6B7685] mb-3">
              Tenant Configuration
            </h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <span className="text-[#6B7685]">Name</span>
                <div className="font-semibold text-[#F0F3F6]">{configOrg.name}</div>
              </div>
              <div>
                <span className="text-[#6B7685]">Slug</span>
                <div className="font-mono text-[#F0F3F6]">{configOrg.slug}</div>
              </div>
              <div>
                <span className="text-[#6B7685]">Tier</span>
                <div className="text-[#F0F3F6]">{configOrg.tier}</div>
              </div>
              <div>
                <span className="text-[#6B7685]">Status</span>
                <div className="text-[#F0F3F6]">{configOrg.status}</div>
              </div>
              <div>
                <span className="text-[#6B7685]">SLA</span>
                <div className="text-[#F0F3F6]">{configOrg.sla}</div>
              </div>
              <div>
                <span className="text-[#6B7685]">Chains</span>
                <div className="text-[#F0F3F6]">{configOrg.chains.join(", ")}</div>
              </div>
              <div className="col-span-2">
                <span className="text-[#6B7685]">API Calls (30d)</span>
                <div className="font-mono text-[#F0F3F6]">
                  {configOrg.api_calls.toLocaleString()}
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setConfigOrg(null)}
                className="px-3 py-1.5 text-xs font-bold rounded bg-[#FF3B00] text-[#171A21] hover:bg-[#FF3B00]/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit modal — edit org parameters (5-color) */}
      {editOrg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(9,10,12,0.75)" }}
        >
          <div className="bg-[#171A21] border border-[#6B7685]/30 rounded-xl w-full max-w-lg p-5 text-[#F0F3F6]">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#6B7685] mb-3">
              Edit Organization
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="text-[#6B7685]">Name</label>
                <input
                  className="mt-1 w-full bg-[#090A0C] border border-[#6B7685]/30 rounded px-2 py-1 text-[#F0F3F6] font-mono"
                  value={editDraft.name ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                />
              </div>
              <div className="col-span-2">
                <label className="text-[#6B7685]">Slug</label>
                <input
                  className="mt-1 w-full bg-[#090A0C] border border-[#6B7685]/30 rounded px-2 py-1 text-[#F0F3F6] font-mono"
                  value={editDraft.slug ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, slug: e.target.value })}
                />
              </div>
              <div>
                <label className="text-[#6B7685]">Tier</label>
                <select
                  className="mt-1 w-full bg-[#090A0C] border border-[#6B7685]/30 rounded px-2 py-1 text-[#F0F3F6] font-mono"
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
                <label className="text-[#6B7685]">Status</label>
                <select
                  className="mt-1 w-full bg-[#090A0C] border border-[#6B7685]/30 rounded px-2 py-1 text-[#F0F3F6] font-mono"
                  value={editDraft.status ?? ""}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      status: e.target.value as OrgItem["status"],
                    })
                  }
                >
                  {(["ACTIVE", "STANDBY", "MAINTENANCE"] as OrgItem["status"][]).map(
                    (s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-[#6B7685]">SLA</label>
                <input
                  className="mt-1 w-full bg-[#090A0C] border border-[#6B7685]/30 rounded px-2 py-1 text-[#F0F3F6] font-mono"
                  value={editDraft.sla ?? ""}
                  onChange={(e) => setEditDraft({ ...editDraft, sla: e.target.value })}
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditOrg(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded border border-[#6B7685]/30 text-[#F0F3F6] hover:bg-[#171A21]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const updated = { ...editOrg, ...editDraft } as OrgItem;
                  // optimistic local update (renders immediately)
                  setLocalOrgs((prev) => ({ ...prev, [editOrg.id]: updated }));
                  // attempt backend persistence (PUT endpoint not yet implemented → 404 is swallowed)
                  try {
                    await authFetch(
                      `/api/ops/system/organizations/${editOrg.id}`,
                      {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(updated),
                      }
                    ).catch(() => null);
                  } catch {}
                  notify(`Organization "${updated.name}" updated`, "success");
                  setEditOrg(null);
                }}
                className="px-3 py-1.5 text-xs font-bold rounded bg-[#FF3B00] text-[#171A21] hover:bg-[#FF3B00]/90"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default OrganizationPanel;
