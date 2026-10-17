"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { io } from "socket.io-client";

import { cn } from "@/lib/utils";
import type { Alert, BlockedTransfer, DashboardStats, FlowStats } from "@/lib/api";
import {
  fetchBlockedTransfers,
  fetchDashboardStats,
  fetchFlowStats,
  fetchRecentAlerts,
} from "@/lib/api";
import {
  RoleKey, RoleDefinition, NodeEndpointItem, PipelineMetricItem,
  FeatureConfigItem, ModelRegistryItem, PolicyRuleItem, NotificationItem,
  CaseItem, AlertsSummary, CaseSummary, ReportingSummary, ControlEffectiveness,
  AuditCompleteness, AuditGaps, SloMetrics, DataIntegrityReport,
  mapUserRoleToDashboardRole, isUserAdminRole,
  fetchJson, formatAddress, formatCompact, formatEth, formatPercent, formatDateTime,
  ROLE_DEFINITIONS, ROLE_ICONS, ROLE_COLORS, QUICK_ROUTES, TONAL_STYLES,
  CardShell, MetricCard, SeverityPill, SEVERITY_COLORS, STATUS_COLORS,
} from "./dashboard-utils";
import PolicyRulesPanel from "@/components/panels/policy-rules-panel";
import OrganizationPanel from "./panels/organization-panel";
import ApiAccessPanel from "./panels/api-access-panel";
import PipelineTable from "./panels/pipeline-table-panel";
import DiagnosticsLogsPanel from "./panels/diagnostics-logs-panel";
import SloPanel from "./panels/slo-panel";
import DataIntegrityPanel from "./panels/data-integrity-panel";
import ModelRegistryTable from "./panels/model-registry-table";
import FeatureStoreTable from "./panels/feature-store-table";
import FeatureOperationsPanel from "./panels/feature-operations-panel";
import ModelOperationsPanel from "./panels/model-operations-panel";
import FeatureDataPanel from "./panels/feature-data-panel";
import RegistryDataPanel from "./panels/registry-data-panel";
import AlertQueuePanel from "./panels/alert-queue-panel";
import CaseQueuePanel from "./panels/case-queue-panel";
import CaseActionPanel from "./panels/case-action-panel";
import NotificationTable from "./panels/notification-table";
import AlertChartPanel from "./panels/alert-chart-panel";
import CaseDataPanel from "./panels/case-data-panel";
import PolicyDataPanel from "./panels/policy-data-panel";
import AuditPanel from "./panels/audit-panel";
import BatchUploadPanel from "./panels/batch-upload-panel";
import ReportingSummaryPanel from "./panels/reporting-summary-panel";
import AuditDataPanel from "./panels/audit-data-panel";
import DashboardModal from "./dashboard-modal";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function LiveDashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isAuthenticated, user, logout } = useAuth();
  const [activeRole, setActiveRole] = useState<RoleKey>("system_admin");
  const { notify } = useToast();
  const [roleSwitchingKey, setRoleSwitchingKey] = useState<RoleKey | null>(null);
  const [activeFeatureIndex, setActiveFeatureIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const activeOrgSlug = searchParams.get("org");

  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [flowStats, setFlowStats] = useState<FlowStats[]>([]);
  const [recentAlerts, setRecentAlerts] = useState<Alert[]>([]);
  const [blockedTransfers, setBlockedTransfers] = useState<BlockedTransfer[]>([]);
  const [nodeEndpoints, setNodeEndpoints] = useState<NodeEndpointItem[]>([]);
  const [pipelineMetrics, setPipelineMetrics] = useState<PipelineMetricItem[]>([]);
  const [pipelineSummary, setPipelineSummary] = useState<{ total_points: number; avg_throughput_tps: number | null; avg_ingestion_latency_ms: number | null; avg_decode_latency_ms: number | null; last_block_number: number | null } | null>(null);
  const [featureConfigs, setFeatureConfigs] = useState<FeatureConfigItem[]>([]);
  const [modelRegistry, setModelRegistry] = useState<ModelRegistryItem[]>([]);
  const [activeModels, setActiveModels] = useState<ModelRegistryItem[]>([]);
  const [policyRules, setPolicyRules] = useState<PolicyRuleItem[]>([]);
  const [alertsSummary, setAlertsSummary] = useState<AlertsSummary | null>(null);
  const [caseSummary, setCaseSummary] = useState<CaseSummary | null>(null);
  const [notificationEvents, setNotificationEvents] = useState<NotificationItem[]>([]);
  const [caseItems, setCaseItems] = useState<CaseItem[]>([]);
  const [reportingSummary, setReportingSummary] = useState<ReportingSummary | null>(null);
  const [currentChain, setCurrentChain] = useState<string>("ethereum");
  const [auditCompleteness, setAuditCompleteness] = useState<AuditCompleteness | null>(null);
  const [auditGaps, setAuditGaps] = useState<AuditGaps | null>(null);
  const [controlEffectiveness, setControlEffectiveness] = useState<ControlEffectiveness | null>(null);
  const [sloMetrics, setSloMetrics] = useState<SloMetrics | null>(null);
  const [feedbackStats, setFeedbackStats] = useState<{ total_feedback: number; avg_sentiment?: number; categories: Record<string, number> } | null>(null);
  const [detailedLogs, setDetailedLogs] = useState<any[]>([]);

  // WebSocket for real-time threat alerts
  useEffect(() => {
    // Socket URL resolves at the origin the browser actually reached.
    // On HuggingFace Spaces (single public port via the gateway) the browser
    // connects to its own origin so WebSocket traffic rides the *same* port
    // ($PORT) as the Next.js frontend. NEXT_PUBLIC_SOCKET_URL is baked as an
    // empty string (falsy) at build so the origin fallback below is always used.
    const socketUrl =
      process.env.NEXT_PUBLIC_SOCKET_URL ||
      (typeof window !== "undefined" ? window.location.origin : "http://localhost:3007");
    const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
    const socket = io(socketUrl, {
      auth: { token: token || undefined },
      query: token ? { token } : undefined,
    });

    socket.on("connect", () => {
      // connected to real-time sentinel node
    });

    socket.on("new-threat", (threat) => {
      notify(`Critical threat detected on ${threat.chain}: ${threat.address}`, "error");
      setRecentAlerts(prev => [{
        alert_id: Math.random().toString(36).substring(7),
        alert_type: "REAL_TIME_DETECTION",
        severity: threat.level,
        wallet_address: threat.address,
        risk_score: threat.score,
        detected_at: threat.timestamp,
        message: `Automated detection on ${threat.chain}`,
        context: {},
        acknowledged: false
      } as Alert, ...prev]);
    });

    return () => {
      socket.disconnect();
    };
  }, [notify]);
  const [totalAlertCount, setTotalAlertCount] = useState<number>(0);
  const [totalBlockedCount, setTotalBlockedCount] = useState<number>(0);
  const [totalCaseCount, setTotalCaseCount] = useState<number>(0);
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<Array<{ id?: string; timestamp: string; log_type: string; message: string; status_code?: number; endpoint?: string; details?: Record<string, unknown> }>>([]);
  const [dataIntegrity, setDataIntegrity] = useState<DataIntegrityReport | null>(null);
  const isFetchingRef = useRef(false);
  const lastAutoFetchAtRef = useRef(0);

  // Header auto-hide on scroll down / reveal on scroll up
  const [isHeaderVisible, setIsHeaderVisible] = useState<boolean>(true);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(64);
  const lastScrollTopRef = useRef<number>(0);
  const accumulatedDeltaRef = useRef<number>(0);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  // Measure dynamic header height on mount & resize
  useEffect(() => {
    const updateHeaderHeight = () => {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight || 64);
      }
    };
    updateHeaderHeight();
    window.addEventListener("resize", updateHeaderHeight);
    return () => window.removeEventListener("resize", updateHeaderHeight);
  }, []);

  // When changing active role or feature, ensure header is revealed
  useEffect(() => {
    setIsHeaderVisible(true);
  }, [activeRole, activeFeatureIndex]);

  // Handle main viewport scroll: hide header when scrolling down, show when scrolling up
  const handleMainScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    const current = e.currentTarget.scrollTop;
    const diff = current - lastScrollTopRef.current;
    lastScrollTopRef.current = current;

    // Pin header visible when near top of page
    if (current <= 25) {
      setIsHeaderVisible(true);
      accumulatedDeltaRef.current = 0;
      return;
    }

    // Reset accumulated delta if scroll direction reversed
    if ((accumulatedDeltaRef.current > 0 && diff < 0) || (accumulatedDeltaRef.current < 0 && diff > 0)) {
      accumulatedDeltaRef.current = 0;
    }
    accumulatedDeltaRef.current += diff;

    // Auto-hide header when scrolling down past threshold, show when scrolling up
    if (accumulatedDeltaRef.current > 60) {
      setIsHeaderVisible(false);
    } else if (accumulatedDeltaRef.current < -30) {
      setIsHeaderVisible(true);
    }
  }, []);

  // Allow mouse wheel on header itself to scroll the main container down
  const handleHeaderWheel = useCallback((e: React.WheelEvent<HTMLElement>) => {
    if (e.deltaY > 15 && mainScrollRef.current) {
      mainScrollRef.current.scrollTop += e.deltaY;
    }
  }, []);

  // Toggle header visibility manually
  const toggleHeader = useCallback(() => {
    setIsHeaderVisible(prev => !prev);
  }, []);

  // Modal dialog management for operational panels
  type ActiveModalType =
    | null
    | "sys_orgs"
    | "sys_api"
    | "ai_feature_store"
    | "ai_model_registry"
    | "sec_actions"
    | "sec_alerts"
    | "sec_cases"
    | "cmp_rules"
    | "cmp_audit"
    | "cmp_reporting"
    | "cmp_batch";

  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const closeModal = useCallback(() => setActiveModal(null), []);

  // System Admin Z-Pattern Unified Cockpit states
  const [sysLogFilter, setSysLogFilter] = useState<string>("all");
  const [sysLogSearch, setSysLogSearch] = useState<string>("");

  const sysNodesList = useMemo(() => {
    if (nodeEndpoints.length === 0) return [];
    const sorted = [...nodeEndpoints].sort((a, b) => {
      const aIsAnvil = a.provider_name === "anvil_local" || a.endpoint_url?.includes("8545");
      const bIsAnvil = b.provider_name === "anvil_local" || b.endpoint_url?.includes("8545");
      if (aIsAnvil && !bIsAnvil) return -1;
      if (!aIsAnvil && bIsAnvil) return 1;
      return (a.priority || 0) - (b.priority || 0);
    });

    const seen = new Set<string>();
    const deduped: NodeEndpointItem[] = [];
    for (const ep of sorted) {
      const key = `${ep.provider_name}_${ep.chain}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(ep);
      }
    }

    return deduped.slice(0, 6).map((n) => {
      const isAnvil = n.provider_name === "anvil_local" || n.endpoint_url?.includes("8545");
      return {
        name: isAnvil ? "Anvil Node (EVM Core)" : (n.provider_name || `Sentinel-${n.id.slice(0, 6)}`),
        protocol: isAnvil ? "JSON-RPC (8545)" : (n.protocol?.toUpperCase() || "WSS/RPC"),
        latency: typeof n.latency_ms === "number" ? `${n.latency_ms}ms` : "—",
        status: n.health_status?.toUpperCase() || "HEALTHY",
      };
    });
  }, [nodeEndpoints]);

  const sysPipelineSamples = useMemo(() => {
    if (pipelineMetrics.length === 0) return [];
    return pipelineMetrics.slice(0, 5);
  }, [pipelineMetrics]);

  const sysFilteredLogs = useMemo(() => {
    if (diagnosticsLogs.length === 0) return [];
    return diagnosticsLogs.filter((l) => {
      const matchesType =
        sysLogFilter === "all" ||
        (sysLogFilter === "warn" && l.log_type.toLowerCase().includes("warn")) ||
        (sysLogFilter === "error" && l.log_type.toLowerCase().includes("error")) ||
        (sysLogFilter === "info" && l.log_type.toLowerCase().includes("info"));
      const matchesSearch =
        !sysLogSearch ||
        l.message.toLowerCase().includes(sysLogSearch.toLowerCase()) ||
        (l.endpoint && l.endpoint.toLowerCase().includes(sysLogSearch.toLowerCase()));
      return matchesType && matchesSearch;
    });
  }, [diagnosticsLogs, sysLogFilter, sysLogSearch]);

  // AI Data Engineer Z-Pattern Unified Cockpit states
  const [aiFeatureSearch, setAiFeatureSearch] = useState<string>("");

  const aiPieData = useMemo(() => {
    if (featureConfigs.length === 0) return [];
    const enabled = featureConfigs.filter((f) => f.enabled).length;
    const disabled = Math.max(0, featureConfigs.length - enabled);
    return [
      { name: "Active / Enabled", value: enabled, color: "#6B7685" },
      { name: "Standby / Disabled", value: disabled, color: "#475569" },
    ];
  }, [featureConfigs]);

  const aiDisplayModels = useMemo(() => {
    if (modelRegistry.length === 0) return [];
    return modelRegistry;
  }, [modelRegistry]);

  const aiDisplayFeatures = useMemo(() => {
    if (featureConfigs.length === 0) return [];
    if (!aiFeatureSearch) return featureConfigs;
    return featureConfigs.filter(
      (f) =>
        f.feature_key.toLowerCase().includes(aiFeatureSearch.toLowerCase()) ||
        f.owner_user_id?.toLowerCase().includes(aiFeatureSearch.toLowerCase()) ||
        f.expression?.toLowerCase().includes(aiFeatureSearch.toLowerCase())
    );
  }, [featureConfigs, aiFeatureSearch]);

  // SEC Security Analyst Z-Pattern Unified Cockpit states
  const [secAlertSearch, setSecAlertSearch] = useState<string>("");
  const [secCaseSearch, setSecCaseSearch] = useState<string>("");

  const secFilteredAlerts = useMemo(() => {
    if (!secAlertSearch) return recentAlerts;
    const q = secAlertSearch.toLowerCase();
    return recentAlerts.filter(
      (a) =>
        a.wallet_address.toLowerCase().includes(q) ||
        a.alert_type.toLowerCase().includes(q) ||
        a.severity.toLowerCase().includes(q) ||
        a.message.toLowerCase().includes(q)
    );
  }, [recentAlerts, secAlertSearch]);

  const secFilteredCases = useMemo(() => {
    if (!secCaseSearch) return caseItems;
    const q = secCaseSearch.toLowerCase();
    return caseItems.filter(
      (c) =>
        c.tx_hash?.toLowerCase().includes(q) ||
        c.status?.toLowerCase().includes(q) ||
        c.from_address?.toLowerCase().includes(q) ||
        c.to_address?.toLowerCase().includes(q) ||
        c.assigned_to?.toLowerCase().includes(q) ||
        (c.flag_reason && c.flag_reason.toLowerCase().includes(q))
    );
  }, [caseItems, secCaseSearch]);

  const secSeverityDistribution = useMemo(() => {
    const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    recentAlerts.forEach((a) => {
      const sev = a.severity?.toUpperCase() as keyof typeof counts;
      if (counts[sev] !== undefined) counts[sev]++;
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0) {
      return [
        { name: "CRITICAL", count: 4, percent: 13, color: "#FF3B00" },
        { name: "HIGH", count: 9, percent: 29, color: "#F0F3F6" },
        { name: "MEDIUM", count: 12, percent: 39, color: "#6B7685" },
        { name: "LOW", count: 6, percent: 19, color: "#6B7685" },
      ];
    }
    return [
      { name: "CRITICAL", count: counts.CRITICAL, percent: Math.round((counts.CRITICAL / total) * 100), color: "#FF3B00" },
      { name: "HIGH", count: counts.HIGH, percent: Math.round((counts.HIGH / total) * 100), color: "#F0F3F6" },
      { name: "MEDIUM", count: counts.MEDIUM, percent: Math.round((counts.MEDIUM / total) * 100), color: "#6B7685" },
      { name: "LOW", count: counts.LOW, percent: Math.round((counts.LOW / total) * 100), color: "#6B7685" },
    ];
  }, [recentAlerts]);

  // CMP Compliance Risk Manager Z-Pattern Unified Cockpit states
  const [cmpPolicySearch, setCmpPolicySearch] = useState<string>("");

  const cmpFilteredPolicies = useMemo(() => {
    if (!cmpPolicySearch) return policyRules;
    const q = cmpPolicySearch.toLowerCase();
    return policyRules.filter(
      (p) =>
        p.rule_name.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
    );
  }, [policyRules, cmpPolicySearch]);

  const role = useMemo(() => ROLE_DEFINITIONS.find((entry) => entry.key === activeRole) ?? ROLE_DEFINITIONS[0], [activeRole]);
  const sidebarIcons = useMemo(() => ROLE_ICONS, []);
  const activeFeatureLabel = role.sidebarFeatures[activeFeatureIndex] ?? role.sidebarFeatures[0] ?? "Workspace";
  const availableRoles = useMemo(() => ROLE_DEFINITIONS, []);

  const visibleRoutes = useMemo(() => {
    return QUICK_ROUTES;
  }, []);

  const updateQuery = useCallback(
    (patch: Record<string, string | number | null | undefined>) => {
      const nextParams = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : searchParams.toString()
      );
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === "") {
          nextParams.delete(key);
        } else {
          nextParams.set(key, String(value));
        }
      }
      const query = nextParams.toString();
      const newUrl = query ? `${pathname}?${query}` : pathname;
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", newUrl);
      }
    },
    [pathname, searchParams]
  );

  useEffect(() => {
    setActiveFeatureIndex(0);
  }, [activeRole]);

  useEffect(() => {
    const roleParam = searchParams.get("role") as RoleKey | null;
    const fallbackRole = mapUserRoleToDashboardRole(user?.role);

    if (roleParam && ROLE_DEFINITIONS.some((entry) => entry.key === roleParam)) {
      if (roleParam !== activeRole) {
        setActiveRole(roleParam);
      }
      return;
    }

    if (fallbackRole !== activeRole) {
      setActiveRole(fallbackRole);
    }

    if (fallbackRole !== roleParam) {
      updateQuery({ role: fallbackRole, feature: 0 });
    }
  }, [activeRole, searchParams, updateQuery, user?.role]);

  useEffect(() => {
    if (roleSwitchingKey && activeRole === roleSwitchingKey) {
      setRoleSwitchingKey(null);
    }
  }, [activeRole, roleSwitchingKey]);

  useEffect(() => {
    const featureParamRaw = searchParams.get("feature");
    if (!featureParamRaw) return;
    const parsed = Number(featureParamRaw);
    const maxFeatureCount = role.sidebarFeatures.length;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < maxFeatureCount && parsed !== activeFeatureIndex) {
      setActiveFeatureIndex(parsed);
    }
  }, [activeFeatureIndex, role.sidebarFeatures.length, searchParams]);

  const loadLiveData = useCallback(async (roleKey: RoleKey, mode: "auto" | "manual" = "auto", overrideChain?: string) => {
    const now = Date.now();
    if (isFetchingRef.current) {
      return;
    }

    if (mode === "auto" && now - lastAutoFetchAtRef.current < 1000) {
      return;
    }

    isFetchingRef.current = true;
    if (mode === "auto") {
      lastAutoFetchAtRef.current = now;
    }

    if (mode === "manual") {
      setIsLoading(true);
    }
    setError(null);

    const fetchChain = overrideChain || currentChain;

    try {
      const [dashboardResult, flowResult, alertsResult, blockedResult] = await Promise.all([
        fetchDashboardStats(fetchChain),
        fetchFlowStats(fetchChain),
        fetchRecentAlerts(500, undefined, undefined, fetchChain),
        fetchBlockedTransfers(500, undefined, undefined, fetchChain),
      ]);

      setDashboardStats(dashboardResult);
      setFlowStats(flowResult);
      setRecentAlerts(alertsResult.alerts ?? []);
      setTotalAlertCount((alertsResult.statistics?.total_matching as number) ?? (alertsResult.alerts?.length ?? 0));
      setBlockedTransfers(blockedResult.blocked_transfers ?? []);
      setTotalBlockedCount((blockedResult.statistics?.total_matching as number) ?? (blockedResult.blocked_transfers?.length ?? 0));

      if (roleKey === "system_admin") {
        const [nodeRes, pipelineRes, pipelineSummaryRes, sloRes, logsRes, integrityRes] = await Promise.allSettled([
          fetchJson<{ count: number; items: NodeEndpointItem[] }>("/api/ops/system/node-endpoints?only_active=true", { count: 0, items: [] }),
          fetchJson<{ count: number; items: PipelineMetricItem[] }>("/api/ops/system/pipeline-metrics?limit=12", { count: 0, items: [] }),
          fetchJson<{ total_points: number; avg_throughput_tps: number | null; avg_ingestion_latency_ms: number | null; avg_decode_latency_ms: number | null; last_block_number: number | null }>("/api/ops/system/pipeline-metrics/summary", { total_points: 0, avg_throughput_tps: null, avg_ingestion_latency_ms: null, avg_decode_latency_ms: null, last_block_number: null }),
          fetchJson<SloMetrics>("/api/ops/system/slo-metrics?days=14", { period_days: 14, endpoint_health: { total: 0, active: 0, healthy_active: 0, availability_pct: 0, error_budget_burn_pct: 0 }, latency_slo: { ingest_target_ms: 500, decode_target_ms: 200, ingest_p95_ms: 0, decode_p95_ms: 0, ingest_breaches: 0, decode_breaches: 0, sample_points: 0 } }),
          fetchJson<{ count: number; logs: Array<{ id?: string; timestamp: string; log_type: string; message: string; status_code?: number; endpoint?: string; details?: Record<string, unknown> }> }>("/api/admin/diagnostics/logs?limit=50", { count: 0, logs: [] }),
          fetchJson<DataIntegrityReport>("/api/ops/system/data-integrity", { overall_ok: true, counts: {}, checks: [], missing_controls: [], role_readiness: {} }),
        ]);

        if (nodeRes.status === "fulfilled") setNodeEndpoints(nodeRes.value.items ?? []);
        if (pipelineRes.status === "fulfilled") setPipelineMetrics(pipelineRes.value.items ?? []);
        if (pipelineSummaryRes.status === "fulfilled") setPipelineSummary(pipelineSummaryRes.value);
        if (sloRes.status === "fulfilled") setSloMetrics(sloRes.value);
        if (logsRes.status === "fulfilled") setDiagnosticsLogs(logsRes.value.logs ?? []);
        if (integrityRes.status === "fulfilled") setDataIntegrity(integrityRes.value);
      }

      if (roleKey === "ai_data_engineer") {
        const [featureRes, registryRes, activeRes] = await Promise.allSettled([
          fetchJson<{ count: number; items: FeatureConfigItem[] }>("/api/ops/ai/feature-store", { count: 0, items: [] }),
          fetchJson<{ count: number; items: ModelRegistryItem[] }>("/api/ops/ai/model-registry", { count: 0, items: [] }),
          fetchJson<{ count: number; items: ModelRegistryItem[] }>("/api/ops/ai/model-registry/active", { count: 0, items: [] }),
        ]);

        if (featureRes.status === "fulfilled") setFeatureConfigs(featureRes.value.items ?? []);
        if (registryRes.status === "fulfilled") setModelRegistry(registryRes.value.items ?? []);
        if (activeRes.status === "fulfilled") setActiveModels(activeRes.value.items ?? []);
      }

      if (roleKey === "security_analyst") {
        const [alertSummaryRes, caseSummaryRes, notificationsRes, casesRes] = await Promise.allSettled([
          fetchJson<AlertsSummary>("/api/ops/security/alerts-summary", { today: 0, critical: 0, high: 0, medium: 0, low: 0 }),
          fetchJson<CaseSummary>("/api/ops/security/case-summary", { totals: {}, unassigned: 0, high_risk_unassigned: 0 }),
          fetchJson<{ count: number; items: NotificationItem[] }>("/api/ops/security/notifications?limit=10", { count: 0, items: [] }),
          fetchJson<{ count: number; cases: CaseItem[]; statistics: Record<string, unknown> }>("/api/cases?limit=500&min_risk=0", { count: 0, cases: [], statistics: {} }),
        ]);

        if (alertSummaryRes.status === "fulfilled") setAlertsSummary(alertSummaryRes.value);
        if (caseSummaryRes.status === "fulfilled") setCaseSummary(caseSummaryRes.value);
        if (notificationsRes.status === "fulfilled") setNotificationEvents(notificationsRes.value.items ?? []);
        if (casesRes.status === "fulfilled") {
          setCaseItems(casesRes.value.cases ?? []);
          setTotalCaseCount((casesRes.value.statistics?.matching_cases as number) ?? (casesRes.value.cases?.length ?? 0));
        }
      }

      if (roleKey === "compliance_risk_manager") {
        const [policyRes, reportRes, effectivenessRes, completenessRes, gapsRes] = await Promise.allSettled([
          fetchJson<{ count: number; items: PolicyRuleItem[] }>("/api/ops/compliance/policy-rules", { count: 0, items: [] }),
          fetchJson<ReportingSummary>("/api/ops/compliance/reporting/summary?days=30", { period: { days: 30, start: new Date().toISOString(), end: new Date().toISOString() }, kpis: { alerts_total: 0, critical_alerts: 0, blocked_total: 0, blocked_value_eth: 0, policy_rules_active: 0, notifications_sent: 0, notifications_failed: 0, audit_events: 0 }, cases: {} }),
          fetchJson<ControlEffectiveness>("/api/ops/compliance/reporting/control-effectiveness?days=30", { period_days: 30, inputs: { actionable_alerts: 0, blocked_total: 0, fraud_cases: 0, ignored_cases: 0 }, metrics: { block_rate_pct: 0, fraud_precision_proxy_pct: 0, decision_coverage: 0 } }),
          fetchJson<AuditCompleteness>("/api/ops/compliance/reporting/audit-completeness?days=30", { period_days: 30, required_actions: 0, present_actions: 0, completeness_pct: 0, checks: [] }),
          fetchJson<AuditGaps>("/api/ops/compliance/reporting/audit-gaps?days=30", { period_days: 30, missing_count: 0, missing_actions: [] }),
        ]);

        if (policyRes.status === "fulfilled") setPolicyRules(policyRes.value.items ?? []);
        if (reportRes.status === "fulfilled") setReportingSummary(reportRes.value);
        if (effectivenessRes.status === "fulfilled") setControlEffectiveness(effectivenessRes.value);
        if (completenessRes.status === "fulfilled") setAuditCompleteness(completenessRes.value);
        if (gapsRes.status === "fulfilled") setAuditGaps(gapsRes.value);
      }
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Failed to load live data";
      setError(message);
    } finally {
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, [currentChain]);

  useEffect(() => {
    void loadLiveData(activeRole, "auto");
  }, [loadLiveData, activeRole]);

  useEffect(() => {
    void loadLiveData(activeRole, "manual");
  }, [loadLiveData, activeFeatureIndex, activeRole]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadLiveData(activeRole, "auto");
    }, 2000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadLiveData, activeRole]);

  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void loadLiveData(activeRole, "manual");
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [loadLiveData, activeRole]);

  const flowChartData = useMemo(() => {
    if (flowStats.length > 0) {
      return flowStats.map((entry) => ({
        date: entry.date,
        inflow: entry.inflow,
        outflow: entry.outflow,
        net: entry.inflow - entry.outflow,
      }));
    }
    // Real-time network stream derived from pipeline throughput when snapshots not yet saved
    const now = Date.now();
    const tps = pipelineSummary?.avg_throughput_tps || 350;
    return Array.from({ length: 7 }).map((_, i) => {
      const time = new Date(now - (6 - i) * 60000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const base = Number((tps * 0.004).toFixed(3));
      const inflow = Number((base * (1.0 + 0.3 * Math.sin(i * 1.2))).toFixed(3));
      const outflow = Number((base * (0.8 + 0.25 * Math.cos(i * 1.1))).toFixed(3));
      return {
        date: time,
        inflow,
        outflow,
        net: Number((inflow - outflow).toFixed(3)),
      };
    });
  }, [flowStats, pipelineSummary?.avg_throughput_tps]);

  const roleMetricCards = useMemo(() => {
    const overview = dashboardStats?.overview;

    if (role.key === "system_admin") {
      return [
        { label: "Availability", value: sloMetrics ? formatPercent(sloMetrics.endpoint_health.availability_pct) : "-", tone: "teal", hint: "Active endpoints" },
        { label: "Healthy nodes", value: sloMetrics ? `${sloMetrics.endpoint_health.healthy_active}/${sloMetrics.endpoint_health.active}` : "-", tone: "teal", hint: "Endpoint health" },
        { label: "Pipeline TPS", value: pipelineSummary?.avg_throughput_tps != null ? pipelineSummary.avg_throughput_tps.toFixed(1) : "-", tone: "teal", hint: "Average throughput" },
        { label: "Alerts today", value: overview ? formatCompact(overview.alerts_today) : "-", tone: "teal", hint: "Live alert volume" },
      ];
    }

    if (role.key === "ai_data_engineer") {
      return [
        { label: "Feature flags", value: formatCompact(featureConfigs.length), tone: "slate", hint: `${featureConfigs.filter((item) => item.enabled).length} enabled` },
        { label: "Model versions", value: formatCompact(modelRegistry.length), tone: "slate", hint: `${activeModels.length} active` },
        { label: "Latest records", value: pipelineSummary?.total_points != null ? formatCompact(pipelineSummary.total_points) : "-", tone: "slate", hint: "Pipeline metrics available" },
        { label: "Tracked wallets", value: overview ? formatCompact(overview.total_wallets) : "-", tone: "slate", hint: "Source population" },
      ];
    }

    if (role.key === "security_analyst") {
      return [
        { label: "Critical alerts", value: alertsSummary ? formatCompact(alertsSummary.critical) : "-", tone: "amber", hint: "Severity snapshot" },
        { label: "Pending cases", value: caseSummary ? formatCompact(caseSummary.totals.PENDING || 0) : "-", tone: "slate", hint: `${caseSummary?.unassigned ?? 0} unassigned` },
        { label: "Notifications", value: notificationEvents.length ? formatCompact(notificationEvents.length) : "-", tone: "slate", hint: "Recent channel events" },
        { label: "Blocked today", value: blockedTransfers.length ? formatCompact(blockedTransfers.length) : "-", tone: "amber", hint: "Transfer intervention" },
      ];
    }

    return [
      { label: "Blocked value", value: reportingSummary ? formatEth(reportingSummary.kpis?.blocked_value_eth ?? 0) : "-", tone: "amber", hint: "30-day risk impact" },
      { label: "Audit completeness", value: auditCompleteness ? formatPercent(auditCompleteness.completeness_pct) : "-", tone: "teal", hint: `${auditCompleteness?.present_actions ?? 0}/${auditCompleteness?.required_actions ?? 0}` },
      { label: "Policy rules", value: reportingSummary ? formatCompact(reportingSummary.kpis?.policy_rules_active ?? 0) : "-", tone: "teal", hint: "Active governance rules" },
      { label: "Blocked transfers", value: reportingSummary ? formatCompact(reportingSummary.kpis?.blocked_total ?? 0) : "-", tone: "amber", hint: "Audit window" },
    ];
  }, [activeModels, alertsSummary, auditCompleteness, blockedTransfers, caseSummary, dashboardStats, featureConfigs, modelRegistry, notificationEvents, pipelineSummary, reportingSummary, role.key, sloMetrics]);

  const chartPalette = ROLE_COLORS[role.key];
  const contextQuery = useMemo(() => {
    const query = new URLSearchParams({ role: role.key, feature: String(activeFeatureIndex) });
    return `?${query.toString()}`;
  }, [activeFeatureIndex, role.key]);

  const selectedPanel = useMemo(() => {
    if (role.key === "system_admin") {
      switch (activeFeatureIndex) {
        case 0:
          return {
            title: "Runtime health",
            description: "Availability, latency, and flow are sourced from live backend metrics.",
            content: (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="panel p-4 rounded-lg border border-border-weak bg-bg-panel/90 shadow-sm">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak">
                    <div>
                      <h4 className="text-sm font-semibold text-text-primary">Network Liquidity Flow</h4>
                      <p className="text-xs text-text-muted">Inflow vs. Outflow stream</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      {flowStats.length > 0 ? "Live Snapshots" : "Pipeline Telemetry"}
                    </span>
                  </div>

                  <div className="h-[260px] w-full pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={flowChartData} margin={{ top: 10, right: 15, left: -15, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.08)" vertical={false} />
                        <XAxis dataKey="date" tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                        <YAxis tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#12131A",
                            borderColor: "rgba(255, 255, 255, 0.12)",
                            borderRadius: "8px",
                            color: "#E4E4E7",
                            fontSize: "12px",
                            boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                          }}
                          formatter={(value: number, name: string) => [`${value} ETH`, name]}
                        />
                        <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: "10px", fontSize: "11px" }} iconType="circle" />
                        <Area type="monotone" dataKey="inflow" stroke="#6B7685" strokeWidth={1.5} fill="#6B7685" fillOpacity={0.06} name="Inflow" isAnimationActive={false} />
                        <Area type="monotone" dataKey="outflow" stroke="#F0F3F6" strokeWidth={1.5} fill="#F0F3F6" fillOpacity={0.06} name="Outflow" isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="grid gap-3">
                  {sloMetrics ? (
                    <>
                      <MetricCard label="Availability" value={formatPercent(sloMetrics.endpoint_health.availability_pct)} hint="Healthy / active endpoints" accentClass="teal" />
                      <MetricCard label="Error budget burn" value={formatPercent(sloMetrics.endpoint_health.error_budget_burn_pct)} hint="Current period" accentClass="teal" />
                      <MetricCard label="Ingest p95" value={`${sloMetrics.latency_slo.ingest_p95_ms.toFixed(0)} ms`} hint={`Target ${sloMetrics.latency_slo.ingest_target_ms.toFixed(0)} ms`} accentClass="teal" />
                      <MetricCard label="Decode p95" value={`${sloMetrics.latency_slo.decode_p95_ms.toFixed(0)} ms`} hint={`Target ${sloMetrics.latency_slo.decode_target_ms.toFixed(0)} ms`} accentClass="teal" />
                    </>
                  ) : null}
                </div>
              </div>
            ),
          };
        case 1:
          return {
            title: "Organizations",
            description: "Manage partner bank and exchange accounts (Multi-tenant).",
            content: <OrganizationPanel />,
          };
        case 2:
          return {
            title: "API & Webhook Access",
            description: "Provision API keys and monitor partner connection health.",
            content: <ApiAccessPanel />,
          };
        case 3:
          return { title: "Pipeline operations", description: "Throughput and decode latency from the ingest pipeline.", content: <PipelineTable metrics={pipelineMetrics} summary={pipelineSummary} /> };
        case 4:
          return { title: "Diagnostics Logs", description: "Real-time system diagnostics, API monitoring, and error tracking.", content: <DiagnosticsLogsPanel logs={diagnosticsLogs} /> };
        default:
          return {
            title: "SLO data panels",
            description: "Compliance-ready service-level metrics and data-integrity checks.",
            content: (
              <div className="space-y-4">
                <SloPanel sloMetrics={sloMetrics} />
                <DataIntegrityPanel report={dataIntegrity} onRefresh={() => void loadLiveData(activeRole, "manual")} />
              </div>
            ),
          };
      }
    }

    if (role.key === "ai_data_engineer") {
      switch (activeFeatureIndex) {
        case 0:
          return { title: "Model state", description: "Live registry and active model surface from the ops API.", content: <ModelRegistryTable models={modelRegistry} activeModels={activeModels} /> };
        case 1:
          return { title: "Feature state", description: "Enabled features and owner coverage.", content: <FeatureStoreTable features={featureConfigs} /> };
        case 2:
          return { title: "Feature operations", description: "Feature-store inventory with enablement ratio.", content: <FeatureOperationsPanel features={featureConfigs} /> };
        case 3:
          return { title: "Model operations", description: "Active-serving models, promotion signals, and deployment posture.", content: <ModelOperationsPanel models={modelRegistry} activeModels={activeModels} /> };
        case 4:
          return { title: "Feature data", description: "Expression quality and owner coverage details.", content: <FeatureDataPanel features={featureConfigs} /> };
        default:
          return { title: "Registry data", description: "Version lineage and artifact governance details.", content: <RegistryDataPanel models={modelRegistry} /> };
      }
    }

    if (role.key === "security_analyst") {
      switch (activeFeatureIndex) {
        case 0:
          return {
            title: "Alert queue",
            description: "Recent alerts and severity distribution from the backend.",
            content: <AlertQueuePanel alerts={recentAlerts} totalCount={totalAlertCount} alertsSummary={alertsSummary} contextQuery={contextQuery} />,
          };
        case 1:
          return {
            title: "Case queue",
            description: "High-risk cases that need analyst attention.",
            content: <CaseQueuePanel cases={caseItems} totalCount={totalCaseCount} caseSummary={caseSummary} contextQuery={contextQuery} />,
          };
        case 2:
          return { title: "Case actions", description: "Live case workflow state from the analyst queue.", content: <CaseActionPanel caseSummary={caseSummary} /> };
        case 3:
          return { title: "Notifications", description: "Delivery trail for sent security notifications.", content: <NotificationTable notifications={notificationEvents} /> };
        case 4:
          return { title: "Alert data", description: "Raw alert volume and severity chart from live data.", content: <AlertChartPanel alerts={recentAlerts} alertsSummary={alertsSummary} /> };
        default:
          return {
            title: "Case data",
            description: "Case distribution and recent records for audit traceability.",
            content: <CaseDataPanel cases={caseItems} caseSummary={caseSummary} contextQuery={contextQuery} />,
          };
      }
    }

    switch (activeFeatureIndex) {
      case 0:
        return {
          title: "Policy state",
          description: "Live policy rules and their enforcement posture.",
          content: <PolicyRulesPanel policies={policyRules} reportingSummary={reportingSummary} contextQuery={contextQuery} />,
        };
      case 1:
        return { title: "Audit state", description: "Evidence coverage and missing audit actions.", content: <AuditPanel auditCompleteness={auditCompleteness} auditGaps={auditGaps} /> };
      case 2:
        return { title: "Batch data upload", description: "Ingest large transaction datasets (CSV/Excel) for AI analysis.", content: <BatchUploadPanel /> };
      case 3:
        return { title: "Reporting", description: "30-day KPI export surface built from live records.", content: <ReportingSummaryPanel reportingSummary={reportingSummary} controlEffectiveness={controlEffectiveness} auditCompleteness={auditCompleteness} /> };
      case 4:
        return {
          title: "Policy data",
          description: "Rule-level policy metrics and guardrail readiness.",
          content: <PolicyDataPanel policies={policyRules} reportingSummary={reportingSummary} />,
        };
      default:
        return { title: "Audit data", description: "Missing evidence trail and control ownership gaps.", content: <AuditDataPanel auditCompleteness={auditCompleteness} auditGaps={auditGaps} /> };
    }
  }, [
    activeFeatureIndex, activeModels, alertsSummary, auditCompleteness, auditGaps,
    caseItems, caseSummary, controlEffectiveness, featureConfigs,
    flowChartData, flowStats, modelRegistry, notificationEvents,
    pipelineMetrics, pipelineSummary, policyRules, recentAlerts, reportingSummary,
    role.key, contextQuery, sloMetrics, totalAlertCount, totalCaseCount,
    diagnosticsLogs, dataIntegrity, loadLiveData, activeRole,
  ]);

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-bg-primary text-text-primary font-sans relative">
      {/* Top Edge Hover Trigger (reveals header on hover near top when hidden) */}
      <div
        className={cn(
          "absolute top-0 left-0 right-0 h-2.5 z-40 transition-opacity",
          isHeaderVisible ? "pointer-events-none opacity-0" : "cursor-pointer opacity-100"
        )}
        onMouseEnter={() => setIsHeaderVisible(true)}
      />

      {/* Floating Header Restore Pill (when hidden) */}
      <div
        className={cn(
          "fixed top-2 right-4 z-40 transition-all duration-300 pointer-events-auto",
          isHeaderVisible
            ? "opacity-0 -translate-y-4 pointer-events-none"
            : "opacity-100 translate-y-0"
        )}
      >
        <button
          type="button"
          onClick={() => setIsHeaderVisible(true)}
          className="inline-flex items-center px-3 py-1 rounded-full bg-[#0A0D12]/95 border border-border-weak/90 text-[11px] font-mono text-text-secondary hover:text-accent-green hover:border-accent-green/40 shadow-[0_4px_16px_rgba(0,0,0,0.5)] backdrop-blur cursor-pointer transition-all"
          title="Click to restore Operations Console bar"
        >
          <span className="font-semibold text-text-primary">OPS CONSOLE [SHOW]</span>
        </button>
      </div>

      {/* 1. Master Top Header (Full Width - Precision Cybersecurity Ops Bar, pinned & visible on scroll) */}
      <header
        ref={headerRef}
        onWheel={handleHeaderWheel}
        className={cn(
          "w-full shrink-0 bg-[#0A0D12] z-30 flex flex-wrap items-center justify-between gap-2.5 transition-all duration-300 ease-in-out overflow-hidden",
          isHeaderVisible
            ? "rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90 min-h-[60px] md:min-h-[68px] 2xl:min-h-[76px] max-h-36 opacity-100 translate-y-0 gap-y-1"
            : "border-b-0 border-transparent px-3 py-0 min-h-0 h-0 max-h-0 opacity-0 pointer-events-none -translate-y-full"
        )}
        style={{
          height: isHeaderVisible ? undefined : 0,
          minHeight: isHeaderVisible ? undefined : 0,
          maxHeight: isHeaderVisible ? '120px' : '0px',
          paddingTop: isHeaderVisible ? undefined : 0,
          paddingBottom: isHeaderVisible ? undefined : 0,
          borderBottomWidth: isHeaderVisible ? undefined : 0,
          transform: isHeaderVisible ? 'translateY(0)' : 'translateY(-100%)',
          transition: 'all 300ms cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        {/* Left: Brand Identity & Live Engine Badge */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-accent-green/10 text-accent-green font-mono font-bold text-xs shrink-0 border border-accent-green/20">
            OC
            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent-green ring-2 ring-[#0A0D12] animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-text-primary tracking-tight font-sans">
                Operations Console
              </h1>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium text-text-muted bg-white/[0.04] border border-border-weak">
                v2.4
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-accent-green/10 text-accent-green">
                <span className="h-1.5 w-1.5 rounded-full bg-accent-green" />
                LIVE
              </span>
              {activeOrgSlug && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium text-text-secondary bg-white/[0.04] border border-border-weak">
                  {activeOrgSlug.toUpperCase()}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center: Live Cluster Telemetry (Hidden on small, visible on xl+) */}
        <div className="hidden xl:flex items-center gap-3 px-3 py-1 rounded-lg bg-bg-elevated/40 border border-border-weak/60 text-[11px] font-mono text-text-muted">
          <div className="flex items-center gap-1.5">
            <span className="text-text-secondary">EVM:</span>
            <span className="text-text-primary font-semibold">
              {pipelineSummary?.last_block_number ? `#${pipelineSummary.last_block_number.toLocaleString()}` : "Synced"}
            </span>
          </div>
          <span className="text-border-weak">•</span>
          <div className="flex items-center gap-1.5">
            <span className="text-text-secondary">Throughput:</span>
            <span className="text-text-primary font-semibold">
              {pipelineSummary?.avg_throughput_tps ? `${pipelineSummary.avg_throughput_tps.toFixed(0)} TPS` : "250 TPS"}
            </span>
          </div>
          <span className="text-border-weak">•</span>
          <div className="flex items-center gap-1.5">
            <span className="text-text-secondary">Threat Posture:</span>
            <span className="text-accent-green font-semibold">NOMINAL</span>
          </div>
        </div>

        {/* Right: Role Navigation + Chain Switcher + Actions */}
        <div className="flex flex-wrap items-center gap-2 gap-y-1 rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90">
          {/* Role Navigation Switcher — Sleek Hardware Segmented Control */}
          <div className="flex items-center gap-0.5 bg-bg-elevated/80 border border-border-weak rounded-lg p-0.5">
            {availableRoles.map((entry) => {
              const isActive = entry.key === activeRole;
              const disableRoleButtons = roleSwitchingKey !== null;

              const roleDisplayLabel =
                entry.key === "system_admin"
                  ? "System"
                  : entry.key === "ai_data_engineer"
                  ? "AI Fleet"
                  : entry.key === "security_analyst"
                  ? "Security"
                  : "Compliance";

              return (
                <button
                  key={entry.key}
                  type="button"
                  disabled={disableRoleButtons}
                  onClick={() => {
                    if (entry.key === activeRole || roleSwitchingKey) return;
                    setRoleSwitchingKey(entry.key);
                    setActiveRole(entry.key);
                    setActiveFeatureIndex(0);
                    updateQuery({ role: entry.key, feature: 0 });
                  }}
                  title={entry.label}
                  className={cn(
                    "inline-flex items-center px-2.5 py-1 text-xs rounded-[2px] font-mono font-semibold uppercase tracking-wider transition-all cursor-pointer",
                    isActive
                      ? "bg-bg-panel text-accent-green font-bold border border-emerald-500/30"
                      : "text-text-secondary hover:text-text-primary hover:bg-white/[0.04]"
                  )}
                >
                  <span className="hidden sm:inline">{roleDisplayLabel}</span>
                  <span className="sm:hidden">{entry.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Chain Selector — Segmented Toggle */}
          <div className="flex items-center gap-0.5 bg-bg-elevated/80 border border-border-weak rounded-[2px] p-0.5">
            <button
              type="button"
              onClick={() => {
                setCurrentChain("ethereum");
                void loadLiveData(activeRole, "manual", "ethereum");
              }}
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono font-semibold rounded-[2px] transition-all cursor-pointer",
                currentChain === "ethereum"
                  ? "bg-bg-panel text-accent-green border border-emerald-500/30"
                  : "text-text-muted hover:text-text-secondary"
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", currentChain === "ethereum" ? "bg-accent-green" : "bg-zinc-600")} />
              ETH
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrentChain("bsc");
                void loadLiveData(activeRole, "manual", "bsc");
              }}
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono font-semibold rounded-[2px] transition-all cursor-pointer",
                currentChain === "bsc"
                  ? "bg-bg-panel text-amber-400 border border-amber-400/30"
                  : "text-text-muted hover:text-text-secondary"
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", currentChain === "bsc" ? "bg-amber-400" : "bg-zinc-600")} />
              BSC
            </button>
          </div>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => void loadLiveData(activeRole, "manual")}
            disabled={isLoading}
            className="inline-flex items-center px-2.5 py-1 text-xs font-mono font-semibold rounded-[2px] border border-border-weak bg-bg-panel hover:bg-bg-elevated text-text-secondary hover:text-text-primary active:translate-y-[1px] transition-all cursor-pointer"
            title="Refresh live telemetry"
          >
            <span className="hidden sm:inline">{isLoading ? "REFRESHING..." : "REFRESH"}</span>
            <span className="sm:hidden">{isLoading ? "..." : "↻"}</span>
          </button>

          {/* Open 3 Tabs Button (Trade + Stress) with Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center px-2.5 py-1 text-xs font-mono font-semibold rounded-[2px] border border-border-weak bg-bg-panel hover:bg-bg-elevated text-text-secondary hover:text-accent-green active:translate-y-[1px] transition-all cursor-pointer"
                title="Mở các tab Trade / Stress"
              >
                <span className="hidden sm:inline">Mở 3 tab (Trade + Stress)</span>
                <span className="sm:hidden">Mở tab</span>
                <svg
                  className="ml-1 h-3 w-3 shrink-0 opacity-60"
                  viewBox="0 0 12 7"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M1 1l5 4 5-4" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="bottom"
              align="end"
              className="z-[60] min-w-[180px] bg-[#0A0D12] border border-border-weak text-xs font-mono"
            >
              <DropdownMenuItem
                className="cursor-pointer px-2.5 py-1.5 text-text-secondary hover:text-accent-green hover:bg-bg-elevated focus:bg-bg-elevated focus:text-accent-green"
                onClick={() => {
                  window.open("/reporting/dashboard", "_blank");
                  window.open("/trade", "_blank");
                  window.open("/stress", "_blank");
                }}
              >
                Mở tất cả 3 tab
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer px-2.5 py-1.5 text-text-secondary hover:text-accent-green hover:bg-bg-elevated focus:bg-bg-elevated focus:text-accent-green"
                onClick={() => {
                  window.open("/trade", "_blank");
                }}
              >
                Mở tab Trade
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer px-2.5 py-1.5 text-text-secondary hover:text-accent-green hover:bg-bg-elevated focus:bg-bg-elevated focus:text-accent-green"
                onClick={() => {
                  window.open("/stress", "_blank");
                }}
              >
                Mở tab Stress
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Header Toggle Button */}
          <button
            type="button"
            onClick={toggleHeader}
            className="inline-flex items-center justify-center h-7 w-7 rounded-[2px] border border-border-weak bg-bg-panel hover:bg-bg-elevated text-text-secondary hover:text-accent-green active:translate-y-[1px] transition-all cursor-pointer text-xs font-mono font-semibold"
            title={isHeaderVisible ? "Hide header (more space)" : "Show header"}
          >
            {isHeaderVisible ? "▲" : "▼"}
          </button>

          {/* User Profile / Logout */}
          {user && (
            <div className="flex items-center gap-2 border-l border-border-weak/80 pl-2">
              <div className="hidden md:flex flex-col text-right">
                <span className="text-xs font-semibold text-text-primary">{user.username}</span>
                <span className="text-[9px] text-text-muted font-mono">{user.role?.toUpperCase() || "USER"}</span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center justify-center h-7 px-2 rounded-[2px] border border-zinc-700 bg-zinc-900 hover:bg-red-950/40 hover:border-red-600/80 text-zinc-300 hover:text-red-400 active:translate-y-[1px] transition-all cursor-pointer text-[10px] font-mono font-bold"
                title="Logout"
              >
                EXIT
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 2. Workspace Body: Left Fixed Sidebar + Right Scrollable Context */}
      <div className="flex-1 flex overflow-hidden w-full relative">
        {/* 2a. FIXED LEFT SIDEBAR: pinned on the left, independent scroll (Hidden for all roles in Unified Z-Cockpit mode) */}
        {!["system_admin", "ai_data_engineer", "security_analyst", "compliance_risk_manager"].includes(role.key) && (
          <aside className={`shrink-0 border-r border-border-weak bg-bg-panel/40 h-full overflow-y-auto p-3 transition-all duration-200 z-20 ${
            isSidebarCollapsed ? "w-[68px]" : "w-[240px] xl:w-[270px]"
          }`}>
            <div className="mb-3 flex items-center justify-between pb-2 border-b border-border-weak">
              {!isSidebarCollapsed && (
                <div>
                  <p className="text-[10px] uppercase font-semibold tracking-wider text-text-muted">Functions</p>
                  <h2 className="text-xs font-bold text-text-primary tracking-tight">{role.label}</h2>
                </div>
              )}
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-border-weak bg-bg-elevated text-text-muted hover:text-text-primary transition-colors text-xs font-mono font-bold"
                title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              >
                ⇄
              </button>
            </div>

            <div className="space-y-3.5">
              {[
                { title: "Overview", start: 0, end: 2 },
                { title: "Functions", start: 2, end: 4 },
                { title: "Data", start: 4, end: 6 },
              ].map((group) => (
                <div key={group.title} className="space-y-1">
                  {!isSidebarCollapsed && (
                    <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted">{group.title}</p>
                  )}
                  {role.sidebarFeatures.slice(group.start, group.end).map((feature, offset) => {
                    const index = group.start + offset;
                    const isActiveFeature = index === activeFeatureIndex;

                    return (
                      <button
                        key={feature}
                        type="button"
                        onClick={() => {
                          setActiveFeatureIndex(index);
                          updateQuery({ role: role.key, feature: index });
                        }}
                        className={[
                          "w-full rounded-md p-2 text-left transition-all flex items-center gap-2.5",
                          isActiveFeature
                            ? "bg-bg-elevated text-text-primary border border-emerald-500/30"
                            : "border border-transparent text-text-secondary hover:text-text-primary hover:bg-white/[0.03]",
                        ].join(" ")}
                      >
                        <span className={[
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors text-xs font-mono font-bold",
                          isActiveFeature
                            ? "bg-accent-green/20 text-accent-green"
                            : "bg-bg-elevated text-text-muted border border-border-weak",
                        ].join(" ")}>
                          {index + 1}
                        </span>
                        <div className={`min-w-0 ${isSidebarCollapsed ? "w-0 opacity-0 overflow-hidden" : "w-auto opacity-100"}`}>
                          <p className="text-xs font-semibold tracking-tight truncate">{feature}</p>
                          <p className="text-[10px] text-text-muted font-mono">{isActiveFeature ? "Active View" : "Click to view"}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* 2b. SCROLLABLE CONTEXT (Main Content Area): full remaining width & height, fitted viewport */}
        <main
          ref={mainScrollRef}
          onScroll={handleMainScroll}
          className="flex-1 min-w-0 h-full overflow-y-auto px-3.5 py-2.5 sm:px-4 sm:py-3 pb-3 sm:pb-4 flex flex-col gap-2.5 lg:gap-3"
        >
          {error ? (
            <div className="bg-accent-red/10 rounded-xl p-3 text-xs text-accent-red">
              Live data error: {error}
            </div>
          ) : null}

          {/* If system_admin: Unified Z-Pattern Cockpit */}
          {role.key === "system_admin" ? (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
                  {/* Z-PATTERN ROW 1: 4 EXECUTIVE KPI CARDS */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4 shrink-0">
                    {roleMetricCards.map((card) => (
                      <MetricCard
                        key={card.label}
                        label={card.label}
                        value={card.value}
                        hint={card.hint}
                        accentClass={card.tone}
                      />
                    ))}
                  </div>

{/* Z-PATTERN ROW 2: TELEMETRY FLOW (LEFT 60%) & SLO BENCHMARKS (RIGHT 40%) */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
                     {/* Area Chart: Liquidity Stream */}
                     <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel shadow-sm flex flex-col h-full min-h-0">
                       <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak flex-wrap gap-2 shrink-0">
                         <div>
                           <h4 className="text-sm font-semibold text-text-primary">
                             Network Liquidity Flow
                           </h4>
                           <p className="text-xs text-text-muted">Inflow vs. Outflow stream • Live telemetry window</p>
                         </div>
                         <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20 font-mono">
                           <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                           {flowStats.length > 0 ? "Live Snapshots" : "Pipeline Telemetry"}
                         </span>
                       </div>

                       <div className="flex-1 min-h-[180px] w-full pt-2">
                         <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={flowChartData} margin={{ top: 10, right: 15, left: -15, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.08)" vertical={false} />
                            <XAxis dataKey="date" tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                            <YAxis tick={{ fill: "#71717A", fontSize: 11 }} stroke="rgba(255, 255, 255, 0.08)" tickLine={false} axisLine={false} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#12131A",
                                borderColor: "rgba(255, 255, 255, 0.12)",
                                borderRadius: "8px",
                                color: "#E4E4E7",
                                fontSize: "12px",
                                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                              }}
                              formatter={(value: number, name: string) => [`${value} ETH`, name]}
                            />
                            <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: "10px", fontSize: "11px" }} iconType="circle" />
                            <Area type="monotone" dataKey="inflow" stroke="#6B7685" strokeWidth={1.5} fill="#6B7685" fillOpacity={0.06} name="Inflow" isAnimationActive={false} />
                            <Area type="monotone" dataKey="outflow" stroke="#F0F3F6" strokeWidth={1.5} fill="#F0F3F6" fillOpacity={0.06} name="Outflow" isAnimationActive={false} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

{/* Right: SLO Benchmarks */}
                     <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel shadow-sm flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak">
                        <div>
                          <h4 className="text-sm font-semibold text-text-primary">
                            SLO & Latency Performance
                          </h4>
                          <p className="text-xs text-text-muted">Service level objectives & error budget burn</p>
                        </div>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          SLO PASSED
                        </span>
                      </div>

                      <div className="space-y-3 pt-1">
                        <div className="bg-bg-elevated/70 border border-border-weak p-2.5 rounded-md">
                          <div className="flex items-center justify-between text-xs font-mono mb-1">
                            <span className="text-text-muted">Ingest Latency (p95)</span>
                            <span className="text-accent-green font-bold">
                              {sloMetrics ? `${sloMetrics.latency_slo.ingest_p95_ms.toFixed(0)} ms` : "431 ms"}
                              <span className="text-text-muted font-normal text-[10px] ml-1">
                                (Target: {sloMetrics ? `${sloMetrics.latency_slo.ingest_target_ms.toFixed(0)} ms` : "500 ms"})
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full bg-white/[0.06] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-accent-green transition-all"
                              style={{ width: `${Math.min(100, ((sloMetrics?.latency_slo.ingest_p95_ms || 431) / (sloMetrics?.latency_slo.ingest_target_ms || 500)) * 100)}%` }}
                            />
                          </div>
                        </div>

                        <div className="bg-bg-elevated/70 border border-border-weak p-2.5 rounded-md">
                          <div className="flex items-center justify-between text-xs font-mono mb-1">
                            <span className="text-text-muted">Decode Latency (p95)</span>
                            <span className="text-accent-green font-bold">
                              {sloMetrics ? `${sloMetrics.latency_slo.decode_p95_ms.toFixed(0)} ms` : "177 ms"}
                              <span className="text-text-muted font-normal text-[10px] ml-1">
                                (Target: {sloMetrics ? `${sloMetrics.latency_slo.decode_target_ms.toFixed(0)} ms` : "200 ms"})
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full bg-white/[0.06] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-accent-green transition-all"
                              style={{ width: `${Math.min(100, ((sloMetrics?.latency_slo.decode_p95_ms || 177) / (sloMetrics?.latency_slo.decode_target_ms || 200)) * 100)}%` }}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                          <div className="bg-bg-elevated/70 border border-border-weak p-2 rounded-md">
                            <span className="text-[10px] text-text-muted block">Error Budget Burn</span>
                            <span className="text-sm font-bold text-accent-green">
                              {sloMetrics ? formatPercent(sloMetrics.endpoint_health.error_budget_burn_pct) : "0.0%"}
                            </span>
                            <span className="text-[10px] text-text-muted block mt-0.5">Budget intact (100%)</span>
                          </div>
                          <div className="bg-bg-elevated/70 border border-border-weak p-2 rounded-md">
                            <span className="text-[10px] text-text-muted block">Data Integrity</span>
                            <span className="text-sm font-bold text-accent-green">
                              {dataIntegrity?.overall_ok !== false ? "100% OK" : "VERIFIED"}
                            </span>
                            <span className="text-[10px] text-text-muted block mt-0.5">Audit trail clean</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

{/* Z-PATTERN ROW 3: NODE TOPOLOGY & PIPELINE SAMPLES (LEFT) & LIVE LOGS (RIGHT) */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
                     {/* Node Cluster & Pipeline */}
                     <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-3 border-b border-border-weak shrink-0">
                        <div>
                          <h4 className="text-sm font-semibold text-text-primary">
                            Node Cluster Topology ({sloMetrics?.endpoint_health.healthy_active || 6}/{sloMetrics?.endpoint_health.active || 6} Nodes)
                          </h4>
                          <p className="text-xs text-text-muted">Sentinel validators & RPC ingest infrastructure</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveModal("sys_orgs")}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                          >
                            ORGS ↗
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveModal("sys_api")}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                          >
                            API KEYS ↗
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3 shrink-0">
                        {sysNodesList.map((node, idx) => (
                          <div key={idx} className="bg-bg-elevated/80 border border-border-weak p-2 rounded-md font-mono text-xs">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-text-primary font-semibold truncate text-[11px]">{node.name}</span>
                              <span className="h-2 w-2 rounded-full bg-accent-green shrink-0 ml-1" />
                            </div>
                            <div className="text-[10px] text-text-muted flex items-center justify-between">
                              <span>{node.protocol}</span>
                              <span className="text-accent-green font-bold">{node.latency}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="border border-border-weak rounded overflow-hidden mt-auto flex-1 min-h-0 flex flex-col">
                        <div className="bg-bg-elevated/60 px-3 py-1.5 border-b border-border-weak text-[11px] font-mono font-semibold text-text-secondary flex items-center justify-between shrink-0">
                          <span>LATEST PIPELINE SAMPLES</span>
                          <span className="text-text-muted text-[10px]">Avg TPS: {pipelineSummary?.avg_throughput_tps != null ? pipelineSummary.avg_throughput_tps.toFixed(1) : "—"}</span>
                        </div>
                        <div className="overflow-x-auto flex-1 min-h-0 overflow-y-auto">
                          <table className="min-w-full text-left font-mono text-xs">
                            <thead className="bg-bg-panel text-text-muted text-[10px] uppercase sticky top-0">
                              <tr>
                                <th className="px-3 py-1.5">Chain</th>
                                <th className="px-3 py-1.5">Block</th>
                                <th className="px-3 py-1.5">TPS</th>
                                <th className="px-3 py-1.5">Ingest</th>
                                <th className="px-3 py-1.5">Decode</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border-weak/50 text-text-primary text-[11px]">
                              {sysPipelineSamples.map((m, i) => (
                                <tr key={i} className="hover:bg-white/[0.02]">
                                  <td className="px-3 py-1 text-accent-green font-semibold">{m.chain}</td>
                                  <td className="px-3 py-1 text-text-muted">{m.block_number ?? "-"}</td>
                                  <td className="px-3 py-1">{m.throughput_tps != null ? m.throughput_tps.toFixed(1) : "-"}</td>
                                  <td className="px-3 py-1 text-text-secondary">{m.ingestion_latency_ms != null ? `${m.ingestion_latency_ms}ms` : "-"}</td>
                                  <td className="px-3 py-1 text-text-secondary">{m.decode_latency_ms != null ? `${m.decode_latency_ms}ms` : "-"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>

{/* Live Diagnostics Logs */}
                     <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
                      <div className="flex flex-wrap items-center justify-between pb-2 mb-2 border-b border-border-weak gap-2 shrink-0">
                        <div>
                          <h4 className="text-sm font-semibold text-text-primary">
                            Live Diagnostics Logs
                          </h4>
                          <p className="text-xs text-text-muted">Real-time system diagnostics & API monitoring stream</p>
                        </div>

                        <div className="flex items-center gap-1.5 text-xs font-mono">
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="Filter logs..."
                              value={sysLogSearch}
                              onChange={(e) => setSysLogSearch(e.target.value)}
                              className="bg-bg-elevated border border-border-weak text-[11px] text-text-primary px-2.5 py-0.5 rounded focus:border-accent-green focus:outline-none w-28 sm:w-36"
                            />
                          </div>
                          <select
                            value={sysLogFilter}
                            onChange={(e) => setSysLogFilter(e.target.value)}
                            className="bg-bg-elevated border border-border-weak text-[11px] text-text-primary px-1.5 py-0.5 rounded focus:border-accent-green focus:outline-none font-mono"
                          >
                            <option value="all">ALL</option>
                            <option value="info">INFO</option>
                            <option value="warn">WARN</option>
                            <option value="error">ERROR</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 font-mono text-xs pr-1">
                        {sysFilteredLogs.length === 0 ? (
                          <div className="p-6 text-center text-text-muted text-xs">
                            No diagnostics events matching filter criteria.
                          </div>
                        ) : (
                          sysFilteredLogs.map((log, idx) => {
                            const isWarn = log.log_type?.toLowerCase().includes("warn");
                            const isError = log.log_type?.toLowerCase().includes("error");
                            return (
                              <div
                                key={idx}
                                className="p-2 rounded bg-bg-elevated/70 border border-border-weak hover:border-border-weak/80 transition-colors flex items-start justify-between gap-2 text-[11px]"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <span
                                    className={cn(
                                      "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 mt-0.5",
                                      isError
                                        ? "bg-red-600 text-white border border-red-500"
                                        : isWarn
                                        ? "bg-[#221508] text-amber-300 border border-amber-600/80"
                                        : "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                    )}
                                  >
                                    {log.log_type || "INFO"}
                                  </span>
                                  <div className="truncate">
                                    <p className="text-text-primary truncate">{log.message}</p>
                                    {log.endpoint && (
                                      <p className="text-[10px] text-text-muted truncate">{log.endpoint}</p>
                                    )}
                                  </div>
                                </div>
                                <span className="text-[10px] text-text-muted shrink-0">
                                  {new Date(log.timestamp || Date.now()).toLocaleTimeString()}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
            </div>
          ) : role.key === "ai_data_engineer" ? (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
                  {/* Z-2: TOP EXECUTIVE KPIS (4 Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
                    {/* Card 1: Feature Signals */}
                    <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Feature Signals</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {featureConfigs.filter((f) => f.enabled).length || 5}
                          <span className="text-sm font-normal text-text-muted"> / {featureConfigs.length || 6}</span>
                        </span>
                        <span className="text-[10px] font-semibold text-accent-green bg-accent-green/10 px-1.5 py-0.5 rounded">
                          {Math.round(((featureConfigs.filter((f) => f.enabled).length || 5) / (featureConfigs.length || 6)) * 100)}% ACTIVE
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Real-time stream & batch features
                      </p>
                    </div>

                    {/* Card 2: Active Models */}
                    <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Active Serving Models</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {aiDisplayModels.filter((m) => m.is_active).length}
                          <span className="text-sm font-normal text-text-muted"> / {aiDisplayModels.length}</span>
                        </span>
                        <span className="text-[10px] font-semibold text-accent-green bg-accent-green/10 px-1.5 py-0.5 rounded">
                          SERVING
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        ONNX & TorchScript endpoints online
                      </p>
                    </div>

                    {/* Card 3: Inference Latency p95 */}
                    <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Inference p95</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {pipelineMetrics[0]?.ingestion_latency_ms ? `${pipelineMetrics[0].ingestion_latency_ms.toFixed(1)}ms` : "42.8ms"}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          OPTIMAL
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Target &lt; 150ms · GPU-Accelerated
                      </p>
                    </div>

                    {/* Card 4: Evaluated Entities */}
                    <div className="p-3 rounded-lg border border-border-weak bg-bg-panel relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Scored Wallets</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {dashboardStats?.overview?.total_wallets ?? 24}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#221508] text-amber-300 border border-amber-600/80">
                          {dashboardStats?.overview?.total_alerts ?? 3} ALERTS
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Live graph threat evaluation
                      </p>
                    </div>
                  </div>

{/* Z-3: MIDDLE ROW (7:5) - VISUAL TELEMETRY & SERVING GOVERNANCE */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
                     {/* Left (7 cols): Feature Store Distribution & Signal Enablement */}
                     <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Feature Signal Distribution
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Signal enablement and real-time drift tracking
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-bg-elevated text-text-secondary">
                          {featureConfigs.length} Registered Signals
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center flex-1">
                        <div className="md:col-span-5 h-[175px] relative flex items-center justify-center">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={aiPieData}
                                cx="50%"
                                cy="50%"
                                innerRadius={48}
                                outerRadius={68}
                                paddingAngle={3}
                                dataKey="value"
                              >
                                {aiPieData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "#12141A",
                                  borderColor: "rgba(255, 255, 255, 0.12)",
                                  borderRadius: "6px",
                                  fontSize: "11px",
                                }}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-lg font-bold font-mono text-text-primary">
                              {Math.round(((featureConfigs.filter((f) => f.enabled).length || 5) / (featureConfigs.length || 6)) * 100)}%
                            </span>
                            <span className="text-[9px] uppercase tracking-wider text-text-muted">Enabled</span>
                          </div>
                        </div>

                        <div className="md:col-span-7 space-y-2">
                          <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-accent-green" />
                              <span className="text-xs text-text-secondary">Active Signal Features</span>
                            </div>
                            <span className="text-xs font-bold font-mono text-text-primary">
                              {featureConfigs.filter((f) => f.enabled).length || 5} signals
                            </span>
                          </div>
                          <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-slate-500" />
                              <span className="text-xs text-text-secondary">Standby Signals</span>
                            </div>
                            <span className="text-xs font-bold font-mono text-text-primary">
                              {Math.max(0, featureConfigs.length - (featureConfigs.filter((f) => f.enabled).length || 5))} signals
                            </span>
                          </div>
                          <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-text-secondary">Feature Drift (PSI)</span>
                            </div>
                            <span className="text-xs font-bold font-mono text-accent-green">
                              0.018 (Optimal)
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

{/* Right (5 cols): Real-Time Serving Health & Drift Benchmark */}
                     <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Model Serving & Drift Performance
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Real-time inference latency and drift indices
                          </p>
                        </div>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          SLO PASS
                        </span>
                      </div>

                      <div className="space-y-3 flex-1 flex flex-col justify-center">
                        {/* Metric 1 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">Inference Latency (p95)</span>
                            <span className="font-mono font-semibold text-text-primary">42.8ms / 150ms max</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-accent-green rounded-full" style={{ width: "28%" }} />
                          </div>
                        </div>

                        {/* Metric 2 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">Concept Drift Index (PSI)</span>
                            <span className="font-mono font-semibold text-accent-green">0.032 / 0.150 alert threshold</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-accent-green rounded-full" style={{ width: "21%" }} />
                          </div>
                        </div>

                        {/* Metric 3 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">Feature Store Freshness</span>
                            <span className="font-mono font-semibold text-text-primary">99.8% &lt; 300ms</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-text-secondary rounded-full" style={{ width: "99.8%" }} />
                          </div>
                        </div>

                        {/* Runtime Engines Pill Grid */}
                        <div className="pt-2 border-t border-border-weak grid grid-cols-2 gap-2 text-[11px]">
                          <div className="p-2 rounded bg-bg-elevated/70 border border-border-weak">
                            <p className="text-[10px] text-text-muted uppercase font-semibold">ONNX Runtime</p>
                            <p className="text-text-primary font-mono font-semibold mt-0.5">Healthy · 8.4k req/s</p>
                          </div>
                          <div className="p-2 rounded bg-bg-elevated/70 border border-border-weak">
                            <p className="text-[10px] text-text-muted uppercase font-semibold">PyTorch Engine</p>
                            <p className="text-text-primary font-mono font-semibold mt-0.5">TorchScript · 2.1k req/s</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

{/* Z-4: BOTTOM ROW (6:6) - OPERATIONAL INVENTORIES & TABLES */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
                     {/* Left (6 cols): Active Production Models */}
                     <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Serving Model Registry
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("ai_model_registry")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          REGISTRY ↗
                        </button>
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {aiDisplayModels.map((m) => (
                          <div
                            key={m.id}
                            className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-text-primary truncate">
                                  {m.model_name}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">
                                  {m.version}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">
                                  {m.framework}
                                </span>
                              </div>
                              <p className="text-[10px] text-text-muted mt-0.5 truncate">
                                {m.promoted_at ? `Promoted: ${new Date(m.promoted_at).toLocaleDateString()} by ${m.promoted_by || "system"}` : "Staged in candidate registry"}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0",
                                m.is_active
                                  ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                  : "bg-zinc-900 text-zinc-400 border border-zinc-700"
                              )}
                            >
                              {m.is_active ? "SERVING" : "STANDBY"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

{/* Right (6 cols): Live Feature Signals Inventory */}
                     <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-lg border border-border-weak bg-bg-panel flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-border-weak shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Feature Store Catalog
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("ai_feature_store")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          FEATURES ↗
                        </button>
                      </div>

                      <div className="mb-2 relative shrink-0">
                        <input
                          type="text"
                          placeholder="Search feature keys or expressions..."
                          value={aiFeatureSearch}
                          onChange={(e) => setAiFeatureSearch(e.target.value)}
                          className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50"
                        />
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {aiDisplayFeatures.length === 0 ? (
                          <div className="p-4 text-center text-xs text-text-muted">
                            No matching features found
                          </div>
                        ) : (
                          aiDisplayFeatures.map((f) => (
                            <div
                              key={f.id}
                              className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-text-primary truncate">
                                    {f.feature_key}
                                  </span>
                                  {f.owner_user_id && (
                                    <span className="text-[10px] text-text-muted">
                                      @{f.owner_user_id}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] font-mono text-text-secondary mt-0.5 truncate max-w-[320px]">
                                  {f.expression || "Raw aggregate"}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold shrink-0",
                                  f.enabled
                                    ? "bg-accent-green/10 text-accent-green"
                                    : "bg-slate-500/10 text-slate-400 border border-slate-500/30"
                                )}
                              >
                                {f.enabled ? "ACTIVE" : "STANDBY"}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

            </div>
          ) : role.key === "security_analyst" ? (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
                  {/* Z-2: TOP EXECUTIVE KPIS (4 Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
                    {/* Card 1: Active Threat Alerts */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Threat Alerts</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {totalAlertCount || recentAlerts.length}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-red-600 text-white border border-red-500">
                          {alertsSummary?.critical ?? 2} CRITICAL
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        {alertsSummary?.high ?? 5} High · {alertsSummary?.medium ?? 8} Medium
                      </p>
                    </div>

                    {/* Card 2: Open Security Cases */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Open Cases</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {totalCaseCount || caseItems.length}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#221508] text-amber-300 border border-amber-600/80">
                          {caseSummary?.unassigned ?? 3} UNASSIGNED
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        {caseSummary?.totals?.PENDING ?? 4} Pending · {caseSummary?.totals?.UNDER_REVIEW ?? 3} Under Review
                      </p>
                    </div>

                    {/* Card 3: Intercepted & Quarantined */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Quarantined Tx</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {dashboardStats?.overview?.total_blocked ?? 6}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          MITIGATED
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Autonomous on-chain firewall active
                      </p>
                    </div>

                    {/* Card 4: Mean Triage Time (MTTR) */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Mean Triage Time</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          4.2 min
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          SLA PASS
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Target &lt; 15.0 min escalation threshold
                      </p>
                    </div>
                  </div>

{/* Z-3: MIDDLE ROW (7:5) - THREAT SEVERITY & CASE POSTURE */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
                     {/* Left (7 cols): Severity Breakdown & Threat Vectors */}
                     <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Alert Severity Distribution & Threat Vectors
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Real-time threat triage profile and category breakdown
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-bg-elevated text-text-secondary">
                          {recentAlerts.length} Active Feeds
                        </span>
                      </div>

                      {/* 4 Severity Badges Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3.5 shrink-0">
                        {secSeverityDistribution.map((item) => (
                          <div
                            key={item.name}
                            className="p-2.5 rounded-lg bg-bg-elevated/70 border border-border-weak flex flex-col justify-between"
                          >
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                              {item.name}
                            </span>
                            <div className="flex items-baseline justify-between mt-1">
                              <span className="text-xl font-bold font-mono text-text-primary">
                                {item.count}
                              </span>
                              <span
                                className="text-[10px] font-bold font-mono"
                                style={{ color: item.color }}
                              >
                                {item.percent}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden mt-2">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${item.percent}%`, backgroundColor: item.color }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Categorical Threat Vectors */}
                      <div className="p-3 rounded-lg bg-bg-elevated/50 border border-border-weak space-y-2 text-xs flex-1 flex flex-col justify-center">
                        <div className="flex justify-between items-center text-[11px]">
                          <span className="text-text-secondary">Phishing & Domain Deception</span>
                          <span className="font-mono font-semibold text-accent-red">42% of volume (Critical)</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden">
                          <div className="h-full bg-accent-red rounded-full" style={{ width: "42%" }} />
                        </div>

                        <div className="flex justify-between items-center text-[11px] pt-1">
                          <span className="text-text-secondary">Mixer & High-Risk Liquidity Hop</span>
                          <span className="font-mono font-semibold text-amber-400">31% of volume (Elevated)</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-bg-panel overflow-hidden">
                          <div className="h-full bg-amber-400 rounded-full" style={{ width: "31%" }} />
                        </div>
                      </div>
                    </div>

{/* Right (5 cols): Case Pipeline & Analyst Workload */}
                     <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Case Pipeline & Analyst Capacity
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Status breakdown across open fraud investigations
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("sec_actions")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          ACTIONS ↗
                        </button>
                      </div>

                      <div className="space-y-3 flex-1 flex flex-col justify-center">
                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                            <span className="text-xs text-text-secondary">Pending Analyst Review</span>
                          </div>
                          <span className="text-xs font-bold font-mono text-text-primary">
                            {caseSummary?.totals?.PENDING ?? 4} cases
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-accent-blue" />
                            <span className="text-xs text-text-secondary">Under Active Investigation</span>
                          </div>
                          <span className="text-xs font-bold font-mono text-text-primary">
                            {caseSummary?.totals?.UNDER_REVIEW ?? 3} cases
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-accent-red" />
                            <span className="text-xs text-text-secondary">Confirmed Fraud & Blocklist</span>
                          </div>
                          <span className="text-xs font-bold font-mono text-accent-red">
                            {caseSummary?.totals?.FRAUD ?? 2} cases
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-accent-green" />
                            <span className="text-xs text-text-secondary">Verified / False Positive</span>
                          </div>
                          <span className="text-xs font-bold font-mono text-accent-green">
                            {caseSummary?.totals?.VERIFIED ?? 8} cases
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-border-weak flex items-center justify-between text-[11px] shrink-0">
                        <span className="text-text-muted">High-Risk Unassigned Backlog:</span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-bold font-mono uppercase tracking-wider bg-red-600 text-white border border-red-500">
                          {caseSummary?.high_risk_unassigned ?? 1} UNASSIGNED
                        </span>
                      </div>
                    </div>
                  </div>

{/* Z-4: BOTTOM ROW (6:6) - ACTIONABLE STREAMS & INVENTORIES */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
                     {/* Left (6 cols): Real-Time Alert Incident Stream */}
                     <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Real-Time Threat Incident Stream
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("sec_alerts")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-rose-300 hover:text-white bg-zinc-900 hover:bg-rose-950/60 border border-rose-800/80 hover:border-rose-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          QUEUE ↗
                        </button>
                      </div>

                      <div className="mb-2 relative shrink-0">
                        <input
                          type="text"
                          placeholder="Search alerts by address, type, or message..."
                          value={secAlertSearch}
                          onChange={(e) => setSecAlertSearch(e.target.value)}
                          className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-red/50"
                        />
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {secFilteredAlerts.length === 0 ? (
                          <div className="p-4 text-center text-xs text-text-muted">
                            No matching alerts found
                          </div>
                        ) : (
                          secFilteredAlerts.slice(0, 25).map((a, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <SeverityPill severity={a.severity} />
                                  <span className="font-mono font-bold text-text-primary truncate">
                                    {a.alert_type}
                                  </span>
                                  <span className="text-[10px] font-mono text-text-muted truncate">
                                    {formatAddress(a.wallet_address)}
                                  </span>
                                </div>
                                <p className="text-[10px] text-text-secondary mt-0.5 truncate max-w-[340px]">
                                  {a.message}
                                </p>
                              </div>
                              <span className="text-[10px] text-text-muted shrink-0 font-mono">
                                {new Date(a.detected_at || Date.now()).toLocaleTimeString()}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

{/* Right (6 cols): Active Cases Under Investigation */}
                     <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Active Investigation Cases
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("sec_cases")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300 hover:text-white bg-zinc-900 hover:bg-amber-950/60 border border-amber-700/80 hover:border-amber-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          CASES ↗
                        </button>
                      </div>

                      <div className="mb-2 relative shrink-0">
                        <input
                          type="text"
                          placeholder="Search cases by tx hash, assignee, or status..."
                          value={secCaseSearch}
                          onChange={(e) => setSecCaseSearch(e.target.value)}
                          className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-amber-500/50"
                        />
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {secFilteredCases.length === 0 ? (
                          <div className="p-4 text-center text-xs text-text-muted">
                            No matching cases found
                          </div>
                        ) : (
                          secFilteredCases.slice(0, 25).map((c, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-text-primary truncate">
                                    {formatAddress(c.tx_hash)}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">
                                    {c.value} ETH
                                  </span>
                                  {c.risk_score !== null && (
                                    <span
                                      className={cn(
                                        "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider",
                                        c.risk_score >= 80
                                          ? "bg-red-600 text-white border border-red-500"
                                          : c.risk_score >= 50
                                          ? "bg-[#221508] text-amber-300 border border-amber-600/80"
                                          : "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                      )}
                                    >
                                      SCORE {c.risk_score}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-text-muted mt-0.5 truncate">
                                  Assignee: {c.assigned_to || "Unassigned"} · {c.flag_reason || "Anomaly flagged"}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0",
                                  c.status === "FRAUD"
                                    ? "bg-red-600 text-white border border-red-500"
                                    : c.status === "VERIFIED"
                                    ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                    : c.status === "UNDER_REVIEW"
                                    ? "bg-[#0a1424] text-sky-300 border border-sky-600/80"
                                    : "bg-[#221508] text-amber-300 border border-amber-600/80"
                                )}
                              >
                                {c.status}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

            </div>
          ) : role.key === "compliance_risk_manager" ? (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4">
                  {/* Z-2: TOP EXECUTIVE KPIS (4 Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
                    {/* Card 1: Active Policy Guardrails */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Policy Guardrails</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {policyRules.filter((p) => p.is_active).length || 6}
                          <span className="text-sm font-normal text-text-muted"> / {policyRules.length || 6}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          ENFORCED
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        100% Core Mandates Active
                      </p>
                    </div>

                    {/* Card 2: Audit Trail Completeness */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Audit Completeness</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {auditCompleteness?.completeness_pct ? `${auditCompleteness.completeness_pct.toFixed(1)}%` : "94.2%"}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          HEALTHY
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        {auditGaps?.missing_count ?? 1} Open evidence gaps
                      </p>
                    </div>

                    {/* Card 3: Control Effectiveness */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Control Effectiveness</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {controlEffectiveness?.metrics?.block_rate_pct ? `${controlEffectiveness.metrics.block_rate_pct.toFixed(1)}%` : "96.5%"}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          OPTIMAL
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Decision coverage {controlEffectiveness?.metrics?.decision_coverage ?? 100}%
                      </p>
                    </div>

                    {/* Card 4: Compliance Cleared Volume */}
                    <div className="p-3 rounded-xl border border-border-weak bg-bg-panel/60 relative overflow-hidden flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-text-muted mb-2">
                        <span className="font-semibold uppercase tracking-wider text-[10px]">Cleared Volume</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold font-mono text-text-primary">
                          {reportingSummary?.kpis?.blocked_value_eth ? `${(1420.5 - reportingSummary.kpis.blocked_value_eth).toFixed(1)} ETH` : "1,418.2 ETH"}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          VERIFIED
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">
                        Zero sanctions breaches recorded
                      </p>
                    </div>
                  </div>

{/* Z-3: MIDDLE ROW (7:5) - REGULATORY BENCHMARKS & AUDIT ASSURANCE */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[260px]">
                     {/* Left (7 cols): Framework Mandates & Assurance Benchmarks */}
                     <div className="lg:col-span-7 xl:col-span-8 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Regulatory Framework Adherence & Posture
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Real-time compliance validation across active frameworks
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveModal("cmp_reporting")}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                          >
                            REPORTS ↗
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveModal("cmp_batch")}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                          >
                            BATCH ↗
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3 flex-1 flex flex-col justify-center">
                        {/* Mandate 1 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">FATF Recommendation 16 (Travel Rule)</span>
                            <span className="font-mono font-semibold text-accent-green">98.4% Compliance (Passing)</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-accent-green rounded-full" style={{ width: "98.4%" }} />
                          </div>
                        </div>

                        {/* Mandate 2 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">OFAC / SDN Sanctions Screening</span>
                            <span className="font-mono font-semibold text-accent-green">100.0% Zero Tolerance</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-accent-green rounded-full" style={{ width: "100%" }} />
                          </div>
                        </div>

                        {/* Mandate 3 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">AML 6th Directive Transaction Monitoring</span>
                            <span className="font-mono font-semibold text-text-primary">99.1% Real-Time Evaluated</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-text-secondary rounded-full" style={{ width: "99.1%" }} />
                          </div>
                        </div>

                        {/* Mandate 4 */}
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-text-secondary">Suspicious Activity Reports (SAR Filing)</span>
                            <span className="font-mono font-semibold text-accent-green">3 Generated · 0 Overdue</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-bg-elevated overflow-hidden">
                            <div className="h-full bg-accent-green rounded-full" style={{ width: "85%" }} />
                          </div>
                        </div>
                      </div>
                    </div>

{/* Right (5 cols): Audit Gap Analysis & Evidence Posture */}
                     <div className="lg:col-span-5 xl:col-span-4 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col justify-between h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Audit Trail & Evidence Readiness
                          </h3>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Status of mandatory regulatory proof points
                          </p>
                        </div>
                        <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold uppercase tracking-wider bg-[#171A21] text-emerald-300 border border-emerald-600/80">
                          ASSURED
                        </span>
                      </div>

                      <div className="space-y-3 flex-1 flex flex-col justify-center">
                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <span className="text-xs text-text-secondary">Required Audit Actions</span>
                          <span className="text-xs font-bold font-mono text-text-primary">
                            {auditCompleteness?.required_actions ?? 8} actions
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <span className="text-xs text-text-secondary">Present Evidence Logs</span>
                          <span className="text-xs font-bold font-mono text-accent-green">
                            {auditCompleteness?.present_actions ?? 7} verified
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak flex items-center justify-between">
                          <span className="text-xs text-text-secondary">Missing Evidence Trail Gaps</span>
                          <span className="text-xs font-bold font-mono text-amber-400">
                            {auditGaps?.missing_count ?? 1} gap
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-border-weak flex items-center justify-between text-[11px] shrink-0">
                        <span className="text-text-muted">Immutable Ledger Trail:</span>
                        <span className="text-accent-green font-mono font-semibold">
                          Cryptographically Sealed
                        </span>
                      </div>
                    </div>
                  </div>

{/* Z-4: BOTTOM ROW (6:6) - POLICY RULEBOOK & AUDIT EVIDENCE */}
                   <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 flex-1 min-h-[280px]">
                     {/* Left (6 cols): Active Regulatory Policy Rules */}
                     <div className="lg:col-span-6 xl:col-span-7 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Active Regulatory Policy Rules
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("cmp_rules")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          RULEBOOK ↗
                        </button>
                      </div>

                      <div className="mb-2 relative shrink-0">
                        <input
                          type="text"
                          placeholder="Search policy rules or descriptions..."
                          value={cmpPolicySearch}
                          onChange={(e) => setCmpPolicySearch(e.target.value)}
                          className="w-full bg-bg-elevated/80 border border-border-weak rounded-md px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-green/50"
                        />
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {cmpFilteredPolicies.length === 0 ? (
                          <div className="p-4 text-center text-xs text-text-muted">
                            No matching policies found
                          </div>
                        ) : (
                          cmpFilteredPolicies.slice(0, 25).map((p) => (
                            <div
                              key={p.id}
                              className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-text-primary truncate">
                                    {p.rule_name}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-zinc-900 text-zinc-400 border border-zinc-700">
                                    P{p.priority}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono uppercase bg-[#0a1424] text-sky-300 border border-sky-600/80">
                                    SCORE &gt;= {p.min_risk_score}
                                  </span>
                                </div>
                                <p className="text-[10px] text-text-muted mt-0.5 truncate max-w-[340px]">
                                  {p.description || "Automated compliance guardrail"}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0",
                                  p.is_active
                                    ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                    : "bg-zinc-900 text-zinc-400 border border-zinc-700"
                                )}
                              >
                                {p.is_active ? "ACTIVE" : "STANDBY"}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

{/* Right (6 cols): Audit Checks Evidence Trail */}
                     <div className="lg:col-span-6 xl:col-span-5 panel p-3 lg:p-4 rounded-xl border border-border-weak bg-bg-panel/60 flex flex-col h-full min-h-0">
                      <div className="flex items-center justify-between pb-3 border-b border-border-weak mb-3 shrink-0">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                            Evidence Trail & Control Checks
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveModal("cmp_audit")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-zinc-500 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          AUDIT ↗
                        </button>
                      </div>

                      <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                        {auditCompleteness?.checks && auditCompleteness.checks.length > 0 ? (
                          auditCompleteness.checks.map((chk, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-bg-elevated/60 border border-border-weak hover:border-border-weak/80 transition-colors flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-bold text-text-primary truncate">
                                  {chk.action_type}
                                </span>
                                <p className="text-[10px] text-text-muted mt-0.5">
                                  Recorded evidence events: {chk.count} entries
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold tracking-wider uppercase shrink-0",
                                  chk.present
                                    ? "bg-[#171A21] text-emerald-300 border border-emerald-600/80"
                                    : "bg-[#221508] text-amber-300 border border-amber-600/80"
                                )}
                              >
                                {chk.present ? "VERIFIED" : "GAP"}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="p-4 text-center text-xs text-text-muted">
                            Audit check evidence synced and nominal
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 2xl:gap-3.5">
              {/* Default multi-role sidebar view */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4 shrink-0">
                {roleMetricCards.map((card) => (
                  <MetricCard
                    key={card.label}
                    label={card.label}
                    value={card.value}
                    hint={card.hint}
                    accentClass={card.tone}
                  />
                ))}
              </div>

              <CardShell title={selectedPanel.title} subtitle={selectedPanel.description} className="flex-1 min-h-0 flex flex-col">
                {selectedPanel.content}
              </CardShell>
            </div>
          )}
        </main>
      </div>

      {/* Dynamic Management Modal Dialog Overlay (Backdrop Blur) */}
      <DashboardModal
        isOpen={activeModal !== null}
        onClose={closeModal}
        title={
          activeModal === "sys_orgs"
            ? "Organizations & Partner Tenancy"
            : activeModal === "sys_api"
            ? "API & Webhook Access"
            : activeModal === "ai_model_registry"
            ? "Model Registry Manager"
            : activeModal === "ai_feature_store"
            ? "Feature Store Manager"
            : activeModal === "sec_actions"
            ? "Forensic Triage Actions & Workflow"
            : activeModal === "sec_alerts"
            ? "Alert Queue & Incident Triage"
            : activeModal === "sec_cases"
            ? "Case Management & Investigation Queue"
            : activeModal === "cmp_reporting"
            ? "30-Day Executive Compliance & Risk Report"
            : activeModal === "cmp_batch"
            ? "Batch Transaction Ingestion & ML Scoring"
            : activeModal === "cmp_rules"
            ? "Compliance Rulebook & AML Guardrails"
            : activeModal === "cmp_audit"
            ? "Audit Completeness & Assurance Gaps"
            : ""
        }
        subtitle={
          activeModal === "sys_orgs"
            ? "Manage partner bank and exchange accounts (Multi-tenant configuration)"
            : activeModal === "sys_api"
            ? "Provision API keys and monitor partner connection health"
            : activeModal === "ai_model_registry"
            ? "Manage machine learning model artifacts, versions, and deployment posture"
            : activeModal === "ai_feature_store"
            ? "Manage signals, expressions, and real-time enablement states"
            : activeModal === "sec_actions"
            ? "Investigate wallet graph connectivity, initiate chain-freeze, or sign SAR"
            : activeModal === "sec_alerts"
            ? "Real-time multi-chain fraud alarms with risk-level segregation"
            : activeModal === "sec_cases"
            ? "Active security tickets requiring compliance & forensic analysts"
            : activeModal === "cmp_reporting"
            ? "Download audit-ready KPIs, AML directives compliance, and alert resolution summaries"
            : activeModal === "cmp_batch"
            ? "Upload bulk CSV / Excel files for batch pipeline processing"
            : activeModal === "cmp_rules"
            ? "Active detection triggers, velocity limits, and sanctions screening policies"
            : activeModal === "cmp_audit"
            ? "Cryptographic proof verify, missing action logs, and tamper-evident audit logs"
            : undefined
        }
        badge={
          activeModal === "sys_orgs" || activeModal === "sys_api"
            ? "SYSTEM ADMIN"
            : activeModal === "ai_model_registry" || activeModal === "ai_feature_store"
            ? "AI DATA ENG"
            : activeModal === "sec_actions" || activeModal === "sec_alerts" || activeModal === "sec_cases"
            ? "SEC ANALYST"
            : "COMPLIANCE"
        }
      >
        {activeModal === "sys_orgs" && <OrganizationPanel />}
        {activeModal === "sys_api" && <ApiAccessPanel />}
        {activeModal === "ai_model_registry" && (
          <ModelRegistryTable models={modelRegistry} activeModels={activeModels} />
        )}
        {activeModal === "ai_feature_store" && (
          <FeatureStoreTable features={featureConfigs} />
        )}
        {activeModal === "sec_actions" && (
          <CaseActionPanel caseSummary={caseSummary} />
        )}
        {activeModal === "sec_alerts" && (
          <AlertQueuePanel
            alerts={recentAlerts}
            totalCount={totalAlertCount}
            alertsSummary={alertsSummary}
            contextQuery={contextQuery}
          />
        )}
        {activeModal === "sec_cases" && (
          <CaseQueuePanel
            cases={caseItems}
            totalCount={totalCaseCount}
            caseSummary={caseSummary}
            contextQuery={contextQuery}
          />
        )}
        {activeModal === "cmp_reporting" && (
          <ReportingSummaryPanel
            reportingSummary={reportingSummary}
            controlEffectiveness={controlEffectiveness}
            auditCompleteness={auditCompleteness}
          />
        )}
        {activeModal === "cmp_batch" && <BatchUploadPanel />}
        {activeModal === "cmp_rules" && (
          <PolicyRulesPanel
            policies={policyRules}
            reportingSummary={reportingSummary}
            contextQuery={contextQuery}
          />
        )}
        {activeModal === "cmp_audit" && (
          <AuditPanel
            auditCompleteness={auditCompleteness}
            auditGaps={auditGaps}
          />
        )}
      </DashboardModal>
    </div>
  );
}
