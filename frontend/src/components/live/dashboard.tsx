"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useToast } from "@/lib/toast-context";
import { demoUser } from "@/lib/demo";
import { cn } from "@/lib/utils";
import {
  RoleKey, RoleDefinition,
  mapUserRoleToDashboardRole,
  ROLE_DEFINITIONS,
  CardShell, MetricCard,
  LiveIndicator,
  SectionHeader,
  formatCompact, formatEth, formatPercent,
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
import DashboardModal from "@/components/dashboard-modal";
import ZPatternRows from "./z-rows";
import { useFeaturePanels } from "./role-panels";
import { useRoleDataLoad } from "./fetch-helpers";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

export default function LiveDashboard() {

  const pathname = usePathname();
  const searchParams = useSearchParams();
  const user = demoUser();
  const [activeRole, setActiveRole] = useState<RoleKey>("system_admin");
  const { notify } = useToast();
  const [roleSwitchingKey, setRoleSwitchingKey] = useState<RoleKey | null>(null);
  const [activeFeatureIndex, setActiveFeatureIndex] = useState(0);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const activeOrgSlug = searchParams.get("org");

  const [currentChain, setCurrentChain] = useState<string>("ethereum");


  const [isHeaderVisible, setIsHeaderVisible] = useState<boolean>(true);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(64);
  const lastScrollTopRef = useRef<number>(0);
  const accumulatedDeltaRef = useRef<number>(0);
  const mainScrollRef = useRef<HTMLElement | null>(null);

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


  useEffect(() => {
    setIsHeaderVisible(true);
  }, [activeRole, activeFeatureIndex]);


  const handleMainScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    const current = e.currentTarget.scrollTop;
    const diff = current - lastScrollTopRef.current;
    lastScrollTopRef.current = current;


    if (current <= 25) {
      setIsHeaderVisible(true);
      accumulatedDeltaRef.current = 0;
      return;
    }


    if ((accumulatedDeltaRef.current > 0 && diff < 0) || (accumulatedDeltaRef.current < 0 && diff > 0)) {
      accumulatedDeltaRef.current = 0;
    }
    accumulatedDeltaRef.current += diff;


    if (accumulatedDeltaRef.current > 60) {
      setIsHeaderVisible(false);
    } else if (accumulatedDeltaRef.current < -30) {
      setIsHeaderVisible(true);
    }
  }, []);


  const handleHeaderWheel = useCallback((e: React.WheelEvent<HTMLElement>) => {
    if (e.deltaY > 15 && mainScrollRef.current) {
      mainScrollRef.current.scrollTop += e.deltaY;
    }
  }, []);


  const toggleHeader = useCallback(() => {
    setIsHeaderVisible(prev => !prev);
  }, []);


  type ActiveModalType =
    | null
    | "sys_orgs"
    | "sys_api"
    | "feature_store"
    | "registry"
    | "sec_actions"
    | "sec_alerts"
    | "sec_cases"
    | "cmp_rules"
    | "cmp_audit"
    | "cmp_reporting"
    | "cmp_batch";

  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const openModal = useCallback((modal: ActiveModalType) => setActiveModal(modal), []);
  const closeModal = useCallback(() => setActiveModal(null), []);



  const role = useMemo(() => ROLE_DEFINITIONS.find((entry) => entry.key === activeRole) ?? ROLE_DEFINITIONS[0], [activeRole]);
  const availableRoles = useMemo(() => ROLE_DEFINITIONS, []);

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
    const fallbackRole = mapUserRoleToDashboardRole(user.role);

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


  const {
    dashboardStats, flowStats, recentAlerts, totalAlertCount, blockedTransfers,
    totalBlockedCount, error, isLoading,
    nodeEndpoints, pipelineMetrics, pipelineSummary, sloMetrics, diagnosticsLogs,
    dataIntegrity, featureConfigs, modelRegistry, activeModels, alertsSummary,
    caseSummary, notificationEvents, caseItems, totalCaseCount, policyRules,
    reportingSummary, controlEffectiveness, auditCompleteness, auditGaps,
    loadLiveData,
  } = useRoleDataLoad(activeRole, currentChain, { notify });

  const flowChartData = useMemo(() => {
    if (flowStats.length > 0) {
      return flowStats.map((entry) => ({
        date: entry.date,
        inflow: entry.inflow,
        outflow: entry.outflow,
        net: entry.inflow - entry.outflow,
      }));
    }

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

  const contextQuery = useMemo(() => {
    const query = new URLSearchParams({ role: role.key, feature: String(activeFeatureIndex) });
    return `?${query.toString()}`;
  }, [activeFeatureIndex, role.key]);

  const selectedPanel = useFeaturePanels({
    role,
    activeFeatureIndex,
    contextQuery,
    activeRole,
    loadLiveData,
    dashboardStats,
    flowChartData,
    flowStats,
    nodeEndpoints,
    pipelineMetrics,
    pipelineSummary,
    sloMetrics,
    diagnosticsLogs,
    dataIntegrity,
    featureConfigs,
    modelRegistry,
    activeModels,
    recentAlerts,
    totalAlertCount,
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
  });

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-bg-primary text-text-primary font-sans relative">
      {}
      <div
        className={cn(
          "absolute top-0 left-0 right-0 h-2.5 z-40 transition-opacity",
          isHeaderVisible ? "pointer-events-none opacity-0" : "cursor-pointer opacity-100"
        )}
        onMouseEnter={() => setIsHeaderVisible(true)}
      />

      {}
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

      {}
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
        {}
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

        {}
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

        {}
        <div className="flex flex-wrap items-center gap-2 gap-y-1 rounded border border-slate-500/60 bg-slate-800/85 px-3 py-1.5 text-xs font-medium text-slate-200 shadow backdrop-blur hover:border-slate-400 hover:bg-slate-700/90">
          {}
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

          {}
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

          {}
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

          {}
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

          {}
          <button
            type="button"
            onClick={toggleHeader}
            className="inline-flex items-center justify-center h-7 w-7 rounded-[2px] border border-border-weak bg-bg-panel hover:bg-bg-elevated text-text-secondary hover:text-accent-green active:translate-y-[1px] transition-all cursor-pointer text-xs font-mono font-semibold"
            title={isHeaderVisible ? "Hide header (more space)" : "Show header"}
          >
            {isHeaderVisible ? "▲" : "▼"}
          </button>

          {}
          {user && (
            <div className="flex items-center gap-2 border-l border-border-weak/80 pl-2">
              <div className="hidden md:flex flex-col text-right">
                <span className="text-xs font-semibold text-text-primary">{user.username}</span>
                <span className="text-[9px] text-text-muted font-mono">{user.role?.toUpperCase() || "DEMO"}</span>
              </div>
            </div>
          )}
        </div>
      </header>

      {}
      <div className="flex-1 flex overflow-hidden w-full relative">
        {}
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

        {}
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

          {}
          {role.key === "system_admin" || role.key === "ai_data_engineer" || role.key === "security_analyst" || role.key === "compliance_risk_manager" ? (
            <ZPatternRows
              role={role}
              roleMetricCards={roleMetricCards}
              flowChartData={flowChartData}
              flowStats={flowStats}
              nodeEndpoints={nodeEndpoints}
              pipelineMetrics={pipelineMetrics}
              modelRegistry={modelRegistry}
              dashboardStats={dashboardStats}
              pipelineSummary={pipelineSummary}
              sloMetrics={sloMetrics}
              diagnosticsLogs={diagnosticsLogs}
              dataIntegrity={dataIntegrity}
              featureConfigs={featureConfigs}
              recentAlerts={recentAlerts}
              totalAlertCount={totalAlertCount}
              alertsSummary={alertsSummary}
              caseSummary={caseSummary}
              totalCaseCount={totalCaseCount}
              caseItems={caseItems}
              policyRules={policyRules}
              reportingSummary={reportingSummary}
              controlEffectiveness={controlEffectiveness}
              auditCompleteness={auditCompleteness}
              auditGaps={auditGaps}
              setActiveModal={openModal}
            />
          ) : (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 2xl:gap-3.5">
              {}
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

      {}
      <DashboardModal
        isOpen={activeModal !== null}
        onClose={closeModal}
        title={
          activeModal === "sys_orgs"
            ? "Organizations & Partner Tenancy"
            : activeModal === "sys_api"
            ? "API & Webhook Access"
            : activeModal === "registry"
            ? "Model Serving Registry"
            : activeModal === "feature_store"
            ? "Feature Store Catalog"
            : activeModal === "registry"
            ? "Model Serving Registry"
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
            : activeModal === "registry"
            ? "Manage machine learning model artifacts, versions, and deployment posture"
            : activeModal === "sec_actions"
            ? "Investigate wallet graph connectivity, initiate chain-freeze, or sign SAR"
            : activeModal === "feature_store"
            ? "Feature catalog and registered signal expressions"
            : activeModal === "registry"
            ? "Model serving registry with ONNX and TorchScript endpoints"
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
            : activeModal === "registry" || activeModal === "feature_store"
            ? "AI DATA ENG"
            : activeModal === "sec_actions" || activeModal === "sec_alerts" || activeModal === "sec_cases"
            ? "SEC ANALYST"
            : "COMPLIANCE"
        }
      >
        {activeModal === "sys_orgs" && <OrganizationPanel />}
        {activeModal === "sys_api" && <ApiAccessPanel />}
        {activeModal === "feature_store" && <FeatureStorePanel featureConfigs={featureConfigs} />}
        {activeModal === "registry" && <ModelRegistryPanel modelRegistry={modelRegistry} />}
        {activeModal === "sec_actions" && (
          <CaseQueuePanel cases={caseItems} totalCount={totalCaseCount} caseSummary={caseSummary} contextQuery={contextQuery} />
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
            onRefresh={() => void loadLiveData(activeRole, "manual")}
          />
        )}
      </DashboardModal>
    </div>
  );
}
