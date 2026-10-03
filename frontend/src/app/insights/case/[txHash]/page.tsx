"use client";

export const dynamic = "force-dynamic";

import { Suspense } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { authFetch } from "@/lib/auth-fetch";
import { ArrowLeft, History, Loader2 } from "lucide-react";

type CaseHistoryResponse = {
  tx_hash: string;
  status: string;
  assigned_to: string | null;
  history: Array<{
    id: string;
    action: string;
    state: string;
    analyst_id: string | null;
    note: string | null;
    created_at: string | null;
  }>;
};

async function fetchCaseHistory(txHash: string): Promise<CaseHistoryResponse> {
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";
  const response = await authFetch(`${API_BASE}/cases/${encodeURIComponent(txHash)}/history`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to fetch case history");
  }
  return response.json();
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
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

  const { data, isLoading, error } = useQuery({
    queryKey: ["caseInsight", txHash],
    queryFn: () => fetchCaseHistory(txHash),
    enabled: !!txHash,
  });
  const searchParams = useSearchParams();
  const role = searchParams.get("role");
  const feature = searchParams.get("feature");
  const chain = searchParams.get("chain") || "ethereum";
  const backQuery = role || feature ? `?${new URLSearchParams({ role: role ?? "system_admin", feature: feature ?? "0", chain }).toString()}` : "";
  const backHref = `/reporting/dashboard${backQuery}`;

  return (
    <div className="min-h-screen bg-bg-panel p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">Case Drill-down</h1>
            <p className="mt-1 font-mono text-xs text-text-muted break-all">{txHash}</p>
          </div>
          <div className="text-xs text-text-primary">
            <Link href={backHref} className="hover:text-text-secondary">Dashboard</Link>
            <span className="mx-2">/</span>
            <span className="text-text-secondary">Case insight</span>
          </div>
          <Link href={backHref} className="inline-flex items-center gap-2 text-sm text-text-muted transition hover:text-text-primary">
            <ArrowLeft className="h-4 w-4" />
            Back to context
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Metric title="Current status" value={isLoading || !data ? "-" : data.status} />
          <Metric title="Assigned to" value={isLoading || !data ? "-" : data.assigned_to || "Unassigned"} />
          <Metric title="History items" value={isLoading || !data ? "-" : String(data.history.length)} />
        </div>

        <section className="rounded-none border border-border-weak bg-bg-panel p-4">
          <h2 className="mb-3 text-lg font-semibold text-text-primary">Case Action Timeline</h2>
          {isLoading ? <p className="text-text-muted">Loading case history...</p> : null}
          {error ? <p className="text-accent-red">Cannot load case history.</p> : null}
          {!isLoading && !error ? (
            <div className="space-y-2">
              {(data?.history || []).map((entry) => (
                <div key={entry.id} className="rounded-none border border-border-weak bg-bg-panel p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-text-primary">
                      <History className="h-4 w-4 text-text-muted" />
                      {entry.action}
                    </span>
                    <span className="text-text-secondary">{entry.state}</span>
                  </div>
                  <p className="mt-1 text-xs text-text-primary">Analyst: {entry.analyst_id || "-"}</p>
                  <p className="mt-1 text-xs text-text-primary">{formatDateTime(entry.created_at)}</p>
                  {entry.note ? <p className="mt-2 text-sm text-text-secondary">{entry.note}</p> : null}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function InsightFallback({ title }: { title: string }) {
  return (
    <div className="min-h-screen bg-bg-panel p-4 md:p-6 text-text-muted">
      {title} loading...
    </div>
  );
}

function Metric({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-none border border-border-weak bg-bg-panel p-4">
      <p className="text-xs uppercase tracking-[0.2em] text-text-primary">{title}</p>
      <p className="mt-2 text-lg font-semibold text-text-primary break-all">{value}</p>
    </div>
  );
}
