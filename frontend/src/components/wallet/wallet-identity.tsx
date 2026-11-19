"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Globe,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";

import type { WalletScanResult, WalletStats } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hazbar } from "@/components/ui/hazbar";
import { Readout } from "@/components/ui/readout";
import { Zone, ZoneBody } from "@/components/ui/zone";
import { hasDivergence } from "./wallet-analytics";

type WalletIdentityProps = {
  address: string;
  chain: string;
  result: WalletScanResult | null;
  stats: WalletStats | null;
  loading?: boolean;
  scanning?: boolean;
  error?: string | null;
  onRescan: () => void;
  onExport: () => void;
};

const LEVEL_VARIANT: Record<string, "critical" | "high" | "medium" | "low"> = {
  CRITICAL: "critical",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
};

export function WalletIdentity({
  address,
  chain,
  result,
  stats,
  loading = false,
  scanning = false,
  error = null,
  onRescan,
  onExport,
}: WalletIdentityProps) {
  const [copied, setCopied] = useState(false);

  const score = Number(result?.headline_score ?? stats?.wallet_info?.risk_score ?? 0);
  const level = result?.headline_level || "LOW";
  const entity = stats?.wallet_info?.entity_type;
  const accountStatus = stats?.account_status;
  const neverScanned = !result || result.status === "never_scanned";
  const divergence = hasDivergence(result);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Zone
      label="WALLET IDENTITY"
      meta={
        <span className="ml-2 inline-flex items-center gap-1">
          {result?.blacklisted ? <Badge variant="critical">Blacklisted</Badge> : null}
          <Badge variant={result?.stale ? "medium" : "live"}>
            {loading ? "Loading" : result?.stale ? "Stale" : "Active"}
          </Badge>
        </span>
      }
    >
      <ZoneBody className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center border border-frame bg-deck">
            <Wallet className="h-5 w-5 text-dim" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <p className="break-all font-mono text-[0.78rem] text-phosphor">{address || "—"}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">
                <Globe className="h-3 w-3" />
                {chain.toUpperCase()}
              </Badge>
              <Badge variant="outline">{accountStatus?.toUpperCase() || "UNKNOWN"}</Badge>
              {entity && <Badge variant="outline">{entity}</Badge>}
              {result?.blacklisted && <Badge variant="critical">Blacklist</Badge>}
              {divergence && <Badge variant="medium">Data divergence</Badge>}
              {result?.model_health?.version_mismatch && <Badge variant="medium">Model drift</Badge>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={copyAddress}>
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy address"}
              </Button>
              <Button variant="outline" size="sm" onClick={onExport} disabled={!result}>
                <Download className="h-3 w-3" /> Export JSON
              </Button>
              <Button variant={neverScanned ? "default" : "outline"} size="sm" onClick={onRescan} disabled={scanning || loading}>
                {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                {scanning ? "Scanning" : neverScanned ? "Run AI scan" : "Re-scan"}
              </Button>
            </div>
          </div>
        </div>

        <div className="w-full shrink-0 border border-frame bg-deck p-3 xl:w-[320px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Headline risk</span>
            <Badge variant={LEVEL_VARIANT[level] || "outline"}>{level}</Badge>
          </div>
          <div className="mt-1 flex items-end gap-2">
            <Readout value={loading ? "—" : score.toFixed(1)} unit="%" tone={score >= 70 ? "hazard" : score >= 50 ? "dim" : "default"} />
            {result && (
              <span className="pb-0.5 font-mono text-[0.55rem] uppercase tracking-[0.05em] text-ghost">
                conf {Math.round(Number(result.confidence || 0) * 100)}%
              </span>
            )}
          </div>
          <div className="relative mt-2">
            <Hazbar value={Number.isFinite(score) ? score : 0} />
            <span className="pointer-events-none absolute left-[50%] top-0 h-1.5 w-px bg-ghost/60" />
            <span className="pointer-events-none absolute left-[70%] top-0 h-1.5 w-px bg-hazard/60" />
            <span className="pointer-events-none absolute left-[90%] top-0 h-1.5 w-px bg-hazard" />
          </div>
          <div className="mt-0.5 flex justify-between font-mono text-[0.45rem] uppercase tracking-[0.04em] text-ghost">
            <span>0</span>
            <span>50</span>
            <span>70</span>
            <span>90</span>
            <span>100</span>
          </div>

          {result ? (
            <>
              <div className="mt-2 grid grid-cols-3 gap-px bg-frame">
                <div className="bg-panel px-2 py-1.5">
                  <p className="font-mono text-[0.45rem] uppercase tracking-[0.07em] text-ghost">Model</p>
                  <p className="font-mono text-[0.65rem] text-phosphor">{Number(result.risk_score || 0).toFixed(1)}</p>
                </div>
                <div className="bg-panel px-2 py-1.5">
                  <p className="font-mono text-[0.45rem] uppercase tracking-[0.07em] text-ghost">Stored</p>
                  <p className="font-mono text-[0.65rem] text-phosphor">
                    {Number(result.stored_risk_score || 0).toFixed(1)}
                  </p>
                </div>
                <div className="bg-panel px-2 py-1.5">
                  <p className="font-mono text-[0.45rem] uppercase tracking-[0.07em] text-ghost">Δ</p>
                  <p className={`font-mono text-[0.65rem] ${divergence ? "text-hazard" : "text-phosphor"}`}>
                    {(Number(result.stored_risk_score || 0) - Number(result.risk_score || 0)).toFixed(1)}
                  </p>
                </div>
              </div>
              <p className="mt-1.5 font-mono text-[0.5rem] uppercase leading-relaxed tracking-[0.04em] text-ghost">
                {result.model || "no model"} · {result.feature_count} features ·{" "}
                {result.assessed_at ? new Date(result.assessed_at).toLocaleString() : "not assessed"} ·{" "}
                {result.cached ? "cached" : "fresh"}
              </p>
            </>
          ) : (
            <p className="mt-2 font-mono text-[0.52rem] uppercase leading-relaxed tracking-[0.05em] text-ghost">
              No assessment stored. Run the local engine to score this wallet.
            </p>
          )}
        </div>
      </ZoneBody>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hazard-hair bg-hazard-glass px-3 py-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.05em] text-hazard">
            <AlertTriangle className="h-3 w-3" /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={onRescan} disabled={scanning}>
            Retry scan
          </Button>
        </div>
      )}

      {result?.blacklisted && (
        <div className="flex items-start gap-2 border-t border-hazard-hair bg-hazard-glass px-3 py-2">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hazard" />
          <p className="font-mono text-[0.55rem] uppercase leading-relaxed tracking-[0.05em] text-hazard">
            Blacklist override active — recommended policy is BLOCK regardless of the model score.
          </p>
        </div>
      )}
    </Zone>
  );
}

export default WalletIdentity;