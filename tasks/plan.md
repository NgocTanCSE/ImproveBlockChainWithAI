# Plan: Unified Sentinel Console

## Objective
Merge all role-based divisions (SYS / AI / SEC / CMP) into a single unified program: one left sidebar containing every feature, no role-switcher, one data load of all domains. UX standard: on open, the operator sees the live overview; anomalies (alerts, cases, blocked) sit under SECURITY with count badges; model updates/settings sit under SYSTEM → Settings.

## Target structure

- Single entry point: `/reporting/dashboard` (landing, default feature = 0)
- One sidebar: OVERVIEW → OPERATIONS → SECURITY → COMPLIANCE → AI / ML → SYSTEM → SETTINGS
- Header: brand / live / chain toggle / refresh / and a Settings entry (no role switcher)
- Data load: all domains at once (no role-based filter)
- Panels: fully reusable via props, rendered inside the main layout
- `/trade` and `/stress` remain full pages, linked from sidebar
- `/user/*` remain user pages, linked from sidebar

## Feature map (new sidebar)

| # | Feature | Group | Targets |
|---|---|---|---|
| 0 | **Live Overview** | OVERVIEW | dashboard stats, flow, recent alerts, blocked |
| 1 | **Trade Terminal** | OPERATIONS | `/trade` |
| 2 | **Send Transfer** | OPERATIONS | live transfer box |
| 3 | **Sentinel Wallet** | OPERATIONS | `/user/exchange` |
| 4 | **Alert Queue** | SECURITY | alert-queue-panel |
| 5 | **Case Queue** | SECURITY | case-queue-panel |
| 6 | **Notifications** | SECURITY | notification-table |
| 7 | **Policy Rules** | COMPLIANCE | policy-rules-panel |
| 8 | **Audit** | COMPLIANCE | audit-panel |
| 9 | **Batch Upload** | COMPLIANCE | batch-upload-panel |
| 10 | **Reporting** | COMPLIANCE | reporting-summary-panel |
| 11 | **Feature Store** | AI / ML | feature-store-panel |
| 12 | **Model Registry** | AI / ML | model-registry-panel |
| 13 | **Organizations** | SYSTEM | organization-panel |
| 14 | **API Access** | SYSTEM | api-access-panel |
| 15 | **Pipeline Ops** | SYSTEM | pipeline-table-panel |
| 16 | **Diagnostics Logs** | SYSTEM | diagnostics-logs-panel |
| 17 | **SLO** | SYSTEM | slo-panel |
| 18 | **Data Integrity** | SYSTEM | data-integrity-panel |
| 19 | **Settings** | SETTINGS | project config / model update / about |

## Rules
- Remove ROLE_DEFINITIONS / SIDEBAR_GROUPS / role switcher from header and sidebar
- Remove `useFeaturePanels` role-based switch, replace with unified `panelRegistry`
- Remove `ZPatternRows` role dispatch, replace with panels rendered by sidebar feature index
- `useRoleDataLoad` → load ALL domains (no role filter), rename to `useDashboardData`
- Collapse duplicate panels (AlertData = AlertQueue, CaseData = CaseQueue, FeatureOps = FeatureStore, ModelOps = Registry, PolicyData = Policy Rules, AuditData = Audit)
- Sidebar numbering becomes flat 0-19 with group section labels
- No role badges anywhere in UI
- One data load, all data
- No comments in frontend code

## Deliverables
- `src/components/navigation/sidebar.tsx` — unified sidebar component
- `src/lib/features.ts` — feature map, groups, sorted order, icons
- `src/app/reporting/layout.tsx` — layout with sidebar
- `src/app/reporting/dashboard/page.tsx` — single-page app entry
- `src/components/live/dashboard.tsx` — consolidated dashboard
- `src/components/live/fetch-helpers.tsx` — load all domains
- `src/components/dashboard-utils.tsx` — flattened feature registry
- All 15 panels wired to unified props
- README, docs updated
