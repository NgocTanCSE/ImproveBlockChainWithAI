"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Alert,
  BlockedTransfer,
  DashboardStats,
  FlowStats,
} from "@/lib/api";
import {
  fetchDashboardStats,
  fetchFlowStats,
  fetchRecentAlerts,
  fetchBlockedTransfers,
} from "@/lib/api";
import type {
  RoleKey,
  NodeEndpointItem,
  PipelineMetricItem,
  FeatureConfigItem,
  ModelRegistryItem,
  PolicyRuleItem,
  NotificationItem,
  CaseItem,
  CaseSummary,
  AlertsSummary,
  ReportingSummary,
  ControlEffectiveness,
  AuditCompleteness,
  AuditGaps,
  SloMetrics,
  DataIntegrityReport,
} from "../dashboard-utils";
import { fetchJson } from "../dashboard-utils";
import { io } from "socket.io-client";


export function useFilterState(initialValue?: string) {
  const [searchTerm, setSearchTerm] = useState<string>(initialValue ?? "");
  return { searchTerm, setSearchTerm };
}

export interface LiveRoleData {

  dashboardStats: DashboardStats | null;
  flowStats: FlowStats[];
  recentAlerts: Alert[];
  totalAlertCount: number;
  blockedTransfers: BlockedTransfer[];
  totalBlockedCount: number;


  nodeEndpoints: NodeEndpointItem[];
  pipelineMetrics: PipelineMetricItem[];
  pipelineSummary: {
    total_points: number;
    avg_throughput_tps: number | null;
    avg_ingestion_latency_ms: number | null;
    avg_decode_latency_ms: number | null;
    last_block_number: number | null;
  } | null;
  sloMetrics: SloMetrics | null;
  diagnosticsLogs: Array<{
    id?: string;
    timestamp: string;
    log_type: string;
    message: string;
    status_code?: number;
    endpoint?: string;
    details?: Record<string, unknown>;
  }>;
  dataIntegrity: DataIntegrityReport | null;


  featureConfigs: FeatureConfigItem[];
  modelRegistry: ModelRegistryItem[];
  activeModels: ModelRegistryItem[];


  alertsSummary: AlertsSummary | null;
  caseSummary: CaseSummary | null;
  notificationEvents: NotificationItem[];
  caseItems: CaseItem[];
  totalCaseCount: number;


  policyRules: PolicyRuleItem[];
  reportingSummary: ReportingSummary | null;
  controlEffectiveness: ControlEffectiveness | null;
  auditCompleteness: AuditCompleteness | null;
  auditGaps: AuditGaps | null;

  isLoading: boolean;
  error: string | null;
  loadLiveData: (roleKey: RoleKey, mode: "auto" | "manual", overrideChain?: string) => Promise<void>;
}



export function useRoleDataLoad(roleKey: RoleKey, currentChain: string, { notify }: { notify?: (message: string, tone?: "error" | "success" | "info" | "warning") => void } = {}): LiveRoleData {
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isFetchingRef = useRef(false);
  const lastAutoFetchAtRef = useRef(0);


  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [flowStats, setFlowStats] = useState<FlowStats[]>([]);
  const [recentAlerts, setRecentAlerts] = useState<Alert[]>([]);
  const [blockedTransfers, setBlockedTransfers] = useState<BlockedTransfer[]>([]);
  const [totalAlertCount, setTotalAlertCount] = useState<number>(0);
  const [totalBlockedCount, setTotalBlockedCount] = useState<number>(0);


  const [nodeEndpoints, setNodeEndpoints] = useState<NodeEndpointItem[]>([]);
  const [pipelineMetrics, setPipelineMetrics] = useState<PipelineMetricItem[]>([]);
  const [pipelineSummary, setPipelineSummary] = useState<LiveRoleData["pipelineSummary"]>(null);
  const [sloMetrics, setSloMetrics] = useState<SloMetrics | null>(null);
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<LiveRoleData["diagnosticsLogs"]>([]);
  const [dataIntegrity, setDataIntegrity] = useState<DataIntegrityReport | null>(null);


  const [featureConfigs, setFeatureConfigs] = useState<FeatureConfigItem[]>([]);
  const [modelRegistry, setModelRegistry] = useState<ModelRegistryItem[]>([]);
  const [activeModels, setActiveModels] = useState<ModelRegistryItem[]>([]);


  const [alertsSummary, setAlertsSummary] = useState<AlertsSummary | null>(null);
  const [caseSummary, setCaseSummary] = useState<CaseSummary | null>(null);
  const [notificationEvents, setNotificationEvents] = useState<NotificationItem[]>([]);
  const [caseItems, setCaseItems] = useState<CaseItem[]>([]);
  const [totalCaseCount, setTotalCaseCount] = useState<number>(0);


  const [policyRules, setPolicyRules] = useState<PolicyRuleItem[]>([]);
  const [reportingSummary, setReportingSummary] = useState<ReportingSummary | null>(null);
  const [controlEffectiveness, setControlEffectiveness] = useState<ControlEffectiveness | null>(null);
  const [auditCompleteness, setAuditCompleteness] = useState<AuditCompleteness | null>(null);
  const [auditGaps, setAuditGaps] = useState<AuditGaps | null>(null);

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
    void loadLiveData(roleKey, "auto");
  }, [loadLiveData, roleKey]);

  useEffect(() => {
    void loadLiveData(roleKey, "manual");
  }, [loadLiveData, roleKey, currentChain]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadLiveData(roleKey, "auto");
    }, 2000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadLiveData, roleKey]);

  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void loadLiveData(roleKey, "manual");
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [loadLiveData, roleKey]);


  useEffect(() => {




    const socketUrl =
      process.env.NEXT_PUBLIC_SOCKET_URL ||
      (typeof window !== "undefined" ? window.location.origin : "http://localhost:3007");
    const socket = io(socketUrl, { transports: ["polling", "websocket"] });

    socket.on("connect", () => {

    });

    socket.on("new-threat", (threat) => {
      notify?.(`Critical threat detected on ${threat.chain}: ${threat.address}`, "error");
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
  return {
    dashboardStats,
    flowStats,
    recentAlerts,
    totalAlertCount,
    blockedTransfers,
    totalBlockedCount,
    nodeEndpoints,
    pipelineMetrics,
    pipelineSummary,
    sloMetrics,
    diagnosticsLogs,
    dataIntegrity,
    featureConfigs,
    modelRegistry,
    activeModels,
    alertsSummary,
    caseSummary,
    notificationEvents,
    caseItems,
    totalCaseCount,
    policyRules,
    reportingSummary,
    controlEffectiveness,
    auditCompleteness,
    auditGaps,
    isLoading,
    error,
    loadLiveData,
  };
}
