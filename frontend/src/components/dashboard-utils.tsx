"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { authFetch } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import type { Alert, BlockedTransfer, DashboardStats, FlowStats } from "@/lib/api";

export type RoleKey = "system_admin" | "ai_data_engineer" | "security_analyst" | "compliance_risk_manager";

export type RoleDefinition = {
  key: RoleKey;
  label: string;
  shortLabel: string;
  accentClass: string;
  highlightClass: string;
  sidebarFeatures: string[];
};

export function mapUserRoleToDashboardRole(role?: string | null): RoleKey {
  const normalized = (role ?? "").toLowerCase();
  if (normalized === "admin" || normalized === "system_admin") return "system_admin";
  if (normalized === "ai_data_engineer" || normalized === "data_engineer") return "ai_data_engineer";
  if (normalized === "compliance_risk_manager" || normalized === "compliance") return "compliance_risk_manager";
  if (normalized === "security_analyst" || normalized === "analyst") return "security_analyst";
  return "system_admin";
}

export function isUserAdminRole(role?: string | null): boolean {
  const normalized = (role ?? "").toLowerCase();
  return normalized === "admin" || normalized === "system_admin";
}

export type NodeEndpointItem = {
  id: string;
  provider_name: string;
  chain: string;
  endpoint_url: string;
  protocol: string;
  priority: number;
  is_active: boolean;
  health_status: string;
  last_error: string | null;
  last_checked_at: string | null;
  latency_ms: number | null;
};

export type PipelineMetricItem = {
  id: number;
  chain: string;
  block_number: number | null;
  throughput_tps: number | null;
  ingestion_latency_ms: number | null;
  decode_latency_ms: number | null;
  inserted_at: string | null;
};

export type FeatureConfigItem = {
  id: string;
  feature_key: string;
  enabled: boolean;
  expression: string | null;
  owner_user_id: string | null;
  updated_at: string | null;
};

export type ModelRegistryItem = {
  id: string;
  model_name: string;
  version: string;
  artifact_uri: string;
  framework: string;
  is_active: boolean;
  promoted_by: string | null;
  promoted_at: string | null;
  created_at: string | null;
};

export type PolicyRuleItem = {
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

export type NotificationItem = {
  id: string;
  channel: string;
  recipient: string;
  severity: string;
  message: string;
  status: string;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
  sent_at: string | null;
};

export type CaseItem = {
  tx_hash: string;
  from_address: string;
  to_address: string;
  value: string;
  risk_score: number | null;
  status: string;
  assigned_to: string | null;
  is_flagged: boolean;
  flag_reason: string | null;
  timestamp: string | null;
  updated_at: string | null;
};

export type AlertsSummary = {
  today: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
};

export type CaseSummary = {
  totals: Record<string, number>;
  unassigned: number;
  high_risk_unassigned: number;
};

export type ReportingSummary = {
  period: { days: number; start: string; end: string };
  kpis: {
    alerts_total: number;
    critical_alerts: number;
    blocked_total: number;
    blocked_value_eth: number;
    policy_rules_active: number;
    notifications_sent: number;
    notifications_failed: number;
    audit_events: number;
  };
  cases: Record<string, number>;
};

export type ControlEffectiveness = {
  period_days: number;
  inputs: {
    actionable_alerts: number;
    blocked_total: number;
    fraud_cases: number;
    ignored_cases: number;
  };
  metrics: {
    block_rate_pct: number;
    fraud_precision_proxy_pct: number;
    decision_coverage: number;
  };
};

export type AuditCompleteness = {
  period_days: number;
  required_actions: number;
  present_actions: number;
  completeness_pct: number;
  checks: Array<{
    action_type: string;
    count: number;
    present: boolean;
  }>;
};

export type AuditGaps = {
  period_days: number;
  missing_count: number;
  missing_actions: Array<{
    action_type: string;
    owner_role: string;
    reason: string;
    recommended_next_step: string;
  }>;  };

export type SloMetrics = {
  period_days: number;
  endpoint_health: {
    total: number;
    active: number;
    healthy_active: number;
    availability_pct: number;
    error_budget_burn_pct: number;
  };
  latency_slo: {
    ingest_target_ms: number;
    decode_target_ms: number;
    ingest_p95_ms: number;
    decode_p95_ms: number;
    ingest_breaches: number;
    decode_breaches: number;
    sample_points: number;
  };
};

export type DataIntegrityReport = {
  overall_ok: boolean;
  counts: Record<string, number>;
  checks: Array<{
    key: string;
    ok: boolean;
    required_min: number;
    actual: number;
    owner_role: string;
  }>;
  missing_controls: Array<{
    key: string;
    owner_role: string;
    required_min: number;
    actual: number;
    severity: string;
    recommended_next_step: string;
  }>;
  role_readiness: Record<string, boolean>;
};

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    key: "system_admin",
    label: "System Admin",
    shortLabel: "SYS",
    accentClass: "btn-primary",
    highlightClass: "bg-bg-elevated",
    sidebarFeatures: ["Health", "Organizations", "API Access", "Pipeline Ops", "Diagnostics Logs", "SLO Data"],
  },
  {
    key: "ai_data_engineer",
    label: "AI Data Engineer",
    shortLabel: "AI",
    accentClass: "btn-secondary",
    highlightClass: "bg-bg-elevated",
    sidebarFeatures: ["Model State", "Feature State", "Feature Ops", "Model Ops", "Feature Data", "Registry Data"],
  },
  {
    key: "security_analyst",
    label: "Security Analyst",
    shortLabel: "SEC",
    accentClass: "btn-secondary",
    highlightClass: "bg-bg-elevated",
    sidebarFeatures: ["Alert Queue", "Case Queue", "Case Actions", "Notifications", "Alert Data", "Case Data"],
  },
  {
    key: "compliance_risk_manager",
    label: "Compliance Risk Manager",
    shortLabel: "CMP",
    accentClass: "btn-secondary",
    highlightClass: "bg-bg-elevated",
    sidebarFeatures: ["Policy State", "Audit State", "Batch Upload", "Reporting", "Policy Data", "Audit Data"],
  },
];

export const SIDEBAR_GROUPS: Array<{ title: string; start: number; end: number }> = [
  { title: "Overview", start: 0, end: 2 },
  { title: "Functions", start: 2, end: 4 },
  { title: "Data", start: 4, end: 6 },
];

export const ROLE_ICONS: any[] = [];

/* Semantic color palettes for Monochromatic Hitech: Grayscale + Lemon Yellow for Critical */
export const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "#FDE047", // Sole highlight: Lemon Yellow
  HIGH: "#D4D4D8",     // Gray Scale (Zinc-300)
  MEDIUM: "#A3A3A3",   // Gray Scale (Zinc-400)
  LOW: "#737373",      // Dim Gray (Zinc-500)
  INFO: "#525252",     // Muted Gray (Zinc-600)
};

export const STATUS_COLORS: Record<string, string> = {
  PENDING: "#A3A3A3",  // Monochrome Gray
  VERIFIED: "#10B981", // Muted Emerald
  FRAUD: "#FDE047",    // Highlight Lemon Yellow for fraud action
  IGNORED: "#737373",  // Muted Slate
  UNDER_REVIEW: "#A3A3A3", // Monochrome Gray
};

export const CHART_THEME = {
  grid: "rgba(255, 255, 255, 0.05)",
  axis: "#737373",
  tooltipBg: "#202020",
  tooltipBorder: "#404040",
  text: "#FFFFFF",
};

/* Monochromatic Hitech palette for charts */
export const ROLE_COLORS: Record<RoleKey, string[]> = {
  system_admin: ["#FFFFFF", "#D4D4D8", "#A3A3A3", "#737373", "#525252", "#404040"],
  ai_data_engineer: ["#FFFFFF", "#D4D4D8", "#A3A3A3", "#737373", "#525252", "#404040"],
  security_analyst: ["#FDE047", "#D4D4D8", "#A3A3A3", "#737373", "#525252", "#404040"],
  compliance_risk_manager: ["#FFFFFF", "#D4D4D8", "#A3A3A3", "#737373", "#525252", "#404040"],
};

export const QUICK_ROUTES = [
  { label: "User Exchange", href: "/user/exchange" },
  { label: "User History", href: "/user/history" },
];

export const TONAL_STYLES: Record<string, string> = {
  teal:    "panel",
  blue:    "panel",
  red:     "panel",
  green:   "panel",
  amber:   "panel",
  purple:  "panel",
  emerald: "panel",
  rose:    "panel",
  violet:  "panel",
  neutral: "panel",
  critical:"panel",
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";

export async function fetchJson<T>(url: string, defaultValue: T | null = null): Promise<T> {
  try {
    const response = await authFetch(`${API_BASE}${url}`);
    if (!response.ok) {
      console.warn(`API request failed: ${url} (${response.status})`);
      if (defaultValue !== null) return defaultValue;
      throw new Error(`Request failed: ${url}`);
    }
    const payload = await response.json();
    if (payload && typeof payload === "object" && "status" in payload && "data" in payload) {
      return (payload.data as T);
    }
    return payload as T;
  } catch (error) {
    console.error(`Fetch error for ${url}:`, error);
    if (defaultValue !== null) return defaultValue;
    throw error;
  }
}

export function formatAddress(address: string | null | undefined): string {
  if (!address) return "-";
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatCompact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatEth(value: number): string {
  return `${value.toFixed(value >= 100 ? 0 : 2)} ETH`;
}

export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

export function unwrapPayload<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

export function countBy<T>(items: T[], resolver: (item: T) => string): Record<string, number> {
  return items.reduce<Record<string, number>>((accumulator, item) => {
    const key = resolver(item);
    accumulator[key] = (accumulator[key] || 0) + 1;
    return accumulator;
  }, {});
}

export function percentage(value: number, total: number): number {
  if (!total) return 0;
  return (value / total) * 100;
}

/* --- MONOCHROMATIC HITECH COMPONENT SYSTEM --- */

export function SeverityPill({ severity }: { severity: string }) {
  const s = severity?.toUpperCase() || "UNKNOWN";
  if (s === "CRITICAL") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-[#FDE047]/12 text-[#FDE047] border border-[#FDE047]/25 shadow-none">
        CRITICAL
      </span>
    );
  }
  if (s === "HIGH") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.08] text-[#E4E4E7] border border-[#525252] shadow-none">
        HIGH
      </span>
    );
  }
  if (s === "MEDIUM" || s === "MED") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.06] text-[#A3A3A3] border border-[#404040] shadow-none">
        MEDIUM
      </span>
    );
  }
  if (s === "LOW" || s === "SAFE") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.04] text-[#737373] border border-[#404040]/70 shadow-none">
        {s}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.04] text-[#737373] border border-[#404040]/70 shadow-none">
      {severity}
    </span>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "critical" | "success" | "neutral" | "muted";
}) {
  if (tone === "critical") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-[#FDE047]/12 text-[#FDE047] border border-[#FDE047]/25">
        {label}
      </span>
    );
  }
  if (tone === "success") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-emerald-950/30 text-emerald-400/80 border border-emerald-800/40">
        {label}
      </span>
    );
  }
  if (tone === "muted") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.04] text-[#737373] border border-[#404040]/70">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium uppercase tracking-wide bg-white/[0.06] text-[#A3A3A3] border border-[#404040]">
      {label}
    </span>
  );
}

export function CardShell({
  title,
  subtitle,
  children,
  icon: Icon,
  action,
  id,
  className,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section id={id} className={cn("bg-[#202020] border border-[#404040] rounded-xl p-4 md:p-5 shadow-sm transition-all duration-200", className)}>
      <div className="flex items-center justify-between gap-4 mb-4 pb-3 border-b border-[#404040]">
        <div className="flex items-center gap-2.5">
          <div>
            <h3 className="font-bold text-sm text-[#FFFFFF] tracking-tight">{title}</h3>
            {subtitle && <p className="text-xs text-[#A3A3A3] mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {action && <div>{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function MetricCard({ label, value, hint, accentClass }: { label: string; value: string; hint: string; accentClass: string }) {
  const isCritical = accentClass.includes("critical");
  const valueColor = isCritical ? "text-[#FDE047]" : "text-white";

  return (
    <div className="bg-[#202020] border border-[#404040] rounded-xl p-4 shadow-sm transition-all hover:border-[#525252] group">
      <p className="text-[11px] font-medium text-[#A3A3A3] tracking-wide">{label}</p>
      <p className={`mt-2 text-2xl font-bold font-mono tracking-tight ${valueColor} group-hover:scale-[1.01] transition-transform`}>{value}</p>
      <p className="mt-1.5 text-xs text-[#737373]">{hint}</p>
    </div>
  );
}

export function MetricBlock({ label, value, helper, tone }: { label: string; value: string; helper: string; tone: keyof typeof TONAL_STYLES }) {
  return (
    <div className="bg-[#202020] border border-[#404040] rounded-xl p-4 shadow-sm transition-all hover:border-[#525252]">
      <p className="text-[11px] font-medium text-[#A3A3A3] tracking-wide">{label}</p>
      <p className="mt-2 text-2xl font-bold font-mono text-white tracking-tight">{value}</p>
      <p className="mt-1.5 text-xs text-[#737373]">{helper}</p>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="bg-bg-panel/40 border border-border-weak/80 rounded-xl py-10 px-4 text-center">
      <p className="text-xs text-text-secondary max-w-sm mx-auto">{message}</p>
    </div>
  );
}

export function TablePager({
  page,
  totalPages,
  onPrev,
  onNext,
  itemCount,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  itemCount: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
}) {
  const start = itemCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(itemCount, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-bg-panel/60 border border-border-weak rounded-lg text-xs">
      <span className="text-text-muted">
        Showing <span className="font-mono text-text-secondary font-medium">{start}-{end}</span> of <span className="font-mono text-text-secondary font-medium">{itemCount}</span>
      </span>
      <div className="flex items-center gap-2">
        {pageSizeOptions && onPageSizeChange ? (
          <select
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            aria-label="Items per page"
            className="terminal-input w-auto py-1 px-2 text-xs"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>{size}/page</option>
            ))}
          </select>
        ) : null}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onPrev}
            disabled={page <= 1}
            className="px-2.5 py-1 rounded bg-bg-elevated border border-border-weak text-text-secondary hover:text-text-primary disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            Prev
          </button>
          <span className="px-2 text-xs font-mono text-text-muted">
            {page} / {Math.max(1, totalPages)}
          </span>
          <button
            type="button"
            onClick={onNext}
            disabled={page >= totalPages}
            className="px-2.5 py-1 rounded bg-bg-elevated border border-border-weak text-text-secondary hover:text-text-primary disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

export function integrityRouteForKey(key: string, ownerRole: string): string {
  const basePath = "/reporting/dashboard";
  if (ownerRole === "system_admin") {
    if (key.includes("node_endpoints")) return `${basePath}?role=system_admin&feature=2`;
    if (key.includes("pipeline_metrics")) return `${basePath}?role=system_admin&feature=3`;
    return `${basePath}?role=system_admin&feature=4`;
  }
  if (ownerRole === "ai_data_engineer") {
    if (key.includes("active_models")) return `${basePath}?role=ai_data_engineer&feature=3`;
    if (key.includes("feature")) return `${basePath}?role=ai_data_engineer&feature=1`;
    return `${basePath}?role=ai_data_engineer&feature=0`;
  }
  if (ownerRole === "security_analyst") {
    if (key.includes("blocked")) return `${basePath}?role=security_analyst&feature=2`;
    return `${basePath}?role=security_analyst&feature=0`;
  }
  return `${basePath}?role=compliance_risk_manager&feature=0`;
}

// All components exported inline above (export function)
