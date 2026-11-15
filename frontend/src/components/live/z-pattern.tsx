"use client";

import SysAdminZone from "./zones/sys-admin";
import SecurityAnalystZone from "./zones/security-analyst";
import ComplianceRiskManagerZone from "./zones/compliance-risk-manager";
import type { ZPatternRowsProps } from "../dashboard-utils";

function pickProps<T extends ZPatternRowsProps>(props: T, keys: Array<keyof T>) {
  const out = {} as { [K in keyof T]: T[K] };
  for (const key of keys) {
    out[key] = props[key];
  }
  return out;
}

export default function ZPatternRows(props: ZPatternRowsProps) {
  switch (props.role.key) {
    case "system_admin":
      return <SysAdminZone {...pickProps(props, ["role", "roleMetricCards", "flowChartData", "flowStats", "pipelineSummary", "sloMetrics", "pipelineMetrics", "diagnosticsLogs", "dataIntegrity", "nodeEndpoints"])} />;
    case "data_engineer":
      return <SysAdminZone {...pickProps(props, ["role", "roleMetricCards", "flowChartData", "flowStats", "pipelineSummary", "sloMetrics", "pipelineMetrics", "diagnosticsLogs", "dataIntegrity", "nodeEndpoints"])} />;
    case "security_analyst":
      return <SecurityAnalystZone {...pickProps(props, ["role", "totalAlertCount", "recentAlerts", "alertsSummary", "caseSummary", "totalCaseCount", "caseItems", "dashboardStats", "setActiveModal"])} />;
    case "compliance_risk_manager":
      return <ComplianceRiskManagerZone {...pickProps(props, ["role", "auditCompleteness", "auditGaps", "controlEffectiveness", "policyRules", "reportingSummary", "setActiveModal"])} />;
    default:
      return <div className="flex-1 min-h-0 flex items-center justify-center text-text-muted">Select a role to view the role-specific data zones.</div>;
  }
}
