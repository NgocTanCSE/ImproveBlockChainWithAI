"use client";

import type { DashboardData } from "./fetch-helpers";
import OverviewPanel from "@/components/panels/overview-panel";
import AlertQueuePanel from "@/components/panels/alert-queue-panel";
import CaseQueuePanel from "@/components/panels/case-queue-panel";
import NotificationTable from "@/components/panels/notification-table";
import PolicyRulesPanel from "@/components/panels/policy-rules-panel";
import AuditPanel from "@/components/panels/audit-panel";
import BatchUploadPanel from "@/components/panels/batch-upload-panel";
import ReportingSummaryPanel from "@/components/panels/reporting-summary-panel";
import FeatureStorePanel from "@/components/panels/feature-store-panel";
import ModelRegistryPanel from "@/components/panels/model-registry-panel";
import OrganizationPanel from "@/components/panels/organization-panel";
import ApiAccessPanel from "@/components/panels/api-access-panel";
import PipelineTable from "@/components/panels/pipeline-table-panel";
import DiagnosticsLogsPanel from "@/components/panels/diagnostics-logs-panel";
import SloPanel from "@/components/panels/slo-panel";
import DataIntegrityPanel from "@/components/panels/data-integrity-panel";
import WalletIntelligencePanel from "@/components/panels/wallet-intelligence-panel";
import Link from "next/link";

export type PanelInfo = {
  title: string;
  subtitle: string;
};

export function getPanelInfo(featureId: number): PanelInfo {
  const titles: Record<number, PanelInfo> = {
    0: { title: "Live Overview", subtitle: "Wallet population, flow, alerts and transfer interventions" },
    3: { title: "Sentinel Wallet", subtitle: "External wallet application" },
    4: { title: "Alert Queue", subtitle: "Real-time threat alarms with risk-level segregation" },
    5: { title: "Case Queue", subtitle: "Active security tickets requiring analyst attention" },
    6: { title: "Notifications", subtitle: "Delivery trail for sent security notifications" },
    21: { title: "Wallet Intelligence", subtitle: "Criminal-network mapping and AI risk scoring" },
    7: { title: "Policy Rules", subtitle: "Active detection triggers and AML guardrails" },
    8: { title: "Audit", subtitle: "Audit completeness and assurance gap analysis" },
    9: { title: "Batch Upload", subtitle: "Bulk CSV ingestion for ML scoring" },
    10: { title: "Reporting", subtitle: "30-day executive compliance and risk report" },
    11: { title: "Feature Store", subtitle: "Feature catalog and registered signal expressions" },
    12: { title: "Model Registry", subtitle: "Model artifacts, versions and deployment posture" },
    13: { title: "Organizations", subtitle: "Partner bank and exchange accounts" },
    14: { title: "API Access", subtitle: "API keys and connection health" },
    15: { title: "Pipeline Ops", subtitle: "Throughput and decode latency from the ingest pipeline" },
    16: { title: "Diagnostics Logs", subtitle: "System diagnostics, API monitoring and error tracking" },
    17: { title: "SLO", subtitle: "Service-level metrics and endpoint health" },
    18: { title: "Data Integrity", subtitle: "Data integrity controls and module readiness" },
    19: { title: "Settings", subtitle: "Project configuration and model updates" },
  };

  return titles[featureId] ?? { title: "Dashboard", subtitle: "Unified operations console" };
}

export function getPanel(featureId: number, data: DashboardData): JSX.Element | null {
  const contextQuery = `?feature=${featureId}`;
  const refresh = () => data.loadLiveData("manual");

  switch (featureId) {
    case 0:
      return (
        <OverviewPanel
          dashboardStats={data.dashboardStats}
          flowStats={data.flowStats}
          recentAlerts={data.recentAlerts}
          totalAlertCount={data.totalAlertCount}
          blockedTransfers={data.blockedTransfers}
          totalBlockedCount={data.totalBlockedCount}
          pipelineSummary={data.pipelineSummary}
          sloMetrics={data.sloMetrics}
        />
      );
    case 4:
      return <AlertQueuePanel alerts={data.recentAlerts} totalCount={data.totalAlertCount} alertsSummary={data.alertsSummary} contextQuery={contextQuery} isLoading={data.isLoading} />;
    case 5:
      return <CaseQueuePanel cases={data.caseItems} totalCount={data.totalCaseCount} caseSummary={data.caseSummary} contextQuery={contextQuery} isLoading={data.isLoading} />;
    case 6:
      return <NotificationTable notifications={data.notificationEvents} />;
    case 7:
      return <PolicyRulesPanel policies={data.policyRules} reportingSummary={data.reportingSummary} contextQuery={contextQuery} isLoading={data.isLoading} />;
    case 8:
      return <AuditPanel auditCompleteness={data.auditCompleteness} auditGaps={data.auditGaps} onRefresh={refresh} isLoading={data.isLoading} />;
    case 9:
      return <BatchUploadPanel />;
    case 10:
      return <ReportingSummaryPanel reportingSummary={data.reportingSummary} controlEffectiveness={data.controlEffectiveness} auditCompleteness={data.auditCompleteness} />;
    case 11:
      return <FeatureStorePanel featureConfigs={data.featureConfigs} />;
    case 12:
      return <ModelRegistryPanel modelRegistry={data.modelRegistry} />;
    case 13:
      return <OrganizationPanel />;
    case 14:
      return <ApiAccessPanel />;
    case 15:
      return <PipelineTable metrics={data.pipelineMetrics} summary={data.pipelineSummary} />;
    case 16:
      return <DiagnosticsLogsPanel logs={data.diagnosticsLogs} isLoading={data.isLoading} />;
    case 17:
      return <SloPanel sloMetrics={data.sloMetrics} />;
    case 18:
      return <DataIntegrityPanel report={data.dataIntegrity} onRefresh={refresh} />;
    case 21:
      return <WalletIntelligencePanel alerts={data.recentAlerts} contextQuery={contextQuery} isLoading={data.isLoading} />;
    default:
      return null;
  }
}

export function ExternalRoutePanel({ route, label }: { route: string; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-12 px-6 text-center border-2 border-dashed border-hair rounded-none bg-elev/40">
      <h3 className="text-sm font-bold text-phosphor tracking-tight">{label} is a dedicated page</h3>
      <p className="text-[11px] text-ghost max-w-sm">This feature is rendered inside a separate application route and is not available as an inline panel.</p>
      <Link href={route} className="inline-flex items-center gap-2 px-4 py-2 rounded-none border border-hair bg-elev text-dim hover:text-phosphor hover:bg-elev/80 transition-colors text-sm font-medium">
        <svg className="h-3.5 w-3.5" viewBox="0 0 12 7" fill="none" aria-hidden="true">
          <path d="M1 1l5 4 5-4" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        Open {label}
      </Link>
    </div>
  );
}
