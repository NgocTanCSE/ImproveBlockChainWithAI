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

  const allOrgs = useMemo(() => {
    const list: OrgItem[] = [...DEFAULT_ENTERPRISE_ORGS];
    if (apiOrgs.length > 0) {
      for (const o of apiOrgs) {
        const exists = list.some(
          (item) => item.slug === o.slug || item.name.toLowerCase() === o.name?.toLowerCase()
        );
        if (!exists) {
          list.push({
            id: o.id || `org-${Date.now()}`,
            name: o.name || "Custom Partner",
            slug: o.slug || "custom-tenant",
            category: "Fintech",
            tier: "Fintech Partner",
            status: o.status === "Active" || o.is_active ? "ACTIVE" : "STANDBY",
            api_calls: o.api_calls || 12000,
            sla: "99.9%",
            chains: ["ETH"],
          });
        }
      }
    }
    return list;
  }, [apiOrgs]);

  const filteredOrgs = useMemo(() => {
    return allOrgs.filter((org) => {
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
          <p className="text-[10px] text-accent-green mt-1">● {allOrgs.filter(o => o.status === "ACTIVE").length} Active Gateways</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>30-Day Aggregated API</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            5.14M <span className="text-xs font-normal text-text-muted">calls</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">+18.4% vs last cycle</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Enterprise SLA</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            99.98% <span className="text-xs font-normal text-accent-green">Passing</span>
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
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider",
                        org.status === "ACTIVE"
                          ? "bg-[#0a1e16] text-emerald-300 border border-emerald-600/80"
                          : "bg-zinc-900 text-zinc-400 border border-zinc-700"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          org.status === "ACTIVE" ? "bg-accent-green" : "bg-zinc-500"
                        )}
                      />
                      {org.status}
                    </span>
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => notify(`Opening tenant config for ${org.name}`, "info")}
                        className="text-[11px] text-accent-green hover:underline cursor-pointer"
                      >
                        Config
                      </button>
                      <span className="text-border-weak">·</span>
                      <button
                        type="button"
                        onClick={() => notify(`Editing parameters for ${org.name}`, "info")}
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
    </div>
  );
}

export default OrganizationPanel;
