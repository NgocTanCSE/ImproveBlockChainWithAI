"use client";

export const dynamic = "force-dynamic";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAPI } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import {
  ArrowLeft,
  History,
  Loader2,
  Copy,
  Check,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Layers,
  Ban,
  Clock,
} from "lucide-react";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";

type CaseTransaction = {
  tx_hash: string;
  from_address: string;
  to_address: string | null;
  value_wei: string;
  value_eth: number;
  block_number: number | null;
  timestamp: string | null;
  risk_score: number | null;
  is_flagged: boolean;
  flag_reason: string | null;
  chain_id: string;
  gas_price: string | null;
  gas_used: number | null;
  status: number | null;
  updated_at: string | null;
};

type CaseHistoryItem = {
  id: string;
  action: string;
  state: string;
  analyst_id: string | null;
  note: string | null;
  created_at: string | null;
};

type CaseHistoryResponse = {
  tx_hash: string;
  status: string;
  assigned_to: string | null;
  transaction?: CaseTransaction | null;
  history: CaseHistoryItem[];
};

async function fetchCaseHistory(txHash: string): Promise<CaseHistoryResponse> {
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";
  const response = await fetchAPI(`${API_BASE}/cases/${encodeURIComponent(txHash)}/history`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to fetch case history");
  }
  return response.json();
}

async function applyCaseAction(
  txHash: string,
  action: "CONFIRM_FRAUD" | "DISMISS" | "ESCALATE",
  note?: string,
) {
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";
  const response = await fetchAPI(`${API_BASE}/cases/${encodeURIComponent(txHash)}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, note: note || undefined }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Action failed" }));
    throw new Error(err.detail || "Action failed");
  }
  return response.json();
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function riskTier(score: number | null | undefined): { label: string; tone: "critical" | "high" | "medium" | "low" } {
  if (score == null) return { label: "UNKNOWN", tone: "low" };
  const pct = score <= 1 ? score * 100 : score;
  if (pct >= 80) return { label: "CRITICAL", tone: "critical" };
  if (pct >= 50) return { label: "HIGH", tone: "high" };
  if (pct >= 20) return { label: "MEDIUM", tone: "medium" };
  return { label: "LOW", tone: "low" };
}

function statusTone(status: string | null | undefined): "critical" | "safe" | "outline" | "high" {
  switch ((status || "").toUpperCase()) {
    case "FRAUD":
      return "critical";
    case "VERIFIED":
      return "safe";
    case "IGNORED":
      return "outline";
    case "PENDING":
    default:
      return "high";
  }
}

export default function CaseInsightPage() {
  return (
    <Suspense fallback={<InsightFallback title="Case Drill-down" />}>
      <CaseInsightContent />
    </Suspense>
  );
}

function CaseInsightContent() {
  const params = useParams<{ txHash: string }>();
  const txHash = decodeURIComponent(params.txHash || "");

  const [copied, setCopied] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const [actingAction, setActingAction] = useState<string | null>(null);

  const { notify } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ["caseInsight", txHash],
    queryFn: () => fetchCaseHistory(txHash),
    enabled: !!txHash,
  });

  const searchParams = useSearchParams();
  const feature = searchParams.get("feature");
  const chain = searchParams.get("chain") || "ethereum";
  const backQuery = feature
    ? `?${new URLSearchParams({ feature: feature ?? "0", chain }).toString()}`
    : "";
  const backHref = `/reporting/dashboard${backQuery}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(txHash);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleAction = async (action: "CONFIRM_FRAUD" | "DISMISS" | "ESCALATE") => {
    if (actingAction) return;
    setActingAction(action);
    try {
      await applyCaseAction(txHash, action, actionNote);
      notify(`Đã cập nhật case: ${action}`, "success");
      setActionNote("");
      await queryClient.invalidateQueries({ queryKey: ["caseInsight", txHash] });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Thao tác thất bại";
      notify(msg, "error");
    } finally {
      setActingAction(null);
    }
  };

  const txData = data?.transaction;
  const tier = riskTier(txData?.risk_score);
  const riskPct = txData?.risk_score != null ? (txData.risk_score <= 1 ? txData.risk_score * 100 : txData.risk_score) : 0;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-[var(--zone-gap)] bg-canvas p-3 text-phosphor md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.58rem] uppercase tracking-[0.08em]">
        <div className="flex items-center gap-1.5 text-ghost">
          <Link href={backHref} className="text-ghost transition-colors hover:text-hazard">
            Dashboard
          </Link>
          <span>/</span>
          <span className="text-dim">Case insight</span>
        </div>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 border border-frame px-2 py-1 text-ghost transition-colors hover:border-hazard-hair hover:text-hazard"
        >
          <ArrowLeft className="h-3 w-3" /> Back to context
        </Link>
      </div>

      <Zone label="CASE" meta={data?.status ? <Badge variant={statusTone(data.status)}>{data.status}</Badge> : undefined}>
        <ZoneBody className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-phosphor">Case Drill-down</h1>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="truncate font-mono text-[0.62rem] text-ghost">{txHash}</span>
              <button
                type="button"
                onClick={handleCopy}
                title="Copy tx hash"
                className="inline-flex items-center gap-1 border border-frame px-1.5 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost transition-colors hover:border-hazard-hair hover:text-hazard"
              >
                {copied ? <Check className="h-3 w-3 text-hazard" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
          {txData?.chain_id && (
            <Badge variant="outline">{txData.chain_id}</Badge>
          )}
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Status</span>
          <div className="mt-2">
            <Badge variant={statusTone(data?.status)}>{isLoading || !data ? "—" : data.status}</Badge>
          </div>
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Assigned to</span>
          <p className="mt-2 truncate font-mono text-[0.68rem] text-phosphor">
            {isLoading || !data ? "—" : data.assigned_to || "Unassigned"}
          </p>
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">Risk score</span>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <Readout value={isLoading || !txData ? "—" : riskPct.toFixed(1)} unit="%" tone={riskPct > 50 ? "hazard" : "default"} />
            <Badge variant={tier.tone}>{tier.label}</Badge>
          </div>
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">History items</span>
          <Readout value={isLoading || !data ? "—" : data.history.length} className="mt-1.5" />
        </ZoneCell>
      </ZoneGrid>

      <Zone label="ANALYST ACTIONS" meta={<Badge variant="outline">Queue</Badge>}>
        <ZoneBody className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={!!actingAction}
              onClick={() => void handleAction("CONFIRM_FRAUD")}
            >
              {actingAction === "CONFIRM_FRAUD" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Ban className="h-3.5 w-3.5" />
              )}
              Confirm Fraud
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!!actingAction}
              onClick={() => void handleAction("DISMISS")}
            >
              {actingAction === "DISMISS" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Dismiss
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!!actingAction}
              onClick={() => void handleAction("ESCALATE")}
            >
              {actingAction === "ESCALATE" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-hazard" />
              )}
              Escalate
            </Button>
          </div>
          <Input
            value={actionNote}
            onChange={(e) => setActionNote(e.target.value)}
            placeholder="Investigation note (optional) — e.g. destination interacts with Tornado Cash..."
          />
        </ZoneBody>
      </Zone>

      <Zone label="TRANSACTION OVERVIEW">
        <ZoneBody>
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading transaction record...
            </div>
          ) : txData ? (
            <div className="grid gap-px bg-frame sm:grid-cols-2">
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  From address
                </span>
                <p className="mt-1 break-all font-mono text-[0.62rem] text-phosphor">
                  {txData.from_address || "-"}
                </p>
              </div>
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  To address
                </span>
                <p className="mt-1 break-all font-mono text-[0.62rem] text-phosphor">
                  {txData.to_address || "-"}
                </p>
              </div>
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  Value
                </span>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-[0.72rem] font-bold text-phosphor">
                    {txData.value_eth != null ? `${txData.value_eth.toFixed(4)} ETH` : "-"}
                  </span>
                  <span className="truncate font-mono text-[0.55rem] text-ghost">
                    {txData.value_wei ? `${txData.value_wei} wei` : ""}
                  </span>
                </div>
              </div>
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  Block &amp; time
                </span>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-[0.62rem] text-phosphor">
                    {txData.block_number != null ? `#${txData.block_number}` : "-"}
                  </span>
                  <span className="font-mono text-[0.55rem] text-dim">
                    {formatDateTime(txData.timestamp)}
                  </span>
                </div>
              </div>
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  Risk status
                </span>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-[0.62rem] ${
                      txData.is_flagged ? "text-hazard" : "text-dim"
                    }`}
                  >
                    {txData.is_flagged ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {txData.is_flagged ? "Flagged" : "No anomaly detected"}
                  </span>
                  {txData.flag_reason && (
                    <span className="font-mono text-[0.55rem] text-ghost">({txData.flag_reason})</span>
                  )}
                </div>
              </div>
              <div className="bg-panel p-2.5">
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
                  On-chain status
                </span>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[0.62rem]">
                  <span className={txData.status === 0 ? "text-hazard" : "text-phosphor"}>
                    {txData.status === 1
                      ? "Success"
                      : txData.status === 0
                        ? "Failed"
                        : "Confirmed"}
                  </span>
                  {txData.gas_used != null && (
                    <span className="text-[0.55rem] text-ghost">Gas used: {txData.gas_used}</span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <Empty message="No transaction record found for this hash" />
          )}
          {txData && (
            <div className="mt-3 max-w-sm">
              <Hazbar value={riskPct} label="Case hazard" />
            </div>
          )}
        </ZoneBody>
      </Zone>

      <Zone label="CASE TIMELINE" meta={<Badge variant="outline">{data?.history.length ?? 0} EVENTS</Badge>}>
        <ZoneBody className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading case history...
            </div>
          ) : error ? (
            <div className="m-3 border border-hazard-hair bg-hazard-glass p-3 font-mono text-[0.62rem] text-hazard">
              Could not load case history. Please retry.
            </div>
          ) : (data?.history || []).length === 0 ? (
            <div className="px-4 py-8 text-center">
              <div className="mx-auto flex h-9 w-9 items-center justify-center border border-frame bg-deck text-ghost">
                <Clock className="h-4 w-4" />
              </div>
              <p className="mt-2 font-mono text-[0.65rem] uppercase tracking-[0.06em] text-phosphor">
                No action history
              </p>
              <p className="mx-auto mt-1 max-w-md font-mono text-[0.6rem] leading-relaxed text-ghost">
                Case is <span className="text-phosphor">{data?.status || "PENDING"}</span>. No analyst
                has classified it yet. Use the actions above to record a decision.
              </p>
            </div>
          ) : (
            <div>
              {(data?.history || []).map((entry) => (
                <div key={entry.id} className="border-b border-hair px-3 py-2.5 last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.05em] text-phosphor">
                      <History className="h-3.5 w-3.5 text-ghost" />
                      {entry.action}
                    </span>
                    <Badge variant={statusTone(entry.state)}>{entry.state}</Badge>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-4 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-ghost">
                    <span>
                      Analyst: <span className="text-dim">{entry.analyst_id || "System"}</span>
                    </span>
                    <span>{formatDateTime(entry.created_at)}</span>
                  </div>
                  {entry.note && (
                    <div className="mt-1.5 border-l-2 border-frame bg-deck px-2 py-1.5 font-mono text-[0.6rem] text-dim">
                      {entry.note}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </ZoneBody>
      </Zone>

      <div className="flex items-center gap-1.5 px-1 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
        <Layers className="h-3 w-3" />
        {"Evidence chain // "}
        {chain.toUpperCase()}
        {" // append-only"}
      </div>
    </div>
  );
}

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center gap-2 bg-canvas font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span>{title} loading...</span>
    </div>
  );
}