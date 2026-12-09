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

//! Golden-fixture deserialization tests — every `web/fixtures/*.json` parses
//! through `api::unwrap_payload` into its endpoint type. Fixtures are captured
//! from the live backend (P0), so a green run proves the type mapping matches
//! the real API contract.

use serde::Deserialize;
use ui::api::{
    Alert, ApiKey, AssistantChatResponse, AuditCompleteness, AuditGap, BlockedTransfer, CaseItem,
    CaseSummary, ControlEffectiveness, DashboardStats, DataIntegrityReport, DiagnosticLog,
    FeatureConfig, ModelRegistryItem, NotificationEvent, OrganizationsResponse, PipelineSummary,
    PolicyRule, ReportingSummary, SloMetrics, Wallet,
};

fn fixture(name: &str) -> serde_json::Value {
    let path = format!("../fixtures/{name}.json");
    let text =
        std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("missing fixture {path}: {e}"));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("fixture {path} is not valid JSON: {e}"))
}

fn unwrap<T: serde::de::DeserializeOwned>(name: &str) -> T {
    let value = fixture(name);
    ui::api::unwrap_payload(&value).unwrap_or_else(|| panic!("{name}: unwrap_payload failed"))
}

#[derive(Debug, Deserialize)]
struct AlertsEnvelope {
    alerts: Vec<Alert>,
    #[serde(default)]
    statistics: serde_json::Value,
}

#[derive(Debug, Deserialize)]
struct BlockedTransfersEnvelope {
    blocked_transfers: Vec<BlockedTransfer>,
    #[serde(default)]
    statistics: serde_json::Value,
}

#[derive(Debug, Deserialize)]
struct WalletsEnvelope {
    wallets: Vec<Wallet>,
}

#[derive(Debug, Deserialize)]
struct CasesEnvelope {
    #[serde(default)]
    count: Option<i64>,
    cases: Vec<CaseItem>,
}

#[derive(Debug, Deserialize)]
struct ItemsEnvelope<T> {
    #[serde(default)]
    count: Option<i64>,
    items: Vec<T>,
}

#[derive(Debug, Deserialize)]
struct NotificationsEnvelope {
    #[serde(default)]
    count: Option<i64>,
    items: Vec<NotificationEvent>,
}

#[derive(Debug, Deserialize)]
struct DiagnosticsEnvelope {
    #[serde(default)]
    count: Option<i64>,
    logs: Vec<DiagnosticLog>,
}

#[derive(Debug, Deserialize)]
struct FlowEnvelope {
    flow_data: Vec<ui::api::FlowDataPoint>,
}

// ---------------------------------------------------------------------------
// statistics_dashboard → DashboardStats (raw, no envelope)
// ---------------------------------------------------------------------------
#[test]
fn statistics_dashboard_maps_to_dashboard_stats() {
    let stats: DashboardStats = unwrap("statistics_dashboard");
    assert_eq!(stats.money_laundering.wallet_count, 865);
    assert_eq!(stats.manipulation.wallet_count, 1050);
    assert_eq!(stats.scam.wallet_count, 585);
    assert_eq!(stats.money_laundering.icon, "Droplets");
    assert_eq!(stats.overview.total_wallets, 10002);
    assert_eq!(stats.overview.total_alerts, 1);
    assert_eq!(stats.overview.total_blocked, 15);
}

// ---------------------------------------------------------------------------
// alerts_recent → { alerts: [Alert] }
// ---------------------------------------------------------------------------
#[test]
fn alerts_recent_maps_to_alerts() {
    let env: AlertsEnvelope = unwrap("alerts_recent");
    assert_eq!(env.alerts.len(), 1);
    let alert = &env.alerts[0];
    assert_eq!(alert.alert_id, "ee8ccf28-409f-438c-9698-412cf92bb744");
    assert_eq!(
        alert.wallet_address,
        "0x4242424242424242424242424242424242424242"
    );
    assert_eq!(alert.severity, "HIGH");
    // Fixture carries a nullable risk_score — must deserialize as None, not fail.
    assert_eq!(alert.risk_score, None);
    assert_eq!(alert.alert_type, "BLOCKED_TRANSFER");
    assert_eq!(
        alert.context.get("reason").and_then(|v| v.as_str()),
        Some("Receiver blocked (blacklisted)")
    );
    assert!(!alert.acknowledged);
}

// ---------------------------------------------------------------------------
// blocked_transfers → { blocked_transfers: [BlockedTransfer] }
// ---------------------------------------------------------------------------
#[test]
fn blocked_transfers_maps_to_blocked_transfers() {
    let env: BlockedTransfersEnvelope = unwrap("blocked_transfers");
    assert!(!env.blocked_transfers.is_empty());
    let first = &env.blocked_transfers[0];
    assert_eq!(
        first.sender_address,
        "0x1111111111111111111111111111111111111111"
    );
    assert_eq!(first.amount_eth, 1.0);
    assert_eq!(first.risk_score, 100.0);
    assert_eq!(first.block_reason, "high_risk_receiver");
}

// ---------------------------------------------------------------------------
// wallets → { wallets: [Wallet] }
// ---------------------------------------------------------------------------
#[test]
fn wallets_maps_to_wallets() {
    let env: WalletsEnvelope = unwrap("wallets");
    assert!(!env.wallets.is_empty());
    let first = &env.wallets[0];
    assert_eq!(first.address, "0xb9bbf1ff14805ae3b393736c21c528f0");
    assert_eq!(first.label.as_deref(), Some("Mixer Gateway #114"));
    assert_eq!(first.account_status, "frozen");
    assert_eq!(first.risk_score, 99.9);
    assert_eq!(first.risk_category.as_deref(), Some("sanctioned"));
    // Nullable timestamps must land as None.
    assert_eq!(first.first_seen_at, None);
    assert_eq!(first.notes, None);
}

// ---------------------------------------------------------------------------
// cases → { cases: [CaseItem] }
// ---------------------------------------------------------------------------
#[test]
fn cases_maps_to_case_items() {
    let env: CasesEnvelope = unwrap("cases");
    assert_eq!(env.count, Some(12));
    assert_eq!(env.cases.len(), 12);
    let first = &env.cases[0];
    assert_eq!(first.status, "PENDING");
    assert_eq!(first.risk_score, Some(0.98));
    assert!(first.is_flagged);
    assert_eq!(first.flag_reason.as_deref(), Some("mixer_direct_hop"));
    assert_eq!(first.assigned_to, None);
}

// ---------------------------------------------------------------------------
// policy_rules → { items: [PolicyRule] }
// ---------------------------------------------------------------------------
#[test]
fn policy_rules_maps_to_policy_rules() {
    let env: ItemsEnvelope<PolicyRule> = unwrap("policy_rules");
    assert_eq!(env.count, Some(8));
    assert_eq!(env.items.len(), 8);
    assert_eq!(env.items[0].rule_name, "AML-001");
    assert!(env.items[0].block_blacklisted);
    assert_eq!(env.items[0].min_risk_score, 80.0);
}

// ---------------------------------------------------------------------------
// organizations → { items: [Organization] } (empty golden set)
// ---------------------------------------------------------------------------
#[test]
fn organizations_maps_to_organizations() {
    let env: OrganizationsResponse = unwrap("organizations");
    assert_eq!(env.count, 0);
    assert!(env.items.is_empty());
}

// ---------------------------------------------------------------------------
// api_keys → { items: [ApiKey] } (empty golden set)
// ---------------------------------------------------------------------------
#[test]
fn api_keys_maps_to_api_keys() {
    let env: ItemsEnvelope<ApiKey> = unwrap("api_keys");
    assert_eq!(env.count, Some(0_i64));
    assert!(env.items.is_empty());
}

// ---------------------------------------------------------------------------
// feature_store → { items: [FeatureConfig] }
// ---------------------------------------------------------------------------
#[test]
fn feature_store_maps_to_feature_configs() {
    let env: ItemsEnvelope<FeatureConfig> = unwrap("feature_store");
    assert_eq!(env.count, Some(6));
    assert_eq!(env.items.len(), 6);
    assert_eq!(env.items[0].feature_key, "inflow_outflow_ratio");
    assert!(env.items[0].enabled);
    assert_eq!(
        env.items[0].expression.as_deref(),
        Some("sum(outflow) / (sum(inflow) + 1e-6)")
    );
    assert_eq!(env.items[0].owner_user_id, None);
}

// ---------------------------------------------------------------------------
// model_registry → { items: [ModelRegistryItem] }
// ---------------------------------------------------------------------------
#[test]
fn model_registry_maps_to_model_registry_items() {
    let env: ItemsEnvelope<ModelRegistryItem> = unwrap("model_registry");
    assert_eq!(env.count, Some(3));
    assert_eq!(env.items.len(), 3);
    assert_eq!(env.items[0].model_name, "Hybrid-ML-v2.0");
    assert_eq!(env.items[0].framework, "pkl");
    assert!(env.items[0].is_active);
    assert_eq!(env.items[0].promoted_by, None);
    assert_eq!(env.items[1].is_active, false);
}

// ---------------------------------------------------------------------------
// reporting_summary → envelope → ReportingSummary
// ---------------------------------------------------------------------------
#[test]
fn reporting_summary_maps_to_reporting_summary() {
    let summary: ReportingSummary = unwrap("reporting_summary");
    assert_eq!(summary.period.days, 30);
    assert_eq!(summary.kpis.alerts_total, 1);
    assert_eq!(summary.kpis.blocked_total, 15);
    assert_eq!(summary.kpis.blocked_value_eth, 15.0);
    assert_eq!(summary.kpis.policy_rules_active, 8);
    assert_eq!(summary.kpis.audit_events, 5);
    assert_eq!(
        summary.cases.get("PENDING").and_then(|v| v.as_i64()),
        Some(8)
    );
    assert_eq!(summary.cases.get("FRAUD").and_then(|v| v.as_i64()), Some(3));
}

// ---------------------------------------------------------------------------
// control_effectiveness → envelope → ControlEffectiveness
// ---------------------------------------------------------------------------
#[test]
fn control_effectiveness_maps_to_control_effectiveness() {
    let ctrl: ControlEffectiveness = unwrap("control_effectiveness");
    assert_eq!(ctrl.period_days, 30);
    assert_eq!(ctrl.inputs.actionable_alerts, 1);
    assert_eq!(ctrl.inputs.blocked_total, 15);
    assert_eq!(ctrl.metrics.block_rate_pct, 1500.0);
    assert_eq!(ctrl.metrics.decision_coverage, 3);
}

// ---------------------------------------------------------------------------
// audit_completeness → envelope → AuditCompleteness
// ---------------------------------------------------------------------------
#[test]
fn audit_completeness_maps_to_audit_completeness() {
    let audit: AuditCompleteness = unwrap("audit_completeness");
    assert_eq!(audit.period_days, 30);
    assert_eq!(audit.required_actions, 7);
    assert_eq!(audit.present_actions, 0);
    assert_eq!(audit.completeness_pct, 0.0);
    assert_eq!(audit.checks.len(), 7);
    assert_eq!(audit.checks[0].action_type, "CASE_ASSIGN");
    assert!(!audit.checks[0].present);
}

// ---------------------------------------------------------------------------
// audit_gaps → envelope → AuditGap
// ---------------------------------------------------------------------------
#[test]
fn audit_gaps_maps_to_audit_gaps() {
    let gaps: AuditGap = unwrap("audit_gaps");
    assert_eq!(gaps.period_days, 30);
    assert_eq!(gaps.missing_count, 7);
    assert_eq!(gaps.missing_actions.len(), 7);
    assert_eq!(gaps.missing_actions[0].action_type, "CASE_ASSIGN");
    assert_eq!(gaps.missing_actions[0].owner_role, "security_analyst");
}

// ---------------------------------------------------------------------------
// diagnostics_logs → envelope → { logs: [DiagnosticLog] }
// ---------------------------------------------------------------------------
#[test]
fn diagnostics_logs_maps_to_logs() {
    let env: DiagnosticsEnvelope = unwrap("diagnostics_logs");
    assert_eq!(env.count, Some(20));
    assert_eq!(env.logs.len(), 20);
    let first = &env.logs[0];
    assert_eq!(first.id, "09ac96d3-2b16-4c2b-8b97-b7aa12b5bbb0");
    assert_eq!(first.log_type, "api_call");
    assert_eq!(first.r#type.as_deref(), Some("api_call"));
    assert_eq!(first.status_code, Some(200));
    assert_eq!(
        first.endpoint.as_deref(),
        Some("/ops/compliance/policy-rules")
    );
}

// ---------------------------------------------------------------------------
// data_integrity → raw DataIntegrityReport (no envelope, no data key)
// ---------------------------------------------------------------------------
#[test]
fn data_integrity_maps_to_data_integrity_report() {
    let report: DataIntegrityReport = unwrap("data_integrity");
    assert!(!report.overall_ok);
    assert_eq!(
        report.counts.get("feature_store").and_then(|v| v.as_i64()),
        Some(6)
    );
    assert_eq!(
        report
            .counts
            .get("diagnostic_events")
            .and_then(|v| v.as_i64()),
        Some(1669)
    );
    assert_eq!(report.checks.len(), 8);
    assert_eq!(report.checks[3].key, "node_endpoints");
    assert!(!report.checks[3].ok);
    assert_eq!(report.missing_controls.len(), 3);
    assert_eq!(report.missing_controls[0].severity, "medium");
}

// ---------------------------------------------------------------------------
// slo_metrics → envelope → SloMetrics
// ---------------------------------------------------------------------------
#[test]
fn slo_metrics_maps_to_slo_metrics() {
    let slo: SloMetrics = unwrap("slo_metrics");
    assert_eq!(slo.period_days, 14);
    assert_eq!(slo.endpoint_health.total, 1);
    assert_eq!(slo.endpoint_health.availability_pct, 100.0);
    assert_eq!(slo.latency_slo.ingest_target_ms, 500.0);
    assert_eq!(slo.latency_slo.decode_target_ms, 200.0);
    assert_eq!(slo.latency_slo.sample_points, 0);
}

// ---------------------------------------------------------------------------
// pipeline_summary → raw PipelineSummary
// ---------------------------------------------------------------------------
#[test]
fn pipeline_summary_maps_to_pipeline_summary() {
    let summary: PipelineSummary = unwrap("pipeline_summary");
    assert_eq!(summary.total_points, 0);
    assert_eq!(summary.avg_throughput_tps, None);
    assert_eq!(summary.avg_ingestion_latency_ms, None);
    assert_eq!(summary.avg_decode_latency_ms, None);
    assert_eq!(summary.last_block_number, None);
}

// ---------------------------------------------------------------------------
// notifications → envelope → { items: [NotificationEvent] }
// ---------------------------------------------------------------------------
#[test]
fn notifications_maps_to_notification_events() {
    let env: NotificationsEnvelope = unwrap("notifications");
    assert_eq!(env.count, Some(0_i64));
    assert!(env.items.is_empty());
}

// ---------------------------------------------------------------------------
// alerts_summary → envelope → AlertsSummary
// ---------------------------------------------------------------------------
#[test]
fn alerts_summary_maps_to_alerts_summary() {
    use ui::api::AlertsSummary;
    let summary: AlertsSummary = unwrap("alerts_summary");
    assert_eq!(summary.today, 0);
    assert_eq!(summary.critical, 0);
    assert_eq!(summary.high, 1);
    assert_eq!(summary.medium, 0);
    assert_eq!(summary.low, 0);
}

// ---------------------------------------------------------------------------
// case_summary → envelope → CaseSummary
// ---------------------------------------------------------------------------
#[test]
fn case_summary_maps_to_case_summary() {
    let summary: CaseSummary = unwrap("case_summary");
    assert_eq!(summary.unassigned, 12);
    assert_eq!(summary.high_risk_unassigned, 12);
    assert_eq!(
        summary.totals.get("PENDING").and_then(|v| v.as_i64()),
        Some(8)
    );
    assert_eq!(
        summary.totals.get("VERIFIED").and_then(|v| v.as_i64()),
        Some(1)
    );
    assert_eq!(
        summary.totals.get("FRAUD").and_then(|v| v.as_i64()),
        Some(3)
    );
}

// ---------------------------------------------------------------------------
// statistics_flow → { flow_data: [...] }
// ---------------------------------------------------------------------------
#[test]
fn statistics_flow_maps_to_flow_data() {
    let env: FlowEnvelope = unwrap("statistics_flow");
    assert!(env.flow_data.is_empty());
}

// ---------------------------------------------------------------------------
// unwrap_payload semantics (dashboard-utils unit expectations)
// ---------------------------------------------------------------------------
#[test]
fn unwrap_payload_extracts_data_when_present() {
    let payload = serde_json::json!({ "data": { "id": 1 }, "status": "success" });
    let parsed: serde_json::Value = ui::api::unwrap_payload(&payload).expect("unwrap");
    assert_eq!(parsed["id"], 1);
}

#[test]
fn unwrap_payload_passthrough_without_data_key() {
    let payload = serde_json::Value::String("hello".to_string());
    let parsed: String = ui::api::unwrap_payload(&payload).expect("unwrap");
    assert_eq!(parsed, "hello");
}

// ---------------------------------------------------------------------------
// extract_error_message precedence: error → detail → message → data.*
// ---------------------------------------------------------------------------
#[test]
fn extract_error_message_reads_error_first() {
    let v = serde_json::json!({ "error": "err-msg", "detail": "det-msg", "message": "msg-msg" });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "err-msg");
}

#[test]
fn extract_error_message_falls_through_to_detail_then_message() {
    let v = serde_json::json!({ "detail": "det-msg" });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "det-msg");
    let v = serde_json::json!({ "message": "msg-msg" });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "msg-msg");
}

#[test]
fn extract_error_message_reads_nested_data() {
    let v = serde_json::json!({ "data": { "error": "nested-err" } });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "nested-err");
    let v = serde_json::json!({ "data": { "message": "nested-msg" } });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "nested-msg");
}

#[test]
fn extract_error_message_ignores_non_string_fields() {
    // Objects are not strings — skip to the next candidate (detail).
    let v = serde_json::json!({ "error": { "code": 1 }, "detail": "det-msg" });
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "det-msg");
    // Non-object payload → fallback.
    let v = serde_json::Value::Null;
    assert_eq!(ui::api::extract_error_message(&v, "fallback"), "fallback");
}

// ---------------------------------------------------------------------------
// assistant_chat → partial AssistantChatResponse
//
// The backend sends `knowledge_sources` as bare id strings and names the wallet
// block `wallet`, not `wallet_focus`. Both used to fail the whole deserialize,
// which the UI reported as "could not reach the assistant" on a 200 response.
// ---------------------------------------------------------------------------
#[test]
fn assistant_chat_accepts_the_backend_payload_shape() {
    let payload: AssistantChatResponse = unwrap("assistant_chat");
    assert!(payload.answer.len() > 10);
    assert_eq!(payload.context.role, "operator");
    assert_eq!(payload.model_enabled, false);
    // Bare-string knowledge sources must parse, not poison the response.
    assert_eq!(payload.knowledge_sources.len(), 1);
    assert_eq!(
        payload.knowledge_sources[0].label(),
        "rule_based_vietnamese"
    );
    // `context.wallet` is aliased onto `wallet_focus`.
    assert!(payload.context.wallet_focus.is_none());
    assert!(!payload.context.top_risky_wallets.is_empty());
    assert!(payload.context.top_risky_wallets[0].risk_score > 0.0);
}

#[test]
fn assistant_chat_accepts_a_scored_knowledge_source() {
    // The other shape: a scored object. Both must parse into the same enum.
    let parsed: ui::api::KnowledgeSource = serde_json::from_value(serde_json::json!({
        "source": "ofac",
        "heading": "SDN list",
        "score": 0.82
    }))
    .expect("scored source");
    assert_eq!(parsed.label(), "ofac");
}

// ---------------------------------------------------------------------------
// Regression guards for the consolidated host panes.
// ---------------------------------------------------------------------------

#[test]
fn reporting_tab_exposes_case_outcomes_and_audit_gaps() {
    // The Reporting tab used to render three KPI tiles over an empty zone. The
    // backend already returns case outcomes and missing audit actions, so the
    // pane must have both payloads available.
    let summary: ui::api::ReportingSummary = unwrap("reporting_summary");
    assert!(!summary.cases.is_empty(), "case outcome buckets missing");

    let gaps: ui::api::AuditGap = unwrap("audit_gaps");
    assert!(gaps.missing_count >= 0);
    assert_eq!(gaps.missing_count as usize, gaps.missing_actions.len());
    assert!(gaps
        .missing_actions
        .iter()
        .all(|gap| !gap.recommended_next_step.is_empty()));
}

#[test]
fn alert_rows_do_not_fake_a_risk_score() {
    // Blocked-transfer alerts carry `risk_score: null`. Rendering that as 0
    // both invented a number and painted a HIGH alert with the "low" colour.
    let envelope: AlertsEnvelope = unwrap("alerts_recent");
    assert!(!envelope.alerts.is_empty());
    assert_eq!(envelope.alerts[0].risk_score, None);
    assert_eq!(
        ui::format::severity_pill_variant(&envelope.alerts[0].severity),
        "high"
    );
}
