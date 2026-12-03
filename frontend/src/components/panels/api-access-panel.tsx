"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { unwrapPayload } from "../dashboard-utils";
import { useToast } from "@/lib/toast-context";
import { fetchAPI } from "@/lib/api";
import { cn } from "@/lib/utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { MetricBlock } from "../dashboard-utils";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Key, RefreshCw, ShieldAlert } from "lucide-react";

interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  created: string;
  environment?: string;
  quota_limit: string;
  last_used: string;
  is_active: boolean;
}

interface WebhookResult {
  url: string;
  ok: boolean;
  status: number;
  latency_ms: number;
  error?: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapApiKey(raw: any): ApiKeyItem | null {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" ? raw.id : "";
  const key = typeof raw.key === "string" ? raw.key : "";
  if (!id || !key) return null;
  return {
    id,
    name: typeof raw.name === "string" && raw.name ? raw.name : "API key",
    key,
    created: typeof raw.created === "string" && raw.created ? raw.created : "unknown",
    environment: typeof raw.environment === "string" ? raw.environment : undefined,
    quota_limit:
      typeof raw.quota_limit === "string" && raw.quota_limit ? raw.quota_limit : "n/a",
    last_used:
      typeof raw.last_used === "string" && raw.last_used
        ? raw.last_used
        : typeof raw.usage === "string" && raw.usage
          ? raw.usage
          : "n/a",
    is_active: raw.is_active !== false,
  };
}

function ApiAccessPanel() {
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [webhookResults, setWebhookResults] = useState<WebhookResult[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const { notify } = useToast();

  const fetchKeysAndOrgs = useCallback(async () => {
    setIsLoading(true);
    try {
      const [keysResponse, orgsResponse] = await Promise.all([
        fetchAPI("/api/ops/system/api-keys"),
        fetchAPI("/api/ops/system/organizations"),
      ]);

      if (keysResponse.ok) {
        const keysPayload = await keysResponse.json();
        const keysData = unwrapPayload<{ items?: any[] }>(keysPayload);
        setApiKeys(
          (keysData.items || [])
            .map(mapApiKey)
            .filter((item): item is ApiKeyItem => item !== null),
        );
      } else {
        setApiKeys([]);
      }

      if (orgsResponse.ok) {
        const orgsPayload = await orgsResponse.json();
        const orgsData = unwrapPayload<{ items?: any[] }>(orgsPayload);
        setOrgs(orgsData.items || []);
      } else {
        setOrgs([]);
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

  const displayKeys = apiKeys;

  const onlineWebhooks = useMemo(
    () => webhookResults.filter((result) => result.ok).length,
    [webhookResults],
  );

  const handleGenerateKey = async () => {
    if (!selectedOrgId) {
      notify("Please select an organization", "error");
      return;
    }

    try {
      const response = await fetchAPI(`/api/ops/system/api-keys?org_id=${encodeURIComponent(selectedOrgId)}`, {
        method: "POST",
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to generate API key");
      }
      notify("API key generated successfully", "success");
      setShowGenerateModal(false);
      fetchKeysAndOrgs();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleCopy = (keyText: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(keyText);
      notify("API key copied to clipboard", "success");
    }
  };

  const handleRevoke = async (k: ApiKeyItem) => {
    if (!UUID_PATTERN.test(k.id)) {
      notify("This API key has no backend id, so it cannot be revoked", "error");
      return;
    }
    try {
      const res = await fetchAPI(`/api/ops/system/api-keys/${encodeURIComponent(k.id)}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to revoke API key");
      }
      notify(`API key revoked: ${k.name}`, "success");
      setApiKeys((prev) => prev.filter((key) => key.id !== k.id));
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handlePingAll = async () => {
    try {
      const res = await fetchAPI("/api/ops/system/webhooks/ping", { method: "POST" });
      if (!res.ok) throw new Error("Webhook ping request failed");
      const data = await res.json().catch(() => ({}));
      const results: WebhookResult[] = Array.isArray(data.results)
        ? data.results.map((item: any) => ({
            url: typeof item?.url === "string" ? item.url : "unknown endpoint",
            ok: Boolean(item?.ok),
            status: typeof item?.status === "number" ? item.status : 0,
            latency_ms: typeof item?.latency_ms === "number" ? item.latency_ms : 0,
            error: typeof item?.error === "string" ? item.error : null,
          }))
        : [];
      setWebhookResults(results);
      const online = results.filter((result) => result.ok).length;
      const msg = `Webhook ping: ${online}/${results.length} online`;
      notify(msg, online === results.length ? "success" : online > 0 ? "warning" : "error");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const envBadge = (env: string) => {
    switch (env) {
      case "PRODUCTION": return "bg-hazard-glass text-hazard border-hazard-hair";
      case "STREAMING": return "bg-hair/40 text-dim border-frame";
      default: return "bg-hair/40 text-ghost border-frame";
    }
  };

  if (isLoading) {
    return (
      <Zone>
        <ZoneBody className="flex items-center justify-center py-12">
          <RefreshCw className="h-5 w-5 text-dim animate-spin mr-2" />
          <span className="font-mono text-xs text-dim tracking-wider">Loading API credentials…</span>
        </ZoneBody>
      </Zone>
    );
  }

  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        {/* — Ribbon: macro metrics derived from live responses — */}
        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell>
            <MetricBlock label="Active API keys" value={String(displayKeys.length)} helper="From /ops/system/api-keys" tone="teal" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock label="Organizations" value={String(orgs.length)} helper="Available key tenants" tone="slate" />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock
              label="Webhook endpoints"
              value={webhookResults.length ? String(webhookResults.length) : "Not checked"}
              helper="Run a ping to refresh"
              tone="teal"
            />
          </ZoneCell>
          <ZoneCell>
            <MetricBlock
              label="Webhooks online"
              value={webhookResults.length ? `${onlineWebhooks}/${webhookResults.length}` : "n/a"}
              helper="Last ping result"
              tone={webhookResults.length && onlineWebhooks < webhookResults.length ? "hazard" : "teal"}
              compact
            />
          </ZoneCell>
        </ZoneGrid>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[var(--zone-gap)]">

          {/* ── Provisioned API credentials ── */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0">
              <ZoneBody className="flex flex-col gap-3 min-h-0">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-phosphor flex items-center gap-2"><Key className="h-3 w-3 text-dim" />Provisioned API credentials</h4>
                    <p className="text-xs text-ghost mt-0.5">Keys for programmatic risk evaluation</p>
                  </div>
                  {!showGenerateModal && (
                    <Button type="button" onClick={() => setShowGenerateModal(true)} variant="outline" size="sm">
                      New key
                    </Button>
                  )}
                </div>

                {showGenerateModal && (
                  <div className="border border-frame bg-deck rounded-none p-3 space-y-2">
                    <p className="text-xs text-dim font-medium">Select partner organization for the new key:</p>
                    {orgs.length === 0 ? (
                      <p className="text-xs text-ghost">
                        No organizations yet. Create one on the Organizations panel first.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <select
                          value={selectedOrgId}
                          onChange={(e) => setSelectedOrgId(e.target.value)}
                          className="flex-1 terminal-input py-1.5 text-xs"
                        >
                          <option value="">Choose organization…</option>
                          {orgs.map((org) => (
                            <option key={org.id} value={org.id}>{org.name} ({org.slug})</option>
                          ))}
                        </select>
                        <Button type="button" onClick={handleGenerateKey} variant="default" size="sm">Create</Button>
                        <Button type="button" onClick={() => setShowGenerateModal(false)} variant="outline" size="sm">Cancel</Button>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5 pr-1 sm:max-h-[340px] sm:overflow-y-auto">
                  {displayKeys.length === 0 ? (
                    <Empty
                      message="No API keys yet. Create an organization, then generate a key for it."
                      action={
                        <Button type="button" onClick={() => setShowGenerateModal(true)} variant="outline" size="sm">
                          New key
                        </Button>
                      }
                    />
                  ) : (
                    displayKeys.map((k) => (
                      <div
                        key={k.id}
                        className="flex items-center justify-between gap-3 border-b border-hair px-3 py-3 font-mono text-[12px] last:border-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-sans font-bold text-phosphor truncate">{k.name}</span>
                            {k.environment && (
                              <span className={cn("px-1.5 py-0.2 rounded-none text-[12px] font-bold border", envBadge(k.environment))}>
                                {k.environment}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="max-w-[280px] truncate bg-deck px-2 py-0.5 text-[12px] text-dim">
                              {k.key}
                            </span>
                            <button type="button" onClick={() => handleCopy(k.key)} className="text-ghost hover:text-hazard transition-colors p-1" title="Copy Key">Copy</button>
                          </div>
                          <div className="text-[12px] text-ghost font-sans mt-1">
                            Quota: {k.quota_limit} · Used: {k.last_used} · Created {k.created}
                          </div>
                        </div>
                        <button type="button" onClick={() => handleRevoke(k)} className="text-hazard hover:underline text-[12px] shrink-0 font-sans cursor-pointer">Revoke</button>
                      </div>
                    ))
                  )}
                </div>
              </ZoneBody>
            </Zone>
          </div>

          {/* ── Webhook ingestion status ── */}
          <div className="lg:col-span-5 flex flex-col min-h-0">
            <Zone framed={false} className="flex flex-col min-h-0">
              <ZoneBody className="flex flex-col gap-3 min-h-0">
                <div className="pb-3 border-b border-hair">
                  <h4 className="text-sm font-bold text-phosphor">Webhook ingestion status</h4>
                  <p className="text-xs text-ghost mt-0.5">Live delivery status for configured endpoints</p>
                </div>

                <div className="space-y-2 mb-4">
                  {webhookResults.length === 0 ? (
                    <Empty message="No webhook status yet. Run a ping to check the configured endpoints." />
                  ) : (
                    webhookResults.map((result) => (
                      <div
                        key={result.url}
                        className={cn(
                          "border-b border-hair px-3 py-3 last:border-0",
                          !result.ok && "border border-hazard-hair bg-hazard-glass",
                        )}
                      >
                        <div className="flex items-center justify-between text-xs font-mono mb-1">
                          <span className={cn("truncate", result.ok ? "text-phosphor font-bold" : "text-hazard-muted font-bold flex items-center gap-1")}>
                            {!result.ok && <ShieldAlert className="h-3 w-3" />}
                            {result.url}
                          </span>
                          <span className={cn("shrink-0 font-semibold", result.ok ? "text-phosphor" : "text-hazard")}>
                            {result.status || "ERR"} · {result.ok ? "ok" : "error"}
                          </span>
                        </div>
                        <div className="text-[12px] text-dim flex justify-between mt-2 font-mono">
                          <span>Latency: {result.latency_ms}ms</span>
                          {result.error && <span className="truncate ml-2">{result.error}</span>}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <Button type="button" onClick={handlePingAll} variant="outline" className="w-full justify-center">
                  <RefreshCw className="h-3 w-3" /> Ping all webhooks
                </Button>
              </ZoneBody>
            </Zone>
          </div>
        </div>
      </ZoneBody>
    </Zone>
  );
}

export default ApiAccessPanel;
