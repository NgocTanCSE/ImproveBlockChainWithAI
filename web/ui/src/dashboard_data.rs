// Copyright 2026 Blockchain AI Sentinel contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

//! Live dashboard data store — port of `fetch-helpers.tsx`.
//!
//! One `DashboardData` value owns every RwSignal the panels read. It is
//! provided with `provide_context` from the dashboard page; panels read it
//! back with `expect_context::<DashboardData>()`.
//!
//! `load(mode)` mirrors `loadLiveData`: the four core stats endpoints run as
//! one batch, the remaining 18 endpoints settle independently, and a failed
//! endpoint leaves the previous value (or the empty fallback) untouched — no
//! invented numbers. Polling every 2s + the manual refresh button are wired
//! by the dashboard page; socket.io is dropped (decision A2).

use js_sys::JSON;
use leptos::prelude::*;
use serde::Deserialize;
use wasm_bindgen_futures::JsFuture;

use crate::api;
use crate::components::wallet::fixture::FIXTURE_WALLET_ADDRESS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoadMode {
    Auto,
    Manual,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct LogsEnvelope {
    #[serde(default)]
    pub count: Option<i64>,
    #[serde(default)]
    pub logs: Vec<api::DiagnosticLog>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct CasesStatistics {
    #[serde(default)]
    pub matching_cases: Option<i64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct CasesEnvelope {
    #[serde(default)]
    pub count: Option<i64>,
    #[serde(default)]
    pub cases: Vec<api::CaseItem>,
    #[serde(default)]
    pub statistics: Option<CasesStatistics>,
}

/// One cell of live dashboard state. Every field is a signal so panels
/// re-render on each poll without re-fetching.
#[derive(Clone)]
pub struct DashboardData {
    pub is_loading: RwSignal<bool>,
    /// True once the four core endpoints have landed: enough to paint the
    /// overview without waiting on the slow secondary endpoints.
    pub core_settled: RwSignal<bool>,
    /// True once a full poll cycle (including the slow secondary endpoints) has
    /// landed at least once. Panels use it to tell "still loading" from "empty".
    pub settled: RwSignal<bool>,
    pub error: RwSignal<Option<String>>,
    pub refresh: RwSignal<u32>,

    pub dashboard_stats: RwSignal<Option<api::DashboardStats>>,
    pub flow_stats: RwSignal<Vec<api::FlowStats>>,
    pub recent_alerts: RwSignal<Vec<api::Alert>>,
    pub total_alert_count: RwSignal<i64>,
    pub blocked_transfers: RwSignal<Vec<api::BlockedTransfer>>,
    pub total_blocked_count: RwSignal<i64>,
    pub clusters: RwSignal<Vec<api::ClusterItem>>,

    pub node_endpoints: RwSignal<Vec<api::NodeEndpointItem>>,
    pub pipeline_metrics: RwSignal<Vec<api::PipelineMetric>>,
    pub pipeline_summary: RwSignal<Option<api::PipelineSummary>>,
    pub slo_metrics: RwSignal<Option<api::SloMetrics>>,
    pub diagnostics_logs: RwSignal<Vec<api::DiagnosticLog>>,
    pub data_integrity: RwSignal<Option<api::DataIntegrityReport>>,
    pub coverage: RwSignal<Option<api::CapabilityCoverage>>,
    pub ingestion_lag: RwSignal<Option<api::IngestionLagReport>>,

    pub feature_configs: RwSignal<Vec<api::FeatureConfig>>,
    pub model_registry: RwSignal<Vec<api::ModelRegistryItem>>,
    pub active_models: RwSignal<Vec<api::ModelRegistryItem>>,

    pub alerts_summary: RwSignal<Option<api::AlertsSummary>>,
    pub case_summary: RwSignal<Option<api::CaseSummary>>,
    pub notification_events: RwSignal<Vec<api::NotificationEvent>>,
    pub case_items: RwSignal<Vec<api::CaseItem>>,
    pub total_case_count: RwSignal<i64>,

    pub policy_rules: RwSignal<Vec<api::PolicyRule>>,
    pub reporting_summary: RwSignal<Option<api::ReportingSummary>>,
    pub control_effectiveness: RwSignal<Option<api::ControlEffectiveness>>,
    pub audit_completeness: RwSignal<Option<api::AuditCompleteness>>,
    pub audit_gaps: RwSignal<Option<api::AuditGap>>,
    pub evidence: RwSignal<Vec<serde_json::Value>>,
    pub audit_verify: RwSignal<Option<serde_json::Value>>,

    // Panel-local state kept here so re-rendering a panel after a poll does
    // not wipe an operator's draft/filter.
    pub batch_csv: RwSignal<String>,
    pub batch_result: RwSignal<serde_json::Value>,
    pub batch_error: RwSignal<Option<String>>,
    pub batch_busy: RwSignal<bool>,

    pub scan_address: RwSignal<String>,
    pub scan_result: RwSignal<Option<api::WalletScanResult>>,
    pub scan_error: RwSignal<Option<String>>,
    pub scan_busy: RwSignal<bool>,
    pub scan_tx_limit: RwSignal<i64>,
    pub scan_window_days: RwSignal<i64>,

    fetching: RwSignal<bool>,
    last_auto_at: RwSignal<f64>,
    chain: String,
}

impl DashboardData {
    pub fn new(chain: &str) -> Self {
        Self {
            is_loading: RwSignal::new(true),
            core_settled: RwSignal::new(false),
            settled: RwSignal::new(false),
            error: RwSignal::new(None),
            refresh: RwSignal::new(0),
            dashboard_stats: RwSignal::new(None),
            flow_stats: RwSignal::new(Vec::new()),
            recent_alerts: RwSignal::new(Vec::new()),
            total_alert_count: RwSignal::new(0),
            blocked_transfers: RwSignal::new(Vec::new()),
            total_blocked_count: RwSignal::new(0),
            clusters: RwSignal::new(Vec::new()),
            node_endpoints: RwSignal::new(Vec::new()),
            pipeline_metrics: RwSignal::new(Vec::new()),
            pipeline_summary: RwSignal::new(None),
            slo_metrics: RwSignal::new(None),
            diagnostics_logs: RwSignal::new(Vec::new()),
            data_integrity: RwSignal::new(None),
            coverage: RwSignal::new(None),
            ingestion_lag: RwSignal::new(None),
            feature_configs: RwSignal::new(Vec::new()),
            model_registry: RwSignal::new(Vec::new()),
            active_models: RwSignal::new(Vec::new()),
            alerts_summary: RwSignal::new(None),
            case_summary: RwSignal::new(None),
            notification_events: RwSignal::new(Vec::new()),
            case_items: RwSignal::new(Vec::new()),
            total_case_count: RwSignal::new(0),
            policy_rules: RwSignal::new(Vec::new()),
            reporting_summary: RwSignal::new(None),
            control_effectiveness: RwSignal::new(None),
            audit_completeness: RwSignal::new(None),
            audit_gaps: RwSignal::new(None),
            evidence: RwSignal::new(Vec::new()),
            audit_verify: RwSignal::new(None),
            batch_csv: RwSignal::new(String::new()),
            batch_result: RwSignal::new(serde_json::Value::Null),
            batch_error: RwSignal::new(None),
            batch_busy: RwSignal::new(false),
            scan_address: RwSignal::new(FIXTURE_WALLET_ADDRESS.to_string()),
            scan_result: RwSignal::new(None),
            scan_error: RwSignal::new(None),
            scan_busy: RwSignal::new(false),
            scan_tx_limit: RwSignal::new(200),
            scan_window_days: RwSignal::new(90),
            fetching: RwSignal::new(false),
            last_auto_at: RwSignal::new(0.0),
            chain: chain.to_string(),
        }
    }

    /// Bump the refresh counter (last-poll indicator in the header).
    pub fn bump_refresh(&self) {
        self.refresh.update(|n| *n = n.wrapping_add(1));
    }

    /// One polling cycle. `mode == Manual` raises the loading flag, `Auto`
    /// skips when a fetch is in flight or ran < 1s ago.
    ///
    /// The four overview endpoints run every cycle. Everything else (22 cheap
    /// admin endpoints, one expensive cluster BFS) is refreshed only when
    /// `include_secondary` is set: on first load, on a manual refresh, and on a
    /// slow background tick. Polling all 27 twice a second is what made the
    /// backend time out and the UI look broken.
    pub fn load(&self, mode: LoadMode) {
        self.load_with(mode, true)
    }

    pub fn load_with(&self, mode: LoadMode, include_secondary: bool) {
        if self.fetching.get_untracked() {
            return;
        }
        if let LoadMode::Auto = mode {
            let now = js_sys::Date::now();
            if now - self.last_auto_at.get_untracked() < 1000.0 {
                return;
            }
            self.last_auto_at.set(now);
        } else {
            self.bump_refresh();
        }
        self.fetching.set(true);
        if mode == LoadMode::Manual {
            self.is_loading.set(true);
        }
        self.error.set(None);
        let data = self.clone();
        let chain = self.chain.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let result = data.fetch_cycle(&chain, include_secondary).await;
            if let Err(message) = result {
                data.error.set(Some(message));
            }
            // Also settle on failure: otherwise every panel stays on its
            // skeleton forever and hides the real error banner. Same one-shot
            // rule as `core_settled` above.
            if !data.settled.get_untracked() {
                data.settled.set(true);
            }
            data.is_loading.set(false);
            data.bump_refresh();
            data.fetching.set(false);
        });
    }

    async fn fetch_cycle(&self, chain: &str, include_secondary: bool) -> Result<(), String> {
        // Independent GETs are joined instead of awaited one by one: a slow
        // endpoint should not delay every panel behind it. All futures are
        // wasm-local and can share this single task.
        let (stats, flow, alerts, blocked) = futures::join!(
            api::fetch_dashboard_stats(chain),
            api::fetch_flow_stats(chain),
            api::fetch_recent_alerts(500, None, None, chain),
            api::fetch_blocked_transfers(500, None, None, chain),
        );
        self.dashboard_stats.set(Some(stats));
        self.flow_stats.set(flow);
        let total_alerts = stat_total_matching(&alerts.1).unwrap_or(alerts.0.len() as i64);
        self.recent_alerts.set(alerts.0);
        self.total_alert_count.set(total_alerts);
        let total_blocked = stat_total_matching(&blocked.1).unwrap_or(blocked.0.len() as i64);
        self.blocked_transfers.set(blocked.0);
        self.total_blocked_count.set(total_blocked);
        // Paint the overview now; the secondary endpoints keep settling.
        // Only flip this once: `set(true)` on an already-true signal still marks
        // subscribers dirty, and the panel host reads it, so the whole subtree
        // (and every panel-local Effect, e.g. Organizations) was rebuilt per poll.
        if !self.core_settled.get_untracked() {
            self.core_settled.set(true);
        }

        if !include_secondary {
            return Ok(());
        }

        // The remaining endpoints settle independently — a failure keeps the
        // previous value (or the empty fallback), never fake numbers.
        let (
            node,
            metrics,
            summary,
            slo,
            logs,
            integrity,
            features,
            registry,
            active,
            alerts_summary,
            case_summary,
            notifications,
            cases,
            policy,
            reporting,
            effectiveness,
            completeness,
            gaps,
            clusters,
            evidence,
            audit_verify,
            coverage,
            ingestion_lag,
        ) = futures::join!(
            fetch_items::<api::NodeEndpointItem>("/api/ops/system/node-endpoints?only_active=true"),
            fetch_items::<api::PipelineMetric>("/api/ops/system/pipeline-metrics?limit=12"),
            fetch_json_opt(
                "/api/ops/system/pipeline-metrics/summary",
                None::<serde_json::Value>,
            ),
            fetch_json_opt(
                "/api/ops/system/slo-metrics?days=14",
                None::<serde_json::Value>,
            ),
            fetch_json::<LogsEnvelope>("/api/admin/diagnostics/logs?limit=50"),
            fetch_json_opt("/api/ops/system/data-integrity", None::<serde_json::Value>),
            fetch_items::<api::FeatureConfig>("/api/ops/ai/feature-store"),
            fetch_items::<api::ModelRegistryItem>("/api/ops/ai/model-registry"),
            fetch_items::<api::ModelRegistryItem>("/api/ops/ai/model-registry/active"),
            fetch_json_opt(
                "/api/ops/security/alerts-summary",
                None::<serde_json::Value>,
            ),
            fetch_json_opt("/api/ops/security/case-summary", None::<serde_json::Value>,),
            fetch_items::<api::NotificationEvent>("/api/ops/security/notifications?limit=10"),
            fetch_json::<CasesEnvelope>("/api/cases?limit=500&min_risk=0"),
            fetch_items::<api::PolicyRule>("/api/ops/compliance/policy-rules"),
            fetch_json_opt(
                "/api/ops/compliance/reporting/summary?days=30",
                None::<serde_json::Value>,
            ),
            fetch_json_opt(
                "/api/ops/compliance/reporting/control-effectiveness?days=30",
                None::<serde_json::Value>,
            ),
            fetch_json_opt(
                "/api/ops/compliance/reporting/audit-completeness?days=30",
                None::<serde_json::Value>,
            ),
            fetch_json_opt(
                "/api/ops/compliance/reporting/audit-gaps?days=30",
                None::<serde_json::Value>,
            ),
            fetch_json::<api::ClustersEnvelope>("/api/clusters?limit=20&tx_limit=2000"),
            fetch_items::<serde_json::Value>("/api/evidence?limit=20"),
            fetch_json_opt("/api/ops/system/audit/verify", None::<serde_json::Value>,),
            fetch_json_opt("/api/ops/system/coverage", None::<serde_json::Value>),
            fetch_json_opt("/api/ops/system/ingestion-lag", None::<serde_json::Value>),
        );

        self.node_endpoints.set(node);
        self.pipeline_metrics.set(metrics);
        self.pipeline_summary
            .set(summary.and_then(|v| serde_json::from_value(v).ok()));
        self.slo_metrics
            .set(slo.and_then(|v| serde_json::from_value(v).ok()));
        self.diagnostics_logs.set(logs.logs);
        self.data_integrity
            .set(integrity.and_then(|v| serde_json::from_value(v).ok()));
        self.feature_configs.set(features);
        self.model_registry.set(registry);
        self.active_models.set(active);
        self.alerts_summary
            .set(alerts_summary.and_then(|v| serde_json::from_value(v).ok()));
        self.case_summary
            .set(case_summary.and_then(|v| serde_json::from_value(v).ok()));
        self.notification_events.set(notifications);
        let case_total = cases
            .statistics
            .and_then(|s| s.matching_cases)
            .unwrap_or(cases.cases.len() as i64);
        self.case_items.set(cases.cases);
        self.total_case_count.set(case_total);
        self.policy_rules.set(policy);
        self.reporting_summary
            .set(reporting.and_then(|v| serde_json::from_value(v).ok()));
        self.control_effectiveness
            .set(effectiveness.and_then(|v| serde_json::from_value(v).ok()));
        self.audit_completeness
            .set(completeness.and_then(|v| serde_json::from_value(v).ok()));
        self.audit_gaps
            .set(gaps.and_then(|v| serde_json::from_value(v).ok()));
        self.clusters.set(clusters.clusters);
        self.evidence.set(evidence);
        self.audit_verify.set(audit_verify);
        self.coverage
            .set(coverage.and_then(|v| serde_json::from_value(v).ok()));
        self.ingestion_lag
            .set(ingestion_lag.and_then(|v| serde_json::from_value(v).ok()));
        self.settled.set(true);
        Ok(())
    }
}

/// `statistics.total_matching` out of the alerts / blocked envelopes.
fn stat_total_matching(statistics: &serde_json::Value) -> Option<i64> {
    statistics.get("total_matching").and_then(|v| v.as_i64())
}

/// GET `{count, items}` envelope; empty fallback on any failure.
async fn fetch_items<T: serde::de::DeserializeOwned>(path: &str) -> Vec<T> {
    let value = api::fetch_json::<serde_json::Value>(path, serde_json::Value::Null).await;
    value
        .get("items")
        .and_then(|items| items.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| serde_json::from_value(item.clone()).ok())
                .collect()
        })
        .unwrap_or_default()
}

/// GET a whole-object payload; `None` on any failure.
async fn fetch_json_opt(
    path: &str,
    _fallback: Option<serde_json::Value>,
) -> Option<serde_json::Value> {
    api::fetch_json::<Option<serde_json::Value>>(path, None).await
}

/// GET a structured envelope with a typed fallback.
async fn fetch_json<T: serde::de::DeserializeOwned + Default>(path: &str) -> T {
    api::fetch_json::<T>(path, T::default()).await
}

/// Read `res.json()` into a Value — same trick as the private helper in
/// `api.rs`, exposed because panels need bodies of POST responses too.
pub async fn response_json(res: &web_sys::Response) -> Result<serde_json::Value, String> {
    let promise = res
        .json()
        .map_err(|e| format!("response.json() failed: {e:?}"))?;
    let val = JsFuture::from(promise)
        .await
        .map_err(|e| format!("response.json() rejected: {e:?}"))?;
    let text = JSON::stringify(&val)
        .map_err(|e| format!("JSON.stringify failed: {e:?}"))?
        .as_string()
        .ok_or_else(|| "response body is not JSON-serializable".to_string())?;
    serde_json::from_str(&text).map_err(|e| format!("JSON parse failed: {e}"))
}
