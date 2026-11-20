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

function titleCase(value: string | null | undefined): string {
  if (!value) return "Unknown";
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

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
  const accountStatus = stats?.account_status ?? stats?.wallet_info?.account_status;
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
    <section className="wallet-panel">
      <div className="flex flex-col gap-5 p-4 md:p-5 xl:flex-row xl:items-stretch xl:justify-between">
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center border border-frame bg-deck">
              <Wallet className="h-5 w-5 text-dim" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="wallet-label">Wallet address</p>
              <h1 className="mt-1 break-all font-mono text-[18px] font-semibold normal-case leading-snug tracking-[-0.02em] text-phosphor md:text-[20px]">
                {address || "—"}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">
                  <Globe className="h-3 w-3" />
                  {titleCase(chain)}
                </Badge>
                <Badge variant="outline">{titleCase(accountStatus)}</Badge>
                {entity ? <Badge variant="outline">{entity}</Badge> : null}
                {result?.blacklisted ? <Badge variant="critical">Blacklisted</Badge> : null}
                {divergence ? <Badge variant="medium">Data divergence</Badge> : null}
                {result?.model_health?.version_mismatch ? <Badge variant="medium">Model drift</Badge> : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={copyAddress}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy address"}
            </Button>
            <Button variant="outline" size="sm" onClick={onExport} disabled={!result}>
              <Download className="h-3.5 w-3.5" /> Export JSON
            </Button>
            <Button
              variant={neverScanned ? "default" : "outline"}
              size="sm"
              onClick={onRescan}
              disabled={scanning || loading}
            >
              {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {scanning ? "Scanning" : neverScanned ? "Run AI scan" : "Re-scan"}
            </Button>
          </div>
        </div>

        <div className="w-full shrink-0 border border-frame bg-deck p-4 xl:w-[350px]">
          <div className="flex items-center justify-between gap-2">
            <span className="wallet-label">Headline risk</span>
            <div className="flex items-center gap-1.5">
              {result?.stale ? <Badge variant="medium">Stale</Badge> : null}
              <Badge variant={LEVEL_VARIANT[level] || "outline"}>{level}</Badge>
            </div>
          </div>

          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`font-mono text-[48px] font-bold leading-none tracking-[-0.05em] ${
                score >= 70 ? "text-hazard" : "text-phosphor"
              }`}
            >
              {loading ? "—" : score.toFixed(1)}
            </span>
            <span className="pb-1 font-mono text-[24px] text-dim">%</span>
            {result ? (
              <span className="ml-auto self-end pb-1 text-right text-[11.5px] leading-tight text-ghost">
                Confidence
                <br />
                <span className="font-mono text-[12.5px] text-dim">
                  {Math.round(Number(result.confidence || 0) * 100)}%
                </span>
              </span>
            ) : null}
          </div>

          <div className="relative mt-4">
            <Hazbar value={Number.isFinite(score) ? score : 0} />
            <span className="pointer-events-none absolute left-[50%] top-0 h-1.5 w-px bg-ghost/60" />
            <span className="pointer-events-none absolute left-[70%] top-0 h-2 w-px bg-hazard/60" />
            <span className="pointer-events-none absolute left-[90%] top-0 h-2 w-px bg-hazard" />
          </div>

          {result ? (
            <>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="border border-frame bg-panel px-3 py-2">
                  <p className="wallet-label">Model</p>
                  <p className="mt-1 font-mono text-[14px] font-semibold text-phosphor">
                    {Number(result.risk_score || 0).toFixed(1)}
                  </p>
                </div>
                <div className="border border-frame bg-panel px-3 py-2">
                  <p className="wallet-label">Stored</p>
                  <p className="mt-1 font-mono text-[14px] font-semibold text-phosphor">
                    {Number(result.stored_risk_score || 0).toFixed(1)}
                  </p>
                </div>
                <div className="border border-frame bg-panel px-3 py-2">
                  <p className="wallet-label">Difference</p>
                  <p
                    className={`mt-1 font-mono text-[14px] font-semibold ${
                      divergence ? "text-hazard" : "text-phosphor"
                    }`}
                  >
                    {(Number(result.stored_risk_score || 0) - Number(result.risk_score || 0)).toFixed(1)}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-[11.5px] leading-relaxed text-ghost">
                {result.model || "No model"} · {result.feature_count} features ·{" "}
                {result.assessed_at ? new Date(result.assessed_at).toLocaleString() : "not assessed"} ·{" "}
                {result.cached ? "cached" : "fresh"}
              </p>
            </>
          ) : (
            <p className="mt-4 text-[12px] leading-relaxed text-dim">
              No assessment stored. Run the local engine to score this wallet.
            </p>
          )}
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hazard-hair bg-hazard-glass px-4 py-3">
          <span className="inline-flex items-center gap-2 text-[12.5px] text-hazard">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={onRescan} disabled={scanning}>
            Retry scan
          </Button>
        </div>
      )}

      {result?.blacklisted && (
        <div className="flex items-start gap-2.5 border-t border-hazard-hair bg-hazard-glass px-4 py-3">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-hazard" />
          <p className="text-[12.5px] leading-relaxed text-hazard">
            Blacklist override is active. Recommended policy is to block regardless of the model score.
          </p>
        </div>
      )}
    </section>
  );
}

export default WalletIdentity;