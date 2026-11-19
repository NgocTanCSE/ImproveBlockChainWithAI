"use client";
import { cn } from "@/lib/utils";
import { fetchAPI } from "@/lib/api";

import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";

/*
 * DASHBOARD UTILITIES — Sentinel field guide.
 *
 * This module used to carry its own colour grammar (emerald/amber/rose/
 * slate, hex literals, rounded-none corners). It has been collapsed onto the
 * single-accent tactical-telemetry substrate:
 *
 *   hazard / hazard-dim / hazard-glass / hazard-hair / hazard-muted — THE ONLY accent
 *   phosphor / dim / ghost                                          — monochrome ladder
 *   canvas / deck / panel / elev / frame / hair                      — geometry
 *
 * Every severity, status or tone below is expressed through those tokens.
 * No green, no blue, no emerald, no rounded-none corners, no shadows.
 */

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
  }>;
};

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

/* ------------------------------------------------------------------
   Severity / status grammar — monochrome + single hazard accent.
   Values are Tailwind colour classes, NOT hex literals.
   ------------------------------------------------------------------ */

export const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "text-hazard",
  HIGH: "text-phosphor",
  MEDIUM: "text-dim",
  LOW: "text-ghost",
  INFO: "text-ghost",
};

export const STATUS_COLORS: Record<string, string> = {
  PENDING: "text-ghost",
  VERIFIED: "text-dim",
  FRAUD: "text-hazard",
  IGNORED: "text-ghost",
  UNDER_REVIEW: "text-dim",
};

/* Recharts theme — CSS-variable strings so recharts inline-styles
   resolve against the same palette as globals.css. */
export const CHART_THEME = {
  grid: "var(--hair)",
  axis: "var(--ghost)",
  tooltipBg: "var(--panel)",
  tooltipBorder: "var(--frame)",
  text: "var(--phosphor)",
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";

export async function fetchJson<T>(url: string, defaultValue: T | null = null): Promise<T> {
  try {
    const targetUrl = url.startsWith(API_BASE) ? url : `${API_BASE}${url}`;
    const response = await fetchAPI(targetUrl);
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

/* ------------------------------------------------------------------
   Status lights — 0-radius. The old rose/amber/emerald ladder is gone:
   only hazard carries meaning, everything else is a phosphor step.
   ------------------------------------------------------------------ */

export type StatusLight = {
  bg: string;
  ring: string;
  label: string;
};

const STATUS_LIGHTS: Record<string, StatusLight> = {
  up: { bg: "bg-hazard-glass", ring: "ring-hazard/30", label: "Active" },
  down: { bg: "bg-hazard", ring: "ring-hazard/30", label: "Offline" },
  degraded: { bg: "bg-hazard-glass/60", ring: "ring-hazard-hair/60", label: "Degraded" },
  info: { bg: "bg-dim/80", ring: "ring-dim/30", label: "Info" },
  success: { bg: "bg-hair/60", ring: "ring-frame/30", label: "Passed" },
  warning: { bg: "bg-hazard-glass/60", ring: "ring-hazard-hair/60", label: "Warning" },
};

export function LiveIndicator({ status }: { status?: keyof typeof STATUS_LIGHTS }) {
  const t = STATUS_LIGHTS[status ?? "info"] ?? STATUS_LIGHTS.info;
  return <span className={cn("inline-block h-2 w-2 rounded-none ring-2", t.bg, t.ring, "animate-live-pulse")} />;
}

export function StatPill({ label, value, tone = "info" }: { label: string; value: string; tone?: keyof typeof STATUS_LIGHTS }) {
  const t = STATUS_LIGHTS[tone] ?? STATUS_LIGHTS.info;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-mono font-bold tracking-wider uppercase", t.bg, "text-phosphor")}>
      {label}
      <span className="opacity-60">{value}</span>
    </span>
  );
}

export function SLOBar({ label, value, target }: { label: string; value: string | number; target: string | number }) {
  const pct = (() => {
    const v = Number(value);
    const t = Number(target);
    if (isNaN(v) || isNaN(t) || !t) return 0;
    return Math.min(100, Math.max(0, (Math.abs(v) / Math.abs(t)) * 100));
  })();
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-ghost">{label}</span>
        <span className="text-[11px] font-medium text-dim">
          {value} <span className="text-[10px] text-ghost">/ {target}</span>
        </span>
      </div>
      <div className="h-1.5 w-full rounded-none bg-hair overflow-hidden">
        <div
          className="h-full rounded-none bg-hazard-glass transition-all"
          style={{ width: `${Math.min(100, pct > 100 ? 100 : pct)}%` }}
        />
      </div>
    </div>
  );
}

export function StatusBadge({ status, label }: { status: "success" | "danger" | "warning" | "info" | "neutral"; label?: string }) {
  const cls: Record<string, string> = {
    success: "text-dim bg-hair border-frame",
    danger: "text-hazard bg-hazard-glass border-hazard-hair",
    warning: "text-hazard-muted bg-hazard-glass/60 border-hazard-hair/60",
    info: "text-ghost bg-panel border-frame",
    neutral: "text-dim bg-panel border-frame",
  };
  return (
    <span className={cn("inline-flex items-center rounded-none px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase border", cls[status], label && "gap-1")}>
      {label}
      {status}
    </span>
  );
}

export function SectionHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between pb-2 mb-2 border-b border-hair font-sans shrink-0">
      <div>
        <h4 className="text-sm font-semibold text-phosphor">{title}</h4>
        {subtitle && <p className="text-[11px] text-ghost mt-0.5">{subtitle}</p>}
      </div>
      {right && <div>{right}</div>}
    </div>
  );
}

/* Severity pill — delegates to the .tag classes in globals.css. */
export function SeverityPill({ severity }: { severity: string }) {
  const s = severity?.toUpperCase() || "UNKNOWN";
  const variant: Record<string, "critical" | "high" | "medium" | "low" | "outline"> = {
    CRITICAL: "critical",
    HIGH: "high",
    MEDIUM: "medium",
    MED: "medium",
    LOW: "low",
    SAFE: "low",
  };
  return <Badge variant={variant[s] ?? "outline"}>{s}</Badge>;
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
    <section id={id} className={cn("border border-frame bg-panel rounded-none p-4 md:p-5 transition-all duration-200", className)}>
      <div className="flex items-center justify-between gap-4 mb-4 pb-3 border-b border-hair">
        <div className="flex items-center gap-2.5">
          {Icon && <Icon className="h-4 w-4 text-dim" />}
          <div>
            <h3 className="font-bold text-sm text-phosphor tracking-tight">{title}</h3>
            {subtitle && <p className="text-xs text-ghost mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {action && <div>{action}</div>}
      </div>
      {children}
    </section>
  );
}

/* MetricCard — accentClass is passed through by callers (border/bg
   classes); the value colour is now hazard only when the accent itself
   is hazard, otherwise phosphor. The old amber/red/green sniffing is gone. */
export function MetricCard({ label, value, hint, accentClass }: { label: string; value: string; hint: string; accentClass: string }) {
  const valueColor = accentClass.includes("hazard") ? "text-hazard" : "text-phosphor";

  return (
    <div className={cn("border border-frame bg-panel rounded-none p-4 transition-all hover:border-frame/60 group", accentClass)}>
      <p className="text-[11px] font-medium text-ghost tracking-wide">{label}</p>
      <p className={`mt-2 text-2xl font-bold font-mono tracking-tight ${valueColor} group-hover:scale-[1.01] transition-transform`}>{value}</p>
      <p className="mt-1.5 text-xs text-dim/80">{hint}</p>
    </div>
  );
}

/* MetricBlock — tone used to be a no-op. It now selects a real step of
   the monochrome ladder; hazard is the only accent. */
const TONE_MAP: Record<string, { bg: string; border: string; text: string }> = {
  hazard:  { bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  amber:   { bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  rose:    { bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  red:     { bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  orange:  { bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  warning: { bg: "bg-hazard-glass/60", border: "border-hazard-hair/60", text: "text-hazard-muted" },
  danger:  { bg: "bg-hazard", border: "border-hazard", text: "text-hazard" },
  critical:{ bg: "bg-hazard-glass", border: "border-hazard-hair", text: "text-hazard" },
  teal:    { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
  emerald: { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
  green:   { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
  blue:    { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
  success: { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
  slate:   { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  gray:    { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  grey:    { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  neutral: { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  info:    { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  violet:  { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  purple:  { bg: "bg-deck", border: "border-frame", text: "text-ghost" },
  dim:     { bg: "bg-hair/40", border: "border-hair", text: "text-dim" },
};
const DEFAULT_TONE = { bg: "bg-hair/40", border: "border-hair", text: "text-dim" };

export function MetricBlock({ label, value, helper, tone }: { label: string; value: string; helper: string; tone?: string }) {
  const t = TONE_MAP[(tone || "").toLowerCase()] ?? DEFAULT_TONE;
  return (
    <div className={cn("border border-frame bg-panel rounded-none p-4 transition-all hover:border-frame/60", t.bg, t.border)}>
      <p className="text-[11px] font-medium text-ghost tracking-wide">{label}</p>
      <p className={`mt-2 text-2xl font-bold font-mono tracking-tight ${t.text}`}>{value}</p>
      <p className="mt-1.5 text-xs text-dim/80">{helper}</p>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <Empty message={message} />;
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
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-deck/60 border border-frame rounded-none text-xs">
      <span className="text-ghost">
        Showing <span className="font-mono text-dim font-medium">{start}-{end}</span> of <span className="font-mono text-dim font-medium">{itemCount}</span>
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
            className="px-2.5 py-1 rounded-none bg-elev border border-frame text-dim hover:text-phosphor disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            Prev
          </button>
          <span className="px-2 text-xs font-mono text-ghost">
            {page} / {Math.max(1, totalPages)}
          </span>
          <button
            type="button"
            onClick={onNext}
            disabled={page >= totalPages}
            className="px-2.5 py-1 rounded-none bg-elev border border-frame text-dim hover:text-phosphor disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

export function integrityRouteForKey(key: string): string {
  const basePath = "/reporting/dashboard";
  if (key.includes("node_endpoints") || key.includes("pipeline_metrics")) return `${basePath}?feature=15`;
  if (key.includes("active_models")) return `${basePath}?feature=12`;
  if (key.includes("feature")) return `${basePath}?feature=11`;
  if (key.includes("blocked")) return `${basePath}?feature=4`;
  return `${basePath}?feature=18`;
}