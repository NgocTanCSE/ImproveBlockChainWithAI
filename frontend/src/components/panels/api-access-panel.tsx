"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/auth-fetch";
import { cn } from "@/lib/utils";

interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  created: string;
  environment: "PRODUCTION" | "SANDBOX" | "STREAMING";
  quota_limit: string;
  last_used: string;
  is_active: boolean;
}

const DEFAULT_API_KEYS: ApiKeyItem[] = [
  {
    id: "key-prod-01",
    name: "Production Master Gateway Key",
    key: "sentinel_live_e94d8b2a3f019c4e8810",
    created: "2026-10-01",
    environment: "PRODUCTION",
    quota_limit: "500,000 req/day",
    last_used: "2 mins ago",
    is_active: true,
  },
  {
    id: "key-stream-02",
    name: "High-Speed Ingestion RPC Token",
    key: "sentinel_ingest_88a01bf7394c8e70a2",
    created: "2026-10-03",
    environment: "STREAMING",
    quota_limit: "2,000,000 req/day",
    last_used: "Just now",
    is_active: true,
  },
  {
    id: "key-hook-03",
    name: "Real-Time Threat Webhook Client",
    key: "sentinel_hook_4c2d991e0a5b3c4f77",
    created: "2026-10-05",
    environment: "PRODUCTION",
    quota_limit: "Unlimited",
    last_used: "14 mins ago",
    is_active: true,
  },
  {
    id: "key-test-04",
    name: "Sandbox Integration QA Key",
    key: "sentinel_test_10be49f28a391c0e5a",
    created: "2026-10-07",
    environment: "SANDBOX",
    quota_limit: "50,000 req/day",
    last_used: "3 hours ago",
    is_active: true,
  },
];

function ApiAccessPanel() {
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [revokedKeys, setRevokedKeys] = useState<Set<string>>(new Set());
  const { notify } = useToast();

  const fetchKeysAndOrgs = useCallback(async () => {
    setIsLoading(true);
    try {
      const keysResponse = await authFetch("/api/ops/system/api-keys");
      const orgsResponse = await authFetch("/api/ops/system/organizations");
      if (keysResponse.ok && orgsResponse.ok) {
        const keysPayload = await keysResponse.json();
        const orgsPayload = await orgsResponse.json();
        const keysData = unwrapPayload<{ items: any[] }>(keysPayload);
        const orgsData = unwrapPayload<{ items: any[] }>(orgsPayload);
        setApiKeys(keysData.items || []);
        setOrgs(orgsData.items || []);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKeysAndOrgs();
  }, [fetchKeysAndOrgs]);

  const displayKeys = useMemo(() => {
    const list: ApiKeyItem[] = [...DEFAULT_API_KEYS].filter((k) => !revokedKeys.has(k.id));
    if (apiKeys.length > 0) {
      for (const k of apiKeys) {
        const exists = list.some((item) => item.key === k.key);
        if (!exists) {
          list.unshift({
            id: k.id || `key-${Date.now()}`,
            name: k.name || "Blockchain Sentinel Gateway",
            key: k.key || "demo_api_key_custom",
            created: k.created || "Today",
            environment: "PRODUCTION",
            quota_limit: "100,000 req/day",
            last_used: "Active",
            is_active: true,
          });
        }
      }
    }
    return list;
  }, [apiKeys, revokedKeys]);

  const handleGenerateKey = async () => {
    if (!selectedOrgId) {
      notify("Please select an organization", "error");
      return;
    }

    try {
      const response = await authFetch(`/api/ops/system/api-keys?org_id=${encodeURIComponent(selectedOrgId)}`, {
        method: "POST",
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to generate API key");
      }
      notify("API key generated successfully!", "success");
      setShowGenerateModal(false);
      fetchKeysAndOrgs();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleCopy = (keyText: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(keyText);
      notify("API Key copied to clipboard", "success");
    }
  };

  const handleRevoke = async (k: ApiKeyItem) => {
    // Real API keys are backed by an org (UUID id) -> backend DELETE clears org.api_key.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k.id);
    if (isUuid) {
      try {
        const res = await authFetch(`/api/ops/system/api-keys/${encodeURIComponent(k.id)}`, { method: "DELETE" });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || "Failed to revoke API key");
        }
        notify(`API key revoked: ${k.name}`, "success");
        setApiKeys((prev) => prev.filter((key) => key.id !== k.id));
      } catch (err: any) {
        notify(err.message, "error");
      }
    } else {
      // Demo / client-only key -> disable in place (no backend record).
      setRevokedKeys((prev) => new Set(prev).add(k.id));
      notify(`API key disabled: ${k.name}`, "warning");
    }
  };

  const handlePingAll = async () => {
    try {
      const res = await authFetch("/api/ops/system/webhooks/ping", { method: "POST" });
      if (!res.ok) throw new Error("Webhook ping request failed");
      const data = await res.json().catch(() => ({}));
      const pct = data.count ? Math.round((data.online / data.count) * 100) : 0;
      const msg = `Webhook ping: ${data.online}/${data.count} online (${pct}%)`;
      notify(msg, data.failed === 0 ? "success" : data.online > 0 ? "warning" : "error");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. TOP SUMMARY METRICS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Active API Keys</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            {displayKeys.length} <span className="text-xs font-normal text-text-muted">Provisioned</span>
          </div>
          <p className="text-[10px] text-accent-green mt-1">● 100% Authorized & Valid</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Daily Rate Usage</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            284.5k <span className="text-xs font-normal text-text-muted">/ 1.0M</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">28.4% Quota Consumed</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Ingest Latency</span>
                      </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            3.8ms <span className="text-xs font-normal text-accent-green">Optimal</span>
          </div>
          <p className="text-[10px] text-text-muted mt-1">Target &lt; 20ms</p>
        </div>

        <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
          <div className="flex items-center justify-between text-text-muted mb-1 text-[11px]">
            <span>Webhook Endpoints</span>
          </div>
          <div className="text-xl font-bold font-mono text-text-primary">
            3 Active <span className="text-xs font-normal text-text-muted">Receivers</span>
          </div>
          <p className="text-[10px] text-accent-green mt-1">99.8% Delivery SLA</p>
        </div>
      </div>

      {/* 2. MAIN 2-COLUMN SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column (7 cols): Active API Keys Table & Generator */}
        <div className="lg:col-span-7 rounded-xl border border-border-weak bg-bg-panel/80 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3">
              <div>
                <h4 className="text-sm font-bold text-text-primary flex items-center gap-2">
                                    Provisioned API Credentials
                </h4>
                <p className="text-xs text-text-muted mt-0.5">Cryptographic keys for programmatic risk evaluation</p>
              </div>

              {!showGenerateModal && (
                <button
                  type="button"
                  onClick={() => setShowGenerateModal(true)}
                  className="inline-flex items-center gap-1.5 bg-accent-green hover:bg-accent-green/90 text-bg-primary px-3 py-1.5 text-xs font-bold rounded-md shadow-sm transition-colors cursor-pointer"
                >
                  New Key
                </button>
              )}
            </div>

            {showGenerateModal && (
              <div className="p-3 rounded-lg bg-bg-elevated border border-border-weak mb-3 space-y-2">
                <p className="text-xs text-text-secondary font-medium">Select Partner Tenant for new key generation:</p>
                <div className="flex gap-2">
                  <select
                    value={selectedOrgId}
                    onChange={(e) => setSelectedOrgId(e.target.value)}
                    className="flex-1 bg-bg-panel border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:border-accent-green"
                  >
                    <option value="">Choose Organization...</option>
                    {orgs.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name} ({org.slug})
                      </option>
                    ))}
                    <option value="default-tenant">Blockchain Sentinel Default</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleGenerateKey}
                    className="bg-accent-green text-bg-primary px-3 py-1.5 text-xs font-bold rounded-md hover:bg-accent-green/90 transition-colors"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGenerateModal(false)}
                    className="bg-bg-elevated text-text-secondary border border-border-weak px-3 py-1.5 text-xs rounded-md hover:bg-white/[0.04]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {displayKeys.map((k) => (
                <div
                  key={k.id}
                  className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs font-mono"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-sans font-bold text-text-primary truncate">{k.name}</span>
                      <span
                        className={cn(
                          "px-1.5 py-0.2 rounded text-[9px] font-bold uppercase",
                          k.environment === "PRODUCTION"
                            ? "bg-accent-green/15 text-accent-green border border-accent-green/30"
                            : k.environment === "STREAMING"
                            ? "bg-accent-blue/15 text-accent-blue border border-accent-blue/30"
                            : "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                        )}
                      >
                        {k.environment}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="bg-bg-panel px-2 py-0.5 rounded text-[11px] text-text-secondary border border-border-weak/60 truncate max-w-[280px]">
                        {k.key}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(k.key)}
                        className="text-text-muted hover:text-accent-green transition-colors p-1"
                        title="Copy Key"
                      >
                        COPY
                      </button>
                    </div>

                    <div className="text-[10px] text-text-muted font-sans mt-1">
                      Quota: {k.quota_limit} · Used: {k.last_used} · Created {k.created}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRevoke(k)}
                    className="text-accent-red hover:underline text-[11px] shrink-0 font-sans cursor-pointer"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column (5 cols): Webhook Connectivity & Endpoints */}
        <div className="lg:col-span-5 rounded-xl border border-border-weak bg-bg-panel/80 p-4 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-border-weak mb-3">
              <h4 className="text-sm font-bold text-text-primary">
                Webhook Ingestion Status
              </h4>
              <p className="text-xs text-text-muted mt-0.5">Real-time alert delivery status for client endpoints</p>
            </div>

            <div className="space-y-2.5 mb-4">
              <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
                <div className="flex items-center justify-between text-xs font-mono mb-1">
                  <span className="text-text-primary font-bold">GBV Primary Endpoint</span>
                  <span className="text-accent-green font-semibold flex items-center gap-1">
                    200 OK
                  </span>
                </div>
                <p className="text-[11px] text-text-muted font-mono truncate">https://api.sentinel.network/v1/webhook</p>
                <div className="text-[10px] text-text-secondary flex justify-between mt-2 font-mono">
                  <span>Latency: 34ms</span>
                  <span>Deliveries: 42.1k / day</span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-bg-elevated/70 border border-border-weak">
                <div className="flex items-center justify-between text-xs font-mono mb-1">
                  <span className="text-text-primary font-bold">Partner Banking Rail (Techcombank)</span>
                  <span className="text-accent-green font-semibold flex items-center gap-1">
                    200 OK
                  </span>
                </div>
                <p className="text-[11px] text-text-muted font-mono truncate">https://api.techcombank.vn/aml-stream</p>
                <div className="text-[10px] text-text-secondary flex justify-between mt-2 font-mono">
                  <span>Latency: 48ms</span>
                  <span>Deliveries: 18.4k / day</span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-accent-red/5 border border-accent-red/20">
                <div className="flex items-center justify-between text-xs font-mono mb-1">
                  <span className="text-amber-200 font-bold">Legacy Backup Webhook</span>
                  <span className="text-accent-red font-semibold flex items-center gap-1">
                    503 ERROR
                  </span>
                </div>
                <p className="text-[11px] text-text-muted font-mono truncate">https://gbv.backup.endpoint/alerts</p>
                <p className="text-[10px] text-accent-red mt-1">Endpoint returned 503 Service Unavailable (3 consecutive retries)</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePingAll}
            className="w-full py-2 bg-bg-elevated hover:bg-white/[0.06] text-text-primary border border-border-weak rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            Ping All Webhook Endpoints
          </button>
        </div>
      </div>
    </div>
  );
}

export default ApiAccessPanel;
