"use client";

export const dynamic = "force-dynamic";

import { Suspense } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ShieldCheck, Loader2, Check, Minus } from "lucide-react";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Readout } from "@/components/ui/readout";
import { Hazbar } from "@/components/ui/hazbar";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";

type PolicyRule = {
  id: string;
  rule_name: string;
  description: string | null;
  min_risk_score: number;
  block_blacklisted: boolean;
  block_suspended: boolean;
  notify_on_block: boolean;
  priority: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
};

async function fetchPolicies(): Promise<PolicyRule[]> {
  const response = await fetch("/api/ops/compliance/policy-rules", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to fetch policy rules");
  }
  const data = await response.json();
  return data.items || [];
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

export default function PolicyInsightPage() {
  return (
    <Suspense fallback={<InsightFallback title="Policy Drill-down" />}>
      <PolicyInsightContent />
    </Suspense>
  );
}

function PolicyInsightContent() {
  const params = useParams<{ policyId: string }>();
  const searchParams = useSearchParams();
  const policyId = decodeURIComponent(params.policyId || "");
  const feature = searchParams.get("feature");
  const backQuery = feature
    ? `?${new URLSearchParams({ feature: feature ?? "0" }).toString()}`
    : "";
  const backHref = `/reporting/dashboard${backQuery}`;

  const { data: policies, isLoading, error } = useQuery({
    queryKey: ["policyInsightRules"],
    queryFn: fetchPolicies,
  });

  const policy = (policies || []).find((item) => item.id === policyId);

  const switches = policy
    ? [
        { label: "Block blacklisted", on: policy.block_blacklisted },
        { label: "Block suspended", on: policy.block_suspended },
        { label: "Notify on block", on: policy.notify_on_block },
      ]
    : [];

  return (
    <div className="flex min-h-[100dvh] flex-col gap-[var(--zone-gap)] bg-canvas p-3 text-phosphor md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.58rem] uppercase tracking-[0.08em]">
        <div className="flex items-center gap-1.5 text-ghost">
          <Link href={backHref} className="text-ghost transition-colors hover:text-hazard">
            Dashboard
          </Link>
          <span>/</span>
          <span className="text-dim">Policy insight</span>
        </div>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 border border-frame px-2 py-1 text-ghost transition-colors hover:border-hazard-hair hover:text-hazard"
        >
          <ArrowLeft className="h-3 w-3" /> Back to context
        </Link>
      </div>

      <Zone
        label="POLICY"
        meta={
          policy ? (
            <Badge variant={policy.is_active ? "live" : "outline"}>
              {policy.is_active ? "Active" : "Inactive"}
            </Badge>
          ) : undefined
        }
      >
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-phosphor">
              {policy?.rule_name || "Policy Drill-down"}
            </h1>
            <p className="mt-1 truncate font-mono text-[0.6rem] text-ghost">
              Policy ID: {policyId}
            </p>
          </div>
          <Link
            href="/reporting/dashboard?feature=12"
            className="inline-flex items-center gap-1.5 border border-frame px-2 py-1 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim transition-colors hover:border-hazard-hair hover:text-hazard"
          >
            <ShieldCheck className="h-3 w-3" /> Policy rules
          </Link>
        </ZoneBody>
      </Zone>

      {isLoading ? (
        <Zone framed={false}>
          <ZoneBody className="flex items-center gap-2 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading policy...
          </ZoneBody>
        </Zone>
      ) : error ? (
        <Zone framed={false}>
          <ZoneBody className="border-l-2 border-hazard bg-hazard-glass font-mono text-[0.62rem] text-hazard">
            Cannot load policy data.
          </ZoneBody>
        </Zone>
      ) : !policy ? (
        <Zone framed={false}>
          <ZoneBody>
            <Empty message="Policy not found // check the policy ID" />
          </ZoneBody>
        </Zone>
      ) : (
        <>
          <Zone label="SUMMARY">
            <ZoneBody className="flex flex-col gap-3">
              <p className="font-mono text-[0.65rem] leading-relaxed text-dim">
                {policy.description || "No description"}
              </p>
              <Hazbar value={policy.min_risk_score} label="Risk threshold" />
            </ZoneBody>
          </Zone>

          <ZoneGrid cols={3}>
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                Risk threshold
              </span>
              <Readout
                value={policy.min_risk_score}
                unit="SCORE"
                tone="hazard"
                className="mt-1.5"
              />
            </ZoneCell>
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                Priority
              </span>
              <Readout value={policy.priority} tone="dim" className="mt-1.5" />
            </ZoneCell>
            <ZoneCell className="p-2.5">
              <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
                Active
              </span>
              <div className="mt-2">
                <Badge variant={policy.is_active ? "live" : "outline"}>
                  {policy.is_active ? "Yes" : "No"}
                </Badge>
              </div>
            </ZoneCell>
          </ZoneGrid>

          <Zone label="CONTROL SWITCHES">
            <ZoneBody className="p-0">
              {switches.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 border-b border-hair px-3 py-2 last:border-b-0"
                >
                  <span className="font-mono text-[0.62rem] uppercase tracking-[0.05em] text-dim">
                    {item.label}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] ${
                      item.on
                        ? "border-hazard-hair bg-hazard-glass text-hazard"
                        : "border-frame bg-deck text-ghost"
                    }`}
                  >
                    {item.on ? <Check className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                    {item.on ? "On" : "Off"}
                  </span>
                </div>
              ))}
            </ZoneBody>
          </Zone>

          <div className="flex flex-wrap items-center justify-between gap-2 border border-frame bg-panel px-3 py-2 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">
            <span>Created: {formatDateTime(policy.created_at)}</span>
            <span>Updated: {formatDateTime(policy.updated_at)}</span>
          </div>
        </>
      )}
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