"use client";

import React, { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MetricCard, formatPercent } from "../dashboard-utils";
import type {
  Alert,
  DashboardStats,
  FlowStats,
} from "@/lib/api";
import type {
  RoleDefinition,
  RoleKey,
  NodeEndpointItem,
  PipelineMetricItem,
  FeatureConfigItem,
  ModelRegistryItem,
  PolicyRuleItem,
  NotificationItem,
  CaseItem,
  AlertsSummary,
  CaseSummary,
  ReportingSummary,
  ControlEffectiveness,
  AuditCompleteness,
  AuditGaps,
  SloMetrics,
  DataIntegrityReport,
} from "../dashboard-utils";
import PolicyRulesPanel from "@/components/panels/policy-rules-panel";
import OrganizationPanel from "@/components/panels/organization-panel";
import ApiAccessPanel from "@/components/panels/api-access-panel";
import PipelineTable from "@/components/panels/pipeline-table-panel";
import DiagnosticsLogsPanel from "@/components/panels/diagnostics-logs-panel";
import SloPanel from "@/components/panels/slo-panel";
import DataIntegrityPanel from "@/components/panels/data-integrity-panel";
import FeatureStorePanel from "@/components/panels/feature-store-panel";
import ModelRegistryPanel from "@/components/panels/model-registry-panel";
import AlertQueuePanel from "@/components/panels/alert-queue-panel";
import CaseQueuePanel from "@/components/panels/case-queue-panel";
import NotificationTable from "@/components/panels/notification-table";
import AuditPanel from "@/components/panels/audit-panel";
import BatchUploadPanel from "@/components/panels/batch-upload-panel";
import ReportingSummaryPanel from "@/components/panels/reporting-summary-panel";

export interface FeaturePanelsProps {
  role: RoleDefinition;
  activeFeatureIndex: number;
  contextQuery: string;
  activeRole: RoleKey;
  loadLiveData: (roleKey: RoleKey, mode: "auto" | "manual", overrideChain?: string) => Promise<void>;
  dashboardStats: DashboardStats | null;
  flowChartData: Array<{ date: string; inflow: number; outflow: number; net: number }>;
  flowStats: FlowStats[];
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
    id?: string; timestamp: string; log_type: string; message: string;
    status_code?: number; endpoint?: string; details?: Record<string, unknown>;
  }>;
  dataIntegrity: DataIntegrityReport | null;
  featureConfigs: FeatureConfigItem[];
  modelRegistry: ModelRegistryItem[];
  activeModels: ModelRegistryItem[];
  recentAlerts: Alert[];
  totalAlertCount: number;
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
}

export interface PanelDescription { title: string; description: string; content: React.ReactNode }



export function useFeaturePanels(props: FeaturePanelsProps): PanelDescription {
  const {
    role, activeFeatureIndex, contextQuery, activeRole, loadLiveData,
    dashboardStats, flowChartData, flowStats, nodeEndpoints, pipelineMetrics,
    pipelineSummary, sloMetrics, diagnosticsLogs, dataIntegrity, featureConfigs,
    modelRegistry, activeModels, recentAlerts, totalAlertCount, alertsSummary,
    caseSummary, notificationEvents, caseItems, totalCaseCount, policyRules,
    reportingSummary, controlEffectiveness, auditCompleteness, auditGaps,
  } = props;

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
          return { title: "Model state", description: "Live registry and active model surface from the ops API.", content: <ModelRegistryPanel modelRegistry={modelRegistry} /> };
        case 1:
          return { title: "Feature state", description: "Enabled features and owner coverage.", content: <FeatureStorePanel featureConfigs={featureConfigs} /> };
        case 2:
          return { title: "Feature operations", description: "Feature-store inventory with enablement ratio.", content: <FeatureStorePanel featureConfigs={featureConfigs} /> };
        case 3:
          return { title: "Model operations", description: "Active-serving models, promotion signals, and deployment posture.", content: <ModelRegistryPanel modelRegistry={modelRegistry} /> };
        case 4:
          return { title: "Feature data", description: "Expression quality and owner coverage details.", content: <FeatureStorePanel featureConfigs={featureConfigs} /> };
        default:
          return { title: "Registry data", description: "Version lineage and artifact governance details.", content: <ModelRegistryPanel modelRegistry={modelRegistry} /> };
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
          return { title: "Case actions", description: "Live case workflow state from the analyst queue.", content: <CaseQueuePanel cases={caseItems} totalCount={totalCaseCount} caseSummary={caseSummary} contextQuery={contextQuery} /> };
        case 3:
          return { title: "Notifications", description: "Delivery trail for sent security notifications.", content: <NotificationTable notifications={notificationEvents} /> };
        case 4:
          return { title: "Alert data", description: "Raw alert volume and severity chart from live data.", content: <AlertQueuePanel alerts={recentAlerts} totalCount={totalAlertCount} alertsSummary={alertsSummary} contextQuery={contextQuery} /> };
        default:
          return {
            title: "Case data",
            description: "Case distribution and recent records for audit traceability.",
            content: <CaseQueuePanel cases={caseItems} totalCount={totalCaseCount} caseSummary={caseSummary} contextQuery={contextQuery} />,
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
        return { title: "Audit state", description: "Evidence coverage and missing audit actions.", content: <AuditPanel auditCompleteness={auditCompleteness} auditGaps={auditGaps} onRefresh={() => void loadLiveData(activeRole, "manual")} /> };
      case 2:
        return { title: "Batch data upload", description: "Ingest large transaction datasets (CSV/Excel) for AI analysis.", content: <BatchUploadPanel /> };
      case 3:
        return { title: "Reporting", description: "30-day KPI export surface built from live records.", content: <ReportingSummaryPanel reportingSummary={reportingSummary} controlEffectiveness={controlEffectiveness} auditCompleteness={auditCompleteness} /> };
      case 4:
        return {
          title: "Policy data",
          description: "Rule-level policy metrics and guardrail readiness.",
          content: <PolicyRulesPanel policies={policyRules} reportingSummary={reportingSummary} contextQuery={contextQuery} />,
        };
      default:
        return { title: "Audit data", description: "Missing evidence trail and control ownership gaps.", content: <AuditPanel auditCompleteness={auditCompleteness} auditGaps={auditGaps} onRefresh={() => void loadLiveData(activeRole, "manual")} /> };
    }
  }, [
    activeFeatureIndex, activeModels, alertsSummary, auditCompleteness, auditGaps,
    caseItems, caseSummary, controlEffectiveness, featureConfigs,
    flowChartData, flowStats, modelRegistry, notificationEvents,
    pipelineMetrics, pipelineSummary, policyRules, recentAlerts, reportingSummary,
    role.key, contextQuery, sloMetrics, totalAlertCount, totalCaseCount,
    diagnosticsLogs, dataIntegrity, loadLiveData, activeRole,
  ]);

  return selectedPanel;
}

