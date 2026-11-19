"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Eye,
  Gavel,
  Loader2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

import type { WalletScanResult } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { DetailDialog } from "@/components/ui/detail-dialog";
import {
  type VerdictAction,
  buildVerdictFactors,
  formatPercent,
  hasDivergence,
  recommendedAction,
  riskLevelFromScore,
} from "./wallet-analytics";

type ActionKind = "monitor" | "escalate" | "block";

type WalletVerdictProps = {
  result: WalletScanResult | null;
  loading?: boolean;
  actionBusy?: ActionKind | null;
  onAction: (action: ActionKind) => void;
};

const LEVEL_VARIANT: Record<string, "critical" | "high" | "medium" | "low"> = {
  CRITICAL: "critical",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
};

const SOURCE_VARIANT: Record<string, "critical" | "high" | "medium" | "low" | "outline"> = {
  BLACKLIST: "critical",
  HEURISTIC: "high",
  ML: "medium",
  NETWORK: "medium",
  STORED: "outline",
};

const ACTION_COPY: Record<ActionKind, { title: string; body: string; confirm: string }> = {
  monitor: {
    title: "Add to watchlist",
    body: "No account status changes. The wallet stays active and is noted for analyst follow-up.",
    confirm: "Acknowledge",
  },
  escalate: {
    title: "Escalate to review",
    body: "Sets the account status to under_review. The status change and reason are written to AuditLog and an alert is raised.",
    confirm: "Escalate",
  },
  block: {
    title: "Block wallet",
    body: "Sets the account status to frozen. This is a destructive action: the wallet is blocked operationally, an alert is raised, and the decision is written to AuditLog.",
    confirm: "Freeze wallet",
  },
};

function actionIcon(action: VerdictAction) {
  if (action === "BLOCK_WALLET") return <Ban className="h-4 w-4" />;
  if (action === "ESCALATE") return <Gavel className="h-4 w-4" />;
  return <Eye className="h-4 w-4" />;
}

export function WalletVerdict({
  result,
  loading = false,
  actionBusy = null,
  onAction,
}: WalletVerdictProps) {
  const [confirm, setConfirm] = useState<ActionKind | null>(null);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16">
        <Loader2 className="h-5 w-5 animate-spin text-dim" />
        <p className="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">Building verdict...</p>
      </div>
    );
  }

  if (!result || result.status === "never_scanned") {
    return (
      <Empty message="No assessment yet. Run an AI scan to generate a verdict." />
    );
  }

  const level = result.headline_level || riskLevelFromScore(result.headline_score);
  const action = recommendedAction(level, result.blacklisted);
  const factors = buildVerdictFactors(result);
  const divergence = hasDivergence(result);

  return (
    <div className="flex flex-col gap-3">
      <div className="border border-frame bg-deck">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-frame px-3 py-2">
          <div className="flex items-center gap-2">
            {actionIcon(action)}
            <span className="font-mono text-[0.6rem] uppercase tracking-[0.07em] text-dim">Recommended action</span>
            <Badge variant={action === "BLOCK_WALLET" ? "critical" : action === "ESCALATE" ? "high" : "outline"}>
              {action.replace("_", " ")}
            </Badge>
          </div>
          <Badge variant={LEVEL_VARIANT[level] || "outline"}>{level}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-px bg-frame sm:grid-cols-4">
          <div className="bg-panel p-2.5">
            <p className="font-mono text-[0.5rem] uppercase tracking-[0.08em] text-ghost">Headline</p>
            <p className={`mt-1 font-mono text-xl font-bold leading-none ${result.headline_score >= 70 ? "text-hazard" : "text-phosphor"}`}>
              {Number(result.headline_score || 0).toFixed(1)}%
            </p>
          </div>
          <div className="bg-panel p-2.5">
            <p className="font-mono text-[0.5rem] uppercase tracking-[0.08em] text-ghost">Model / stored</p>
            <p className="mt-1 font-mono text-[0.7rem] text-phosphor">
              {Number(result.risk_score || 0).toFixed(1)} / {Number(result.stored_risk_score || 0).toFixed(1)}
            </p>
            <p className={`font-mono text-[0.5rem] ${divergence ? "text-hazard" : "text-ghost"}`}>
              Δ {(Number(result.stored_risk_score || 0) - Number(result.risk_score || 0)).toFixed(1)}
            </p>
          </div>
          <div className="bg-panel p-2.5">
            <p className="font-mono text-[0.5rem] uppercase tracking-[0.08em] text-ghost">Confidence</p>
            <p className="mt-1 font-mono text-[0.7rem] text-phosphor">{formatPercent(Number(result.confidence || 0), 0)}</p>
          </div>
          <div className="bg-panel p-2.5">
            <p className="font-mono text-[0.5rem] uppercase tracking-[0.08em] text-ghost">Signals</p>
            <p className="mt-1 font-mono text-[0.7rem] text-phosphor">{result.detection_count}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-frame px-3 py-1.5 font-mono text-[0.52rem] uppercase tracking-[0.06em] text-ghost">
          <span>{result.model || "no model"} · assessed {result.assessed_at ? new Date(result.assessed_at).toLocaleString() : "—"}</span>
          <span>{result.stale ? "STALE ASSESSMENT" : result.cached ? "CACHED (≤10 MIN)" : "FRESH SCAN"}</span>
        </div>
      </div>

      {result.blacklisted && (
        <div className="flex items-start gap-2 border-l-2 border-hazard bg-hazard-glass px-2.5 py-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-hazard" />
          <div>
            <p className="font-mono text-[0.6rem] font-bold uppercase tracking-[0.06em] text-hazard">Blacklist match</p>
            <p className="font-mono text-[0.55rem] leading-relaxed text-hazard">
              Address is on the active blacklist. Score override applies; blocking is the default policy.
            </p>
          </div>
        </div>
      )}

      {divergence && (
        <div className="flex items-start gap-2 border-l-2 border-hazard bg-hazard-glass px-2.5 py-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-hazard" />
          <div>
            <p className="font-mono text-[0.6rem] font-bold uppercase tracking-[0.06em] text-hazard">Data divergence</p>
            <p className="font-mono text-[0.55rem] leading-relaxed text-hazard">
              Stored score differs from the latest model score by more than 20 points. The headline keeps the higher
              value; the stored-only signal is listed as a factor.
            </p>
          </div>
        </div>
      )}

      <div className="border border-frame bg-deck">
        <header className="flex items-center gap-1.5 border-b border-frame px-2.5 py-1.5">
          <Sparkles className="h-3 w-3 text-dim" />
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-dim">Ranked factors</span>
          <Badge variant="outline" className="ml-auto">{factors.length}</Badge>
        </header>
        <div className="divide-y divide-hair">
          {factors.length === 0 ? (
            <p className="px-2.5 py-4 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
              No signals above threshold.
            </p>
          ) : (
            factors.map((factor) => (
              <div key={factor.id} className="flex items-start justify-between gap-2 px-2.5 py-1.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={SOURCE_VARIANT[factor.source] || "outline"}>{factor.source}</Badge>
                    <span className="font-mono text-[0.58rem] text-phosphor">{factor.label}</span>
                  </div>
                  {factor.detail && (
                    <p className="mt-0.5 font-mono text-[0.52rem] leading-relaxed text-ghost">{factor.detail}</p>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[0.68rem] font-bold text-hazard">{factor.impact}</span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="border border-frame bg-deck p-2.5">
        <p className="font-mono text-[0.55rem] uppercase tracking-[0.07em] text-ghost">Narrative</p>
        <p className="mt-1 font-mono text-[0.62rem] leading-relaxed text-dim">
          &quot;{result.ai_insight || "No narrative returned by the engine."}&quot;
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setConfirm("monitor")}
          disabled={Boolean(actionBusy)}
        >
          {actionBusy === "monitor" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
          Monitor
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setConfirm("escalate")}
          disabled={Boolean(actionBusy)}
        >
          {actionBusy === "escalate" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Gavel className="h-3 w-3" />}
          Escalate
        </Button>
        <Button
          variant={action === "BLOCK_WALLET" ? "destructive" : "outline"}
          size="sm"
          onClick={() => setConfirm("block")}
          disabled={Boolean(actionBusy)}
        >
          {actionBusy === "block" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ban className="h-3 w-3" />}
          Block
        </Button>
        <Link
          href={`/reporting/dashboard?feature=4` }
          className="ml-auto inline-flex items-center gap-1 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost hover:text-hazard"
        >
          View alerts <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>

      <p className="font-mono text-[0.5rem] uppercase leading-relaxed tracking-[0.05em] text-ghost">
        Actions require confirmation and write an AuditLog entry plus an alert through PUT /wallet/{"{address}"}/status.
        The scan endpoint itself never changes account status.
      </p>

      <DetailDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm ? ACTION_COPY[confirm].title : ""}
        subtitle={confirm ? `Target ${result.address}` : undefined}
      >
        {confirm && (
          <div className="flex flex-col gap-3">
            <p className="leading-relaxed">{ACTION_COPY[confirm].body}</p>
            <div className="border border-frame bg-panel p-2">
              <p className="text-[0.55rem] uppercase tracking-[0.06em] text-ghost">Reason recorded</p>
              <p className="mt-0.5 text-phosphor">
                AI verdict: {level} (headline {Number(result.headline_score || 0).toFixed(1)}%)
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirm(null)} disabled={Boolean(actionBusy)}>
                Cancel
              </Button>
              <Button
                variant={confirm === "block" ? "destructive" : "default"}
                size="sm"
                disabled={Boolean(actionBusy)}
                onClick={() => {
                  const target = confirm;
                  setConfirm(null);
                  onAction(target);
                }}
              >
                {actionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                {ACTION_COPY[confirm].confirm}
              </Button>
            </div>
          </div>
        )}
      </DetailDialog>
    </div>
  );
}

export default WalletVerdict;