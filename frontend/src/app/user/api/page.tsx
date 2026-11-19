"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Key, Copy, Check, Zap, Shield, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fetchAPI } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";

interface OrgData {
  id: string;
  name: string;
  api_key: string | null;
}

interface UsageStats {
  total_calls: number;
  avg_response_ms: number;
}

export default function ApiKeyPage() {
  const { notify } = useToast();
  const [copied, setCopied] = useState(false);
  const [org, setOrg] = useState<OrgData | null>(null);
  const [usageStats, setUsageStats] = useState<UsageStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const orgRes = await fetchAPI("/api/ops/system/organizations");
        if (orgRes.ok) {
          const orgData = await orgRes.json();
          const items = orgData.items || orgData.data?.items || [];
          if (items.length > 0) {
            setOrg(items[0]);
          }
        }

        const usageRes = await fetchAPI("/api/admin/diagnostics/endpoint-stats");
        if (usageRes.ok) {
          const usageData = await usageRes.json();
          const endpoints = usageData.endpoints || usageData.data?.endpoints || {};
          const totalCalls = Object.values(endpoints).reduce(
            (sum: number, ep: any) => sum + (ep.total_calls || ep.count || 0),
            0,
          );
          setUsageStats({ total_calls: totalCalls, avg_response_ms: 0 });
        }
      } catch (err) {
        console.error(err);
        notify("Không thể tải dữ liệu API", "error");
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [notify]);

  const apiKey = org?.api_key || "No API key configured";

  const handleCopy = () => {
    if (apiKey && apiKey !== "No API key configured") {
      navigator.clipboard.writeText(apiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="API ACCESS" meta={<Badge variant="live">Production</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-phosphor">API &amp; Webhooks</h1>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Server-to-server risk assessment // machine integration
            </p>
          </div>
          <Badge variant="outline">
            <Zap className="h-3 w-3" />
            Live key
          </Badge>
        </ZoneBody>
      </Zone>

      <Zone label="Production Key">
        <ZoneBody className="flex flex-col gap-3">
          <p className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
            Use this key to authenticate server-to-server requests.
          </p>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1 truncate border border-frame bg-deck px-2.5 py-2 font-mono text-[0.68rem] text-dim">
              {loading ? "Loading..." : apiKey}
            </div>
            <Button variant="ghost" onClick={handleCopy} disabled={loading || apiKey === "No API key configured"}>
              {copied ? <Check className="h-3.5 w-3.5 text-hazard" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={3} className="grid-cols-1 sm:grid-cols-3">
        <ZoneCell className="p-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
              Total API calls
            </span>
            <Zap className="h-3.5 w-3.5 text-ghost" />
          </div>
          <Readout
            value={usageStats?.total_calls?.toLocaleString() || "0"}
            className="mt-1.5"
          />
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
              Organization
            </span>
            <Shield className="h-3.5 w-3.5 text-ghost" />
          </div>
          <p className="mt-2 truncate font-mono text-[0.85rem] font-bold text-phosphor">
            {org?.name || "N/A"}
          </p>
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
              Avg response
            </span>
            <Globe className="h-3.5 w-3.5 text-ghost" />
          </div>
          <Readout
            value={usageStats?.avg_response_ms ? usageStats.avg_response_ms : "—"}
            unit={usageStats?.avg_response_ms ? "MS" : undefined}
            tone="dim"
            className="mt-1.5"
          />
        </ZoneCell>
      </ZoneGrid>

      <Zone label="Webhook Configuration">
        <ZoneBody className="flex flex-col gap-3">
          <p className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
            Receive real-time notifications for high-risk alerts.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="min-w-0 flex-1">
              <Input placeholder="https://your-api.com/webhooks/risk" />
            </div>
            <Button onClick={() => notify("Demo build — webhooks are not persisted", "info")}>
              Save Endpoint
            </Button>
          </div>
          <div className="flex items-start gap-2 border-t border-hair pt-2 font-mono text-[0.55rem] uppercase leading-relaxed tracking-[0.08em] text-ghost">
            <Key className="mt-0.5 h-3 w-3 shrink-0" />
            Webhook payloads are signed with your API key for security validation.
          </div>
        </ZoneBody>
      </Zone>
    </div>
  );
}