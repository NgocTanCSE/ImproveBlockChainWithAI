"use client";

export const dynamic = "force-dynamic";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { authFetch } from "@/lib/auth-fetch";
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
  Send,
} from "lucide-react";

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
  const response = await authFetch(`${API_BASE}/cases/${encodeURIComponent(txHash)}/history`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to fetch case history");
  }
  return response.json();
}

async function applyCaseAction(txHash: string, action: "CONFIRM_FRAUD" | "DISMISS" | "ESCALATE", note?: string) {
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";
  const response = await authFetch(`${API_BASE}/cases/${encodeURIComponent(txHash)}/action`, {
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

function getRiskTierBadge(score: number | null | undefined): string {
  if (score == null) return "border-border-weak text-text-muted bg-bg-panel";
  const pct = score <= 1 ? score * 100 : score;
  if (pct >= 80) return "border-red-500/50 bg-red-500/15 text-red-300";
  if (pct >= 50) return "border-amber-500/50 bg-amber-500/15 text-amber-300";
  if (pct >= 20) return "border-yellow-500/50 bg-yellow-500/15 text-yellow-300";
  return "border-emerald-500/50 bg-emerald-500/15 text-emerald-300";
}

function getRiskTierLabel(score: number | null | undefined): string {
  if (score == null) return "UNKNOWN";
  const pct = score <= 1 ? score * 100 : score;
  if (pct >= 80) return "CRITICAL";
  if (pct >= 50) return "HIGH";
  if (pct >= 20) return "MEDIUM";
  return "LOW";
}

function getStatusBadge(status: string | null | undefined): string {
  switch ((status || "").toUpperCase()) {
    case "FRAUD":
      return "border-red-500/50 bg-red-500/15 text-red-300";
    case "VERIFIED":
      return "border-emerald-500/50 bg-emerald-500/15 text-emerald-300";
    case "IGNORED":
      return "border-border-weak bg-bg-elevated text-text-muted";
    case "PENDING":
    default:
      return "border-amber-500/50 bg-amber-500/15 text-amber-300";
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
  const role = searchParams.get("role");
  const feature = searchParams.get("feature");
  const chain = searchParams.get("chain") || "ethereum";
  const backQuery = role || feature ? `?${new URLSearchParams({ role: role ?? "system_admin", feature: feature ?? "0", chain }).toString()}` : "";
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

  return (
    <div className="min-h-screen bg-bg-panel p-4 md:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Header / Context Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-weak pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold text-text-primary">Case Drill-down</h1>
              {data?.status && (
                <span className={`px-2 py-0.5 text-xs font-mono font-medium border ${getStatusBadge(data.status)}`}>
                  {data.status}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <p className="font-mono text-xs text-text-muted break-all">{txHash}</p>
              <button
                type="button"
                onClick={handleCopy}
                title="Sao chép Tx Hash"
                className="inline-flex items-center justify-center p-1 text-text-muted hover:text-text-primary"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-accent-green" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-xs text-text-primary hidden sm:block">
              <Link href={backHref} className="hover:text-text-secondary">Dashboard</Link>
              <span className="mx-2">/</span>
              <span className="text-text-secondary">Case insight</span>
            </div>
            <Link
              href={backHref}
              className="inline-flex items-center gap-2 rounded-none border border-border-weak bg-bg-elevated px-3 py-1.5 text-xs text-text-primary transition hover:border-white/20"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to context
            </Link>
          </div>
        </div>

        {/* Top Metrics Row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric title="Current status" value={isLoading || !data ? "-" : data.status} badgeClass={getStatusBadge(data?.status)} />
          <Metric title="Assigned to" value={isLoading || !data ? "-" : data.assigned_to || "Unassigned"} />
          <Metric
            title="Risk score"
            value={
              isLoading || !txData
                ? "-"
                : txData.risk_score != null
                  ? `${(txData.risk_score * 100).toFixed(1)}%`
                  : "0.0%"
            }
            badgeClass={getRiskTierBadge(txData?.risk_score)}
            subtitle={txData ? getRiskTierLabel(txData.risk_score) : undefined}
          />
          <Metric title="History items" value={isLoading || !data ? "-" : String(data.history.length)} />
        </div>

        {/* Quick Triage Actions Panel */}
        <section className="rounded-none border border-border-weak bg-bg-elevated/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Xử lý điều tra (Analyst Actions)</h2>
              <p className="text-xs text-text-muted">Phân loại hoặc chuyển trạng thái của vụ việc này</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!!actingAction}
                onClick={() => void handleAction("CONFIRM_FRAUD")}
                className="inline-flex items-center gap-1.5 rounded-none border border-red-500/50 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-500/20 disabled:opacity-50"
              >
                {actingAction === "CONFIRM_FRAUD" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5 text-accent-red" />}
                Confirm Fraud
              </button>
              <button
                type="button"
                disabled={!!actingAction}
                onClick={() => void handleAction("DISMISS")}
                className="inline-flex items-center gap-1.5 rounded-none border border-border-weak bg-bg-elevated px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:text-text-primary disabled:opacity-50"
              >
                {actingAction === "DISMISS" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Dismiss
              </button>
              <button
                type="button"
                disabled={!!actingAction}
                onClick={() => void handleAction("ESCALATE")}
                className="inline-flex items-center gap-1.5 rounded-none border border-emerald-500/50 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-50"
              >
                {actingAction === "ESCALATE" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5 text-accent-green" />}
                Escalate
              </button>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              placeholder="Ghi chú điều tra (tùy chọn, ví dụ: Ví đích tương tác Tornado Cash)..."
              className="flex-1 rounded-none border border-border-weak bg-bg-panel px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-white/30 focus:outline-none"
            />
          </div>
        </section>

        {/* Transaction Details Card */}
        <section className="rounded-none border border-border-weak bg-bg-panel p-5">
          <div className="flex items-center justify-between border-b border-border-weak pb-3 mb-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-text-secondary" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-text-primary">
                Chi tiết giao dịch (Transaction Overview)
              </h2>
            </div>
            {txData?.chain_id && (
              <span className="rounded-none border border-border-weak bg-bg-elevated px-2 py-0.5 font-mono text-[11px] uppercase text-text-secondary">
                {txData.chain_id}
              </span>
            )}
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center p-8 text-text-muted gap-2 text-xs">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang tải dữ liệu giao dịch...
            </div>
          ) : txData ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Ví gửi (From Address)</span>
                <div className="font-mono text-xs text-text-primary break-all bg-bg-elevated p-2.5 border border-border-weak">
                  {txData.from_address || "-"}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Ví nhận (To Address)</span>
                <div className="font-mono text-xs text-text-primary break-all bg-bg-elevated p-2.5 border border-border-weak">
                  {txData.to_address || "-"}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Giá trị giao dịch (Value)</span>
                <div className="bg-bg-elevated p-2.5 border border-border-weak flex items-baseline justify-between">
                  <div className="text-sm font-semibold text-text-primary">
                    {txData.value_eth != null ? `${txData.value_eth.toFixed(4)} ETH` : "-"}
                  </div>
                  <div className="font-mono text-[10px] text-text-muted truncate ml-2">
                    {txData.value_wei ? `${txData.value_wei} Wei` : ""}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Khối & Thời gian (Block & Time)</span>
                <div className="bg-bg-elevated p-2.5 border border-border-weak flex items-baseline justify-between text-xs">
                  <span className="font-mono text-text-primary">
                    {txData.block_number != null ? `Block #${txData.block_number}` : "-"}
                  </span>
                  <span className="text-[11px] text-text-secondary">{formatDateTime(txData.timestamp)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Trạng thái rủi ro (Risk Status)</span>
                <div className="bg-bg-elevated p-2.5 border border-border-weak flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {txData.is_flagged ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-accent-red font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Gắn cờ nghi ngờ
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-accent-green font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Chưa phát hiện bất thường
                      </span>
                    )}
                  </div>
                  {txData.flag_reason && (
                    <span className="text-[11px] text-text-muted italic">({txData.flag_reason})</span>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-text-muted">Thực thi On-chain (Status)</span>
                <div className="bg-bg-elevated p-2.5 border border-border-weak flex items-center justify-between text-xs">
                  <span className="text-text-primary">
                    {txData.status === 1 ? (
                      <span className="text-accent-green">Thành công (Success)</span>
                    ) : txData.status === 0 ? (
                      <span className="text-accent-red">Thất bại (Failed)</span>
                    ) : (
                      <span className="text-text-muted">Đã xác nhận</span>
                    )}
                  </span>
                  {txData.gas_used != null && (
                    <span className="text-[10px] font-mono text-text-muted">Gas used: {txData.gas_used}</span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-none border border-dashed border-border-weak bg-bg-elevated/20 p-6 text-center text-xs text-text-muted">
              Không tìm thấy bản ghi giao dịch chi tiết cho mã hash này.
            </div>
          )}
        </section>

        {/* Case Action Timeline */}
        <section className="rounded-none border border-border-weak bg-bg-panel p-5">
          <div className="flex items-center gap-2 border-b border-border-weak pb-3 mb-4">
            <History className="h-4 w-4 text-text-secondary" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-text-primary">
              Lịch sử xử lý vụ việc (Case Action Timeline)
            </h2>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center p-6 text-text-muted gap-2 text-xs">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang tải lịch sử vụ việc...
            </div>
          ) : null}

          {error ? (
            <div className="p-4 text-xs text-accent-red bg-red-500/10 border border-red-500/30">
              Không thể tải lịch sử vụ việc. Vui lòng thử lại sau.
            </div>
          ) : null}

          {!isLoading && !error && (data?.history || []).length === 0 ? (
            <div className="rounded-none border border-dashed border-border-weak bg-bg-panel/50 p-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-none bg-bg-elevated text-text-muted border border-border-weak">
                <Clock className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-medium text-text-primary">
                Chưa có lịch sử xử lý (No Action History)
              </h3>
              <p className="mt-1 text-xs text-text-muted max-w-md mx-auto leading-relaxed">
                Vụ việc này đang ở trạng thái <strong className="text-text-primary">{data?.status || "PENDING"}</strong>. Chưa có điều tra viên nào thực hiện phân loại. Bạn có thể sử dụng các nút thao tác phía trên (<strong>Confirm Fraud</strong>, <strong>Dismiss</strong>, <strong>Escalate</strong>) để ghi nhận hành động xử lý.
              </p>
            </div>
          ) : null}

          {!isLoading && !error && (data?.history || []).length > 0 ? (
            <div className="space-y-2.5">
              {(data?.history || []).map((entry) => (
                <div key={entry.id} className="rounded-none border border-border-weak bg-bg-elevated/60 p-3.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 font-medium text-text-primary">
                      <History className="h-4 w-4 text-text-muted" />
                      {entry.action}
                    </span>
                    <span className={`px-2 py-0.5 text-xs font-mono font-medium border ${getStatusBadge(entry.state)}`}>
                      {entry.state}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-text-secondary">
                    <span>Điều tra viên: <strong className="font-mono text-text-primary">{entry.analyst_id || "System"}</strong></span>
                    <span>Thời gian: {formatDateTime(entry.created_at)}</span>
                  </div>
                  {entry.note && (
                    <div className="mt-2 text-xs bg-bg-panel p-2 border border-border-weak/50 text-text-primary">
                      {entry.note}
                    </div>
                  )}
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
    <div className="min-h-screen bg-bg-panel p-4 md:p-6 text-text-muted flex items-center justify-center gap-2">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span>{title} đang tải...</span>
    </div>
  );
}

function Metric({
  title,
  value,
  badgeClass,
  subtitle,
}: {
  title: string;
  value: string;
  badgeClass?: string;
  subtitle?: string;
}) {
  return (
    <div className="rounded-none border border-border-weak bg-bg-panel p-4">
      <p className="text-xs uppercase tracking-[0.15em] text-text-muted">{title}</p>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <p className="text-lg font-semibold text-text-primary break-all">{value}</p>
        {subtitle && (
          <span className={`px-1.5 py-0.5 text-[10px] font-mono uppercase border ${badgeClass || "border-border-weak text-text-muted"}`}>
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
