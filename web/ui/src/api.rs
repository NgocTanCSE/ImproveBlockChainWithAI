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

//! API client + types — 1:1 port of `frontend/src/lib/api.ts`.
//!
//! Same-origin `/api` base (cookies travel automatically). Envelope helper
//! `unwrap_payload` unwraps `{data, ...}` when present; everything else is
//! deserialized as-is. Optional/nullable TS fields become `Option<T>` with
//! `#[serde(default)]`; no invented defaults.

use gloo_timers::callback::Timeout;
use gloo_timers::future::TimeoutFuture;
use js_sys::JSON;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::rc::Rc;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;
use web_sys::{window, AbortController, RequestInit};

pub const API_BASE: &str = "/api";

const DEFAULT_TIMEOUT_MS: u32 = 30_000;
/// Lab runs seed and scan a bounded universe; 30s is not enough and a timeout
/// would abort a run that is still making progress on the server.
const LONG_RUN_TIMEOUT_MS: u32 = 180_000;
/// Only idempotent requests retry. A retried POST can duplicate a mutation —
/// the Lab load test used to run twice and report 502 on the second copy.
const MAX_RETRIES_GET: u32 = 1;
const RETRY_DELAY_MS: u32 = 500;

fn timeout_for(path: &str) -> u32 {
    if path.contains("/ops/lab/") {
        LONG_RUN_TIMEOUT_MS
    } else {
        DEFAULT_TIMEOUT_MS
    }
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

/// GET helper: same-origin, credentialed, retries once on 5xx/network errors.
/// Reads are idempotent, so a retry cannot duplicate a side effect.
pub async fn fetch_api(path: &str, opts: RequestInit) -> Result<web_sys::Response, String> {
    fetch_with_retry(path, &opts, MAX_RETRIES_GET).await
}

/// Mutation helper for POST/PUT/PATCH/DELETE: one attempt, never retried.
/// A retried POST can run a Lab load test twice or create the same wallet
/// twice, which the caller cannot undo.
pub async fn fetch_api_mutate(path: &str, opts: RequestInit) -> Result<web_sys::Response, String> {
    fetch_with_retry(path, &opts, 0).await
}

async fn fetch_with_timeout(
    path: &str,
    opts: &RequestInit,
    timeout_ms: u32,
) -> Result<web_sys::Response, String> {
    let controller =
        AbortController::new().map_err(|e| format!("AbortController failed: {e:?}"))?;
    let signal = controller.signal();
    let init = opts.clone();
    init.set_signal(Some(&signal));
    let controller_rc = Rc::new(controller);
    let controller_for_timer = Rc::clone(&controller_rc);
    // Dropped when the fetch settles — RAII cancel, mirrors clearTimeout.
    let timer = Timeout::new(timeout_ms, move || {
        let _ = controller_for_timer.abort();
    });
    let window = window().ok_or_else(|| "no browser window".to_string())?;
    let promise = window.fetch_with_str_and_init(path, &init);
    let result = JsFuture::from(promise).await;
    drop(timer);
    match result {
        Ok(val) => val
            .dyn_into::<web_sys::Response>()
            .map_err(|_| "fetch resolved to a non-Response value".to_string()),
        Err(err) => Err(format!("fetch rejected: {err:?}")),
    }
}

async fn fetch_with_retry(
    path: &str,
    opts: &RequestInit,
    retries: u32,
) -> Result<web_sys::Response, String> {
    let mut last_error: Option<String> = None;
    let mut attempt: u32 = 0;
    loop {
        match fetch_with_timeout(path, opts, timeout_for(path)).await {
            Ok(response) => {
                let status = response.status();
                // 2xx, and 4xx is final (client error — retrying is pointless).
                if response.ok() || (status >= 400 && status < 500) {
                    return Ok(response);
                }
            }
            Err(err) => last_error = Some(err),
        }
        if attempt < retries {
            // Back-off mirrors the TS: RETRY_DELAY_MS * (attempt + 1).
            TimeoutFuture::new(RETRY_DELAY_MS * (attempt + 1)).await;
            attempt += 1;
            continue;
        }
        return Err(last_error.unwrap_or_else(|| "Request failed after retries".to_string()));
    }
}

fn json_headers() -> Result<web_sys::Headers, String> {
    let headers = web_sys::Headers::new().map_err(|e| format!("Headers failed: {e:?}"))?;
    headers
        .append("Content-Type", "application/json")
        .map_err(|e| format!("headers.append failed: {e:?}"))?;
    Ok(headers)
}

/// Parse `res.json()`. FastAPI/typical JSON bodies only.
async fn response_json(res: &web_sys::Response) -> Result<serde_json::Value, String> {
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

/// `res.json().catch(() => null)` — best-effort body for error paths.
async fn try_response_json(res: &web_sys::Response) -> Option<serde_json::Value> {
    response_json(res).await.ok()
}

// ---------------------------------------------------------------------------
// Envelope helpers
// ---------------------------------------------------------------------------

/// Unwrap `{data: T}` when a `data` key exists; otherwise deserialize the
/// whole payload (ports `unwrapApiResponse` / dashboard-utils `unwrapPayload`).
pub fn unwrap_payload<T: DeserializeOwned>(v: &serde_json::Value) -> Option<T> {
    match v.get("data") {
        Some(data) => serde_json::from_value(data.clone()).ok(),
        None => serde_json::from_value(v.clone()).ok(),
    }
}

/// GET a JSON endpoint and unwrap `{data}` when present; `fallback` is used on
/// network errors, non-2xx responses, or malformed payloads (ports `fetchJson`).
pub async fn fetch_json<T: DeserializeOwned>(path: &str, fallback: T) -> T {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(path, init).await {
        Ok(response) if response.ok() => match try_response_json(&response).await {
            Some(value) => unwrap_payload::<T>(&value).unwrap_or(fallback),
            None => fallback,
        },
        _ => fallback,
    }
}

/// Send a JSON request and unwrap `{data}`; returns the error detail on non-2xx.
pub async fn send_json<T: DeserializeOwned>(
    method: &str,
    path: &str,
    body: Option<serde_json::Value>,
) -> Result<T, String> {
    let init = json_init(method, body)?;
    // Mutations never retry — a duplicate POST is a duplicate side effect.
    let res = fetch_api_mutate(path, init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Request failed ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<T>(&payload).ok_or_else(|| "invalid response payload".to_string())
}

/// POST JSON and unwrap `{data}`; returns the error detail on non-2xx.
pub async fn post_json<T: DeserializeOwned>(
    path: &str,
    body: serde_json::Value,
) -> Result<T, String> {
    send_json("POST", path, Some(body)).await
}

/// Build a JSON `RequestInit` for POST/PUT/PATCH/DELETE.
pub fn json_init(method: &str, body: Option<serde_json::Value>) -> Result<RequestInit, String> {
    let init = RequestInit::new();
    init.set_method(method);
    init.set_headers_headers(&json_headers()?);
    if let Some(body) = body {
        init.set_body_opt_str(Some(&body.to_string()));
    }
    Ok(init)
}

/// Read `error` → `detail` → `message` → `data.error` → `data.message`.
pub fn extract_error_message(v: &serde_json::Value, fallback: &str) -> String {
    let obj = match v.as_object() {
        Some(obj) => obj,
        None => return fallback.to_string(),
    };
    if let Some(e) = obj.get("error").and_then(|x| x.as_str()) {
        return e.to_string();
    }
    if let Some(d) = obj.get("detail").and_then(|x| x.as_str()) {
        return d.to_string();
    }
    if let Some(m) = obj.get("message").and_then(|x| x.as_str()) {
        return m.to_string();
    }
    if let Some(data) = obj.get("data").and_then(|x| x.as_object()) {
        if let Some(e) = data.get("error").and_then(|x| x.as_str()) {
            return e.to_string();
        }
        if let Some(m) = data.get("message").and_then(|x| x.as_str()) {
            return m.to_string();
        }
    }
    fallback.to_string()
}

// ---------------------------------------------------------------------------
// Types — serde ports of the TS interfaces (api.ts + dashboard-utils.tsx).
// Field names keep the snake_case API spelling.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardStats {
    pub money_laundering: ThreatCategory,
    pub manipulation: ThreatCategory,
    pub scam: ThreatCategory,
    pub overview: DashboardOverview,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreatCategory {
    pub wallet_count: i64,
    pub alert_count: i64,
    pub icon: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardOverview {
    pub total_wallets: i64,
    pub total_alerts: i64,
    pub critical_alerts: i64,
    pub alerts_today: i64,
    pub total_blocked: i64,
    #[serde(default)]
    pub total_transactions: i64,
    #[serde(default)]
    pub total_clusters: i64,
    #[serde(default)]
    pub scan_latency_p95_ms: f64,
    #[serde(default)]
    pub risk_critical: i64,
    #[serde(default)]
    pub risk_high: i64,
    #[serde(default)]
    pub risk_medium: i64,
    #[serde(default)]
    pub risk_low: i64,
}

/// `DEFAULT_DASHBOARD_STATS` from the TS — the fallback returned on any error.
pub fn default_dashboard_stats() -> DashboardStats {
    DashboardStats {
        money_laundering: ThreatCategory {
            wallet_count: 0,
            alert_count: 0,
            icon: "shield".to_string(),
            color: "blue".to_string(),
        },
        manipulation: ThreatCategory {
            wallet_count: 0,
            alert_count: 0,
            icon: "activity".to_string(),
            color: "amber".to_string(),
        },
        scam: ThreatCategory {
            wallet_count: 0,
            alert_count: 0,
            icon: "alert-triangle".to_string(),
            color: "red".to_string(),
        },
        overview: DashboardOverview {
            total_wallets: 0,
            total_alerts: 0,
            critical_alerts: 0,
            alerts_today: 0,
            total_blocked: 0,
            total_transactions: 0,
            total_clusters: 0,
            scan_latency_p95_ms: 0.0,
            risk_critical: 0,
            risk_high: 0,
            risk_medium: 0,
            risk_low: 0,
        },
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ClusterItem {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub size: i64,
    #[serde(default)]
    pub members: Vec<String>,
    #[serde(default)]
    pub max_risk: f64,
    #[serde(default)]
    pub blacklisted_count: i64,
    #[serde(default)]
    pub total_value_eth: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ClustersEnvelope {
    #[serde(default)]
    pub count: i64,
    #[serde(default)]
    pub clusters: Vec<ClusterItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Wallet {
    pub id: String,
    pub address: String,
    #[serde(default)]
    pub label: Option<String>,
    pub entity_type: String,
    pub account_status: String,
    pub risk_score: f64,
    #[serde(default)]
    pub risk_category: Option<String>,
    pub total_transactions: i64,
    #[serde(default)]
    pub first_seen_at: Option<String>,
    #[serde(default)]
    pub last_activity_at: Option<String>,
    #[serde(default)]
    pub flagged_at: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub ai_insight: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum WalletConnectionDirection {
    #[serde(rename = "incoming")]
    Incoming,
    #[serde(rename = "outgoing")]
    Outgoing,
    #[serde(rename = "both")]
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletConnection {
    pub address: String,
    pub direction: WalletConnectionDirection,
    pub tx_count: i64,
    pub total_value_eth: f64,
    #[serde(default)]
    pub in_tx_count: Option<i64>,
    #[serde(default)]
    pub out_tx_count: Option<i64>,
    #[serde(default)]
    pub in_value_eth: Option<f64>,
    #[serde(default)]
    pub out_value_eth: Option<f64>,
    #[serde(default)]
    pub label: Option<String>,
    pub entity_type: String,
    pub risk_score: f64,
    pub account_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletConnectionsResponse {
    pub wallet: WalletConnectionWallet,
    pub connections: Vec<WalletConnection>,
    pub total_connections: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletConnectionWallet {
    pub address: String,
    #[serde(default)]
    pub label: Option<String>,
    pub risk_score: f64,
    pub entity_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Alert {
    pub alert_id: String,
    pub wallet_address: String,
    pub alert_type: String,
    pub severity: String,
    pub message: String,
    #[serde(default)]
    pub risk_score: Option<f64>,
    #[serde(default)]
    pub context: serde_json::Map<String, serde_json::Value>,
    pub detected_at: String,
    pub acknowledged: bool,
    #[serde(default)]
    pub acknowledged_at: Option<String>,
    #[serde(default)]
    pub acknowledged_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedTransfer {
    pub id: String,
    pub sender_address: String,
    pub receiver_address: String,
    pub amount_eth: f64,
    pub risk_score: f64,
    pub block_reason: String,
    pub user_warning_count: i64,
    pub blocked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletBalance {
    pub address: String,
    pub balance_wei: i64,
    pub balance_eth: f64,
    pub risk_score: f64,
    pub total_transactions: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transaction {
    pub tx_hash: String,
    pub from_address: String,
    pub to_address: String,
    pub value_wei: String,
    pub block_number: i64,
    pub timestamp: String,
    pub gas_price: String,
    pub gas_used: i64,
    pub status: i64,
    pub is_flagged: bool,
    #[serde(default)]
    pub flag_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferStatus {
    Success,
    Warning,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferResponse {
    pub status: TransferStatus,
    #[serde(default)]
    pub requires_confirmation: Option<bool>,
    #[serde(default)]
    pub receiver_risk: Option<f64>,
    #[serde(default)]
    pub current_warnings: Option<i64>,
    #[serde(default)]
    pub max_warnings: Option<i64>,
    pub message: String,
    #[serde(default)]
    pub warning_text: Option<String>,
    #[serde(default)]
    pub tx_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowStats {
    pub date: String,
    pub inflow: f64,
    pub outflow: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowDataPoint {
    pub date: String,
    #[serde(default)]
    pub inflow_eth: Option<f64>,
    #[serde(default)]
    pub outflow_eth: Option<f64>,
    #[serde(default)]
    pub inflow: Option<f64>,
    #[serde(default)]
    pub outflow: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantChatResponse {
    pub answer: String,
    pub context: AssistantChatContext,
    pub sources: Vec<String>,
    pub knowledge_sources: Vec<KnowledgeSource>,
    pub model_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantChatContext {
    pub role: String,
    #[serde(default)]
    pub screen_scope: Option<String>,
    pub overview: DashboardOverview,
    #[serde(default)]
    pub top_risky_wallets: Vec<RiskyWalletSummary>,
    // The backend names this `wallet`; older builds of this type used
    // `wallet_focus`. Accepting both keeps the assistant working across either.
    #[serde(default, alias = "wallet")]
    pub wallet_focus: Option<WalletFocusSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiskyWalletSummary {
    pub address: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub risk_score: f64,
    // Not part of the assistant payload; the summary only carries score+level.
    #[serde(default)]
    pub account_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletFocusSummary {
    pub address: String,
    #[serde(default)]
    pub exists: bool,
    #[serde(default)]
    pub risk_score: f64,
    #[serde(default)]
    pub account_status: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub transaction_count: i64,
    #[serde(default)]
    pub alert_count: i64,
}

/// The assistant reports knowledge sources in two shapes: a bare id string
/// (`"rule_based_vietnamese"`) or a scored object. Both must parse — before this
/// the whole response failed to deserialize and the UI always showed a generic
/// "could not reach the assistant" error on a perfectly good 200.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum KnowledgeSource {
    Id(String),
    Scored {
        source: String,
        #[serde(default)]
        heading: Option<String>,
        #[serde(default)]
        score: Option<f64>,
    },
}

impl KnowledgeSource {
    /// Display label regardless of which shape arrived.
    pub fn label(&self) -> &str {
        match self {
            KnowledgeSource::Id(id) => id,
            KnowledgeSource::Scored { source, .. } => source,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletStats {
    pub address: String,
    pub eth_sent: f64,
    pub eth_received: f64,
    pub eth_balance: f64,
    #[serde(default)]
    pub net_flow_eth: Option<f64>,
    pub sent_count: i64,
    pub received_count: i64,
    pub total_transactions: i64,
    #[serde(default)]
    pub account_status: String,
    pub wallet_info: Option<WalletInfoSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletInfoSummary {
    #[serde(default)]
    pub label: Option<String>,
    pub entity_type: String,
    pub risk_score: f64,
    #[serde(default)]
    pub account_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum WalletTransactionDirection {
    #[serde(rename = "sent")]
    Sent,
    #[serde(rename = "received")]
    Received,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletTransaction {
    pub tx_hash: String,
    pub direction: WalletTransactionDirection,
    pub counterparty: String,
    #[serde(default)]
    pub counterparty_label: Option<String>,
    pub counterparty_risk: f64,
    pub value_eth: f64,
    pub block_number: i64,
    #[serde(default)]
    pub timestamp: Option<String>,
    pub is_flagged: bool,
    #[serde(default)]
    pub flag_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserHistory {
    pub blocked_transfers: Vec<BlockedTransfer>,
    pub successful_transactions: Vec<UserTransaction>,
    pub warnings: Vec<UserWarning>,
    #[serde(default)]
    pub summary: Option<UserHistorySummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserHistorySummary {
    pub total_transactions: i64,
    pub total_blocked: i64,
    pub total_warnings: i64,
    pub warning_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserTransaction {
    #[serde(default)]
    pub id: Option<String>,
    pub tx_hash: String,
    pub from_address: String,
    pub to_address: String,
    #[serde(default)]
    pub value_eth: Option<f64>,
    #[serde(default)]
    pub value_wei: Option<String>,
    #[serde(default)]
    pub timestamp: Option<String>,
    #[serde(default)]
    pub status: Option<i64>,
    #[serde(default)]
    pub is_flagged: Option<bool>,
    #[serde(default)]
    pub flag_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserWarning {
    pub id: String,
    pub wallet_address: String,
    pub target_address: String,
    pub warning_type: String,
    pub risk_score: f64,
    pub user_action: String,
    pub warning_number: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestUser {
    pub id: String,
    pub username: String,
    pub email: String,
    pub role: TestUserRole,
    pub wallet_address: String,
    pub warning_count: i64,
    pub is_active: bool,
    pub status: TestUserStatus,
    #[allow(non_snake_case)]
    pub lastAction: String,
    #[allow(non_snake_case)]
    pub riskLevel: TestUserRiskLevel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TestUserRole {
    User,
    Analyst,
    Admin,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TestUserStatus {
    Active,
    Idle,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TestUserRiskLevel {
    Low,
    Medium,
    High,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Organization {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub contact_email: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    pub is_active: bool,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub users: Option<i64>,
    #[serde(default)]
    pub api_calls: Option<String>,
}

/// API-key item — shape returned by `GET /ops/system/api-keys` (see backend).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiKey {
    pub id: String,
    pub name: String,
    pub key: String,
    pub created: String,
    pub usage: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StressAction {
    Start,
    Stop,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StressCaseMix {
    Mixed,
    Threats,
    Normal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StressCommand {
    pub action: StressAction,
    #[serde(default)]
    pub rate: Option<f64>,
    #[serde(default)]
    pub case_mix: Option<StressCaseMix>,
    #[serde(default)]
    pub duration: Option<i64>,
    #[serde(default)]
    pub seed: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StressStatus {
    pub running: bool,
    pub rate: f64,
    pub case_mix: String,
    pub injected: i64,
    pub detected: i64,
    pub blocked: i64,
    pub accuracy: f64,
    pub true_positives: i64,
    pub false_positives: i64,
    pub uptime_s: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StressEvent {
    pub tx_hash: String,
    pub from: String,
    pub to: String,
    pub value_eth: f64,
    pub case_type: String,
    pub case_label: String,
    pub is_threat: bool,
    pub risk_score: f64,
    pub risk_level: String,
    #[serde(default)]
    pub risk_categories: serde_json::Map<String, serde_json::Value>,
    pub detected: bool,
    pub is_tp: bool,
    pub is_fp: bool,
    pub blocked: bool,
    pub timestamp: String,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureConfig {
    pub id: String,
    pub feature_key: String,
    pub enabled: bool,
    #[serde(default)]
    pub expression: Option<String>,
    #[serde(default)]
    pub owner_user_id: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRegistryItem {
    pub id: String,
    pub model_name: String,
    pub version: String,
    pub artifact_uri: String,
    pub framework: String,
    pub is_active: bool,
    #[serde(default)]
    pub promoted_by: Option<String>,
    #[serde(default)]
    pub promoted_at: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

// ---------------------------------------------------------------------------
// Dashboard panel types (dashboard-utils.tsx interfaces).
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeEndpointItem {
    pub id: String,
    pub provider_name: String,
    pub chain: String,
    pub endpoint_url: String,
    pub protocol: String,
    pub priority: i64,
    pub is_active: bool,
    pub health_status: String,
    #[serde(default)]
    pub last_error: Option<String>,
    #[serde(default)]
    pub last_checked_at: Option<String>,
    #[serde(default)]
    pub latency_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineMetric {
    pub id: i64,
    pub chain: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub block_number: Option<i64>,
    #[serde(default)]
    pub throughput_tps: Option<f64>,
    #[serde(default)]
    pub ingestion_latency_ms: Option<f64>,
    #[serde(default)]
    pub decode_latency_ms: Option<f64>,
    #[serde(default)]
    pub inserted_at: Option<String>,
}

/// Summary shape returned by the pipeline summary endpoint (fixture-backed).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineSummary {
    pub total_points: i64,
    #[serde(default)]
    pub avg_throughput_tps: Option<f64>,
    #[serde(default)]
    pub avg_ingestion_latency_ms: Option<f64>,
    #[serde(default)]
    pub avg_decode_latency_ms: Option<f64>,
    #[serde(default)]
    pub last_block_number: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PolicyRule {
    pub id: String,
    pub rule_name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub min_risk_score: f64,
    pub block_blacklisted: bool,
    pub block_suspended: bool,
    pub notify_on_block: bool,
    pub priority: i64,
    pub is_active: bool,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationEvent {
    pub id: String,
    pub channel: String,
    pub recipient: String,
    pub severity: String,
    pub message: String,
    pub status: String,
    #[serde(default)]
    pub metadata: Option<serde_json::Value>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub sent_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseItem {
    pub tx_hash: String,
    pub from_address: String,
    pub to_address: String,
    pub value: String,
    #[serde(default)]
    pub risk_score: Option<f64>,
    pub status: String,
    #[serde(default)]
    pub assigned_to: Option<String>,
    pub is_flagged: bool,
    #[serde(default)]
    pub flag_reason: Option<String>,
    #[serde(default)]
    pub timestamp: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertsSummary {
    pub today: i64,
    pub critical: i64,
    pub high: i64,
    pub medium: i64,
    pub low: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseSummary {
    pub totals: serde_json::Map<String, serde_json::Value>,
    pub unassigned: i64,
    pub high_risk_unassigned: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportingSummary {
    pub period: ReportingPeriod,
    pub kpis: ReportingKpis,
    pub cases: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportingPeriod {
    pub days: i64,
    pub start: String,
    pub end: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportingKpis {
    pub alerts_total: i64,
    pub critical_alerts: i64,
    pub blocked_total: i64,
    pub blocked_value_eth: f64,
    pub policy_rules_active: i64,
    pub notifications_sent: i64,
    pub notifications_failed: i64,
    pub audit_events: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlEffectiveness {
    pub period_days: i64,
    pub inputs: ControlInputs,
    pub metrics: ControlMetrics,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlInputs {
    pub actionable_alerts: i64,
    pub blocked_total: i64,
    pub fraud_cases: i64,
    pub ignored_cases: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlMetrics {
    pub block_rate_pct: f64,
    pub fraud_precision_proxy_pct: f64,
    pub decision_coverage: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditCompleteness {
    pub period_days: i64,
    pub required_actions: i64,
    pub present_actions: i64,
    pub completeness_pct: f64,
    pub checks: Vec<AuditCompletenessCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditCompletenessCheck {
    pub action_type: String,
    pub count: i64,
    pub present: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditGap {
    pub period_days: i64,
    pub missing_count: i64,
    pub missing_actions: Vec<AuditGapAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditGapAction {
    pub action_type: String,
    pub owner_role: String,
    pub reason: String,
    pub recommended_next_step: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SloMetrics {
    pub period_days: i64,
    pub endpoint_health: EndpointHealth,
    pub latency_slo: LatencySlo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndpointHealth {
    pub total: i64,
    pub active: i64,
    pub healthy_active: i64,
    pub availability_pct: f64,
    pub error_budget_burn_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LatencySlo {
    pub ingest_target_ms: f64,
    pub decode_target_ms: f64,
    pub ingest_p95_ms: f64,
    pub decode_p95_ms: f64,
    pub ingest_breaches: i64,
    pub decode_breaches: i64,
    pub sample_points: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataIntegrityReport {
    pub overall_ok: bool,
    pub counts: serde_json::Map<String, serde_json::Value>,
    pub checks: Vec<IntegrityCheck>,
    pub missing_controls: Vec<MissingControl>,
    pub role_readiness: serde_json::Map<String, serde_json::Value>,
}

// ---------------------------------------------------------------------------
// Capability coverage — reported apart from data integrity on purpose.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapabilityCoverage {
    pub entity_attribution: EntityAttributionReport,
    pub sanctions_ingestion: SanctionsIngestionReport,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntityAttributionReport {
    pub total_wallets: i64,
    pub labeled_wallets: i64,
    pub unknown_wallets: i64,
    pub coverage_pct: f64,
    #[serde(default)]
    pub by_entity_type: Vec<EntityTypeCount>,
    pub source: CoverageSource,
    pub production_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntityTypeCount {
    pub entity_type: String,
    pub wallets: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverageSource {
    pub kind: String,
    #[serde(default)]
    pub licensed_source: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanctionsIngestionReport {
    pub total_entries: i64,
    pub active_entries: i64,
    pub fixture_entries: i64,
    #[serde(default)]
    pub sources: Vec<SanctionsSource>,
    pub feed: SanctionsFeed,
    pub production_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanctionsSource {
    pub source: String,
    pub category: String,
    pub entries: i64,
    #[serde(default)]
    pub latest_reported_at: Option<String>,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanctionsFeed {
    pub configured: bool,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub lists: Vec<String>,
    #[serde(default)]
    pub last_sync_at: Option<String>,
    #[serde(default)]
    pub freshness_hours: Option<f64>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngestionLagReport {
    pub chain: String,
    pub chain_reachable: bool,
    #[serde(default)]
    pub chain_error: Option<String>,
    #[serde(default)]
    pub chain_head_block: Option<i64>,
    #[serde(default)]
    pub chain_head_at: Option<String>,
    #[serde(default)]
    pub indexed_head_block: Option<i64>,
    #[serde(default)]
    pub indexed_head_at: Option<String>,
    #[serde(default)]
    pub checkpoint_block: Option<i64>,
    #[serde(default)]
    pub cursor_source: Option<String>,
    #[serde(default)]
    pub lag_blocks: Option<i64>,
    #[serde(default)]
    pub lag_seconds: Option<f64>,
    pub comparable: bool,
    #[serde(default)]
    pub note: Option<String>,
    pub processing: IngestionProcessing,
    pub verdict: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngestionProcessing {
    pub samples: i64,
    #[serde(default)]
    pub ingest_p50_ms: Option<f64>,
    #[serde(default)]
    pub ingest_p95_ms: Option<f64>,
    #[serde(default)]
    pub decode_p50_ms: Option<f64>,
    #[serde(default)]
    pub decode_p95_ms: Option<f64>,
    #[serde(default)]
    pub latest_sample_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntegrityCheck {
    pub key: String,
    pub ok: bool,
    pub required_min: i64,
    pub actual: i64,
    pub owner_role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MissingControl {
    pub key: String,
    pub owner_role: String,
    pub required_min: i64,
    pub actual: i64,
    pub severity: String,
    pub recommended_next_step: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticLog {
    pub id: String,
    pub timestamp: String,
    pub log_type: String,
    #[serde(default)]
    pub r#type: Option<String>,
    pub message: String,
    #[serde(default)]
    pub details: serde_json::Value,
    #[serde(default)]
    pub status_code: Option<i64>,
    #[serde(default)]
    pub endpoint: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub is_archived: Option<bool>,
    #[serde(default)]
    pub archived_at: Option<String>,
}

// ---------------------------------------------------------------------------
// Wallet Intelligence types.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletRiskSignal {
    pub detected: bool,
    pub confidence: f64,
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletMlPrediction {
    pub ml_score: f64,
    pub ml_confidence: f64,
    #[serde(default)]
    pub ml_probability: Option<f64>,
    #[serde(default)]
    pub ml_threshold: Option<f64>,
    pub ml_available: bool,
    #[serde(default)]
    pub ml_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletRiskBreakdown {
    pub money_laundering: WalletRiskSignal,
    pub wash_trading: WalletRiskSignal,
    pub scam: WalletRiskSignal,
    pub ml_prediction: WalletMlPrediction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletDeepScanCycle {
    #[serde(default)]
    pub r#type: Option<String>,
    #[serde(default)]
    pub counterparty: Option<String>,
    #[serde(default)]
    pub out_tx: Option<String>,
    #[serde(default)]
    pub in_tx: Option<String>,
    #[serde(default)]
    pub time_diff_seconds: Option<f64>,
    #[serde(default)]
    pub value: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletDeepScan {
    #[serde(default)]
    pub wallet: Option<String>,
    #[serde(default)]
    pub scan_timestamp: Option<String>,
    #[serde(default)]
    pub cycle_detected: Option<bool>,
    #[serde(default)]
    pub cycles: Option<Vec<WalletDeepScanCycle>>,
    #[serde(default)]
    pub trace_back: Option<DeepScanTraceBack>,
    #[serde(default)]
    pub risk_indicators: Option<serde_json::Map<String, serde_json::Value>>,
    #[serde(default)]
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeepScanTraceBack {
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub primary_sources: Option<Vec<(String, f64)>>,
    #[serde(default)]
    pub total_traced_value: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletModelHealth {
    pub available: bool,
    #[serde(default)]
    pub model_version: Option<String>,
    #[serde(default)]
    pub trained_at: Option<String>,
    #[serde(default)]
    pub runtime_sklearn: Option<String>,
    #[serde(default)]
    pub artifact_sklearn: Option<String>,
    #[serde(default)]
    pub version_mismatch: Option<bool>,
    #[serde(default)]
    pub artifact_warnings: Option<Vec<String>>,
    #[serde(default)]
    pub n_features: Option<i64>,
    #[serde(default)]
    pub decision_threshold: Option<f64>,
    #[serde(default)]
    pub metrics: Option<WalletModelMetrics>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletModelMetrics {
    #[serde(default)]
    pub accuracy: Option<f64>,
    #[serde(default)]
    pub precision: Option<f64>,
    #[serde(default)]
    pub recall: Option<f64>,
    #[serde(default)]
    pub f1_score: Option<f64>,
    #[serde(default)]
    pub cv_f1: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RiskSignal {
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub detected: bool,
    #[serde(default)]
    pub confidence: f64,
    #[serde(default)]
    pub source: String,
}

/// Which layer produced the score, and whether ML was allowed to contribute.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DecisionBasis {
    #[serde(default)]
    pub score_source: String,
    #[serde(default)]
    pub ml_decision_eligible: bool,
    #[serde(default)]
    pub ml_advisory: bool,
    #[serde(default)]
    pub signals_detected: Vec<String>,
    #[serde(default)]
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletScanResult {
    pub address: String,
    pub status: String,
    /// Fresh assessment from this pipeline run.
    #[serde(default)]
    pub assessment_score: f64,
    #[serde(default)]
    pub assessment_level: String,
    /// Decision score used by screening (assessment + retained intel).
    pub risk_score: f64,
    #[serde(default)]
    pub stored_risk_score: f64,
    #[serde(default)]
    pub screening_score: f64,
    #[serde(default)]
    pub retained_score: f64,
    #[serde(default)]
    pub score_retained: bool,
    #[serde(default)]
    pub score_source: String,
    pub headline_score: f64,
    pub headline_level: String,
    pub score_delta: f64,
    pub risk_level: String,
    pub confidence: f64,
    pub blacklisted: bool,
    #[serde(default)]
    pub wallet_created: bool,
    #[serde(default)]
    pub sink_address: bool,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub model_health: Option<WalletModelHealth>,
    pub detection_count: i64,
    pub transaction_count: i64,
    pub feature_count: i64,
    #[serde(default)]
    pub assessed_at: Option<String>,
    pub stale: bool,
    pub cached: bool,
    #[serde(default)]
    pub details: Option<WalletScanDetails>,
    #[serde(default)]
    pub ai_insight: Option<String>,
    #[serde(default)]
    pub decision_basis: Option<DecisionBasis>,
    pub suggested_actions: Vec<String>,
    pub recommended_action: String,
    // Canonical RiskResult fields (risk-result/v1).
    #[serde(default)]
    pub schema_version: Option<String>,
    #[serde(default)]
    pub wallet: Option<String>,
    #[serde(default)]
    pub model_score: Option<f64>,
    #[serde(default)]
    pub signals: Vec<RiskSignal>,
    #[serde(default)]
    pub cluster_id: Option<String>,
    #[serde(default)]
    pub network_findings: Option<serde_json::Value>,
    #[serde(default)]
    pub model_version: Option<String>,
    #[serde(default)]
    pub feature_version: Option<String>,
    #[serde(default)]
    pub policy_version: Option<String>,
    #[serde(default)]
    pub evidence_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct WalletScanDetails {
    #[serde(default)]
    pub breakdown: Option<WalletRiskBreakdown>,
    #[serde(default)]
    pub deep_scan: Option<Option<WalletDeepScan>>,
    #[serde(default)]
    pub contributions: Option<ScoreContributions>,
    #[serde(default)]
    pub window: Option<ScanWindow>,
    #[serde(default)]
    pub raw_insight: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScoreContributions {
    #[serde(default)]
    pub ml: Option<f64>,
    #[serde(default)]
    pub heuristic: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanWindow {
    #[serde(default)]
    pub tx_count: Option<i64>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    #[serde(default)]
    pub chain: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletRiskHistoryItem {
    pub score: f64,
    pub risk_level: String,
    #[serde(default)]
    pub model: Option<String>,
    pub confidence: f64,
    #[serde(default)]
    pub assessed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletNetworkNode {
    pub id: String,
    #[serde(default)]
    pub label: Option<String>,
    pub entity_type: String,
    pub risk_score: f64,
    #[serde(default)]
    pub account_status: Option<String>,
    pub is_blacklisted: bool,
    pub is_sink: bool,
    pub invalid_address: bool,
    pub hop: i64,
    #[serde(default)]
    pub is_root: Option<bool>,
    pub in_tx_count: i64,
    pub out_tx_count: i64,
    pub in_value_eth: f64,
    pub out_value_eth: f64,
    pub tx_count: i64,
    pub degree: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletNetworkEdge {
    pub source: String,
    pub target: String,
    pub tx_count: i64,
    pub total_value_eth: f64,
    #[serde(default)]
    pub first_seen: Option<String>,
    #[serde(default)]
    pub last_seen: Option<String>,
    pub flagged_count: i64,
    pub risk_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WalletNetworkDirection {
    Both,
    #[serde(rename = "in")]
    In,
    #[serde(rename = "out")]
    Out,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletNetworkParams {
    #[serde(default)]
    pub depth: Option<i64>,
    #[serde(default)]
    pub limit_nodes: Option<i64>,
    #[serde(default)]
    pub min_value_eth: Option<f64>,
    #[serde(default)]
    pub direction: Option<WalletNetworkDirection>,
    #[serde(default)]
    pub chain: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletNetwork {
    pub root: String,
    pub chain: String,
    pub depth: i64,
    pub direction: String,
    pub truncated: bool,
    pub hidden_nodes: i64,
    pub nodes: Vec<WalletNetworkNode>,
    pub edges: Vec<WalletNetworkEdge>,
    pub stats: NetworkStats,
    pub analysis: WalletNetworkAnalysis,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkStats {
    pub nodes: i64,
    pub edges: i64,
    pub total_edge_value_eth: f64,
    pub risky_nodes: i64,
    pub blacklisted_nodes: i64,
    pub max_hop: i64,
    pub sink_nodes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalletNetworkAnalysis {
    pub clusters: Vec<NetworkCluster>,
    pub cycles: Vec<NetworkCycle>,
    pub hubs: Vec<NetworkHub>,
    pub bridges: Vec<NetworkBridge>,
    pub pass_through: Vec<NetworkPassThrough>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkCluster {
    pub id: i64,
    pub size: i64,
    pub members: Vec<String>,
    pub max_risk: f64,
    pub blacklisted_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkCycle {
    pub path: Vec<String>,
    pub hop_count: i64,
    pub total_value_eth: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkHub {
    pub address: String,
    pub inbound_from: i64,
    pub outbound_to: i64,
    pub total_value_eth: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkBridge {
    pub address: String,
    pub disconnects: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkPassThrough {
    pub address: String,
    pub in_eth: f64,
    pub out_eth: f64,
    pub ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyzeAddressResponse {
    pub address: String,
    pub risk_score: f64,
    pub risk_level: String,
    pub details: serde_json::Map<String, serde_json::Value>,
    pub ai_insight: String,
    pub detection_count: i64,
}

// ---------------------------------------------------------------------------
// Endpoints — 1:1 ports. Fallback behaviour mirrors the TS exactly
// (default-value functions return their default on error; throwing
// functions return Result).
// ---------------------------------------------------------------------------

fn is_valid_address(address: &str) -> bool {
    let normalized = address.to_lowercase();
    let trimmed = normalized.trim();
    trimmed.len() == 42
        && trimmed.starts_with("0x")
        && trimmed[2..].chars().all(|c| c.is_ascii_hexdigit())
}

fn normalize_address(address: &str) -> String {
    address.to_lowercase().trim().to_string()
}

fn build_query(params: &[(&str, String)]) -> String {
    if params.is_empty() {
        return String::new();
    }
    match web_sys::UrlSearchParams::new() {
        Ok(search) => {
            for (key, value) in params {
                let _ = search.append(key, value);
            }
            format!("?{}", search.to_string())
        }
        Err(_) => String::new(),
    }
}

fn post_init(body: serde_json::Value) -> Result<RequestInit, String> {
    let init = RequestInit::new();
    init.set_method("POST");
    init.set_headers_headers(&json_headers()?);
    init.set_body_opt_str(Some(&body.to_string()));
    Ok(init)
}

pub async fn fetch_dashboard_stats(chain: &str) -> DashboardStats {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(
        &format!("{API_BASE}/statistics/dashboard?chain={chain}"),
        init,
    )
    .await
    {
        Ok(res) if res.ok() => match try_response_json(&res)
            .await
            .and_then(|v| unwrap_payload::<DashboardStats>(&v))
        {
            Some(stats) => stats,
            None => default_dashboard_stats(),
        },
        _ => default_dashboard_stats(),
    }
}

#[derive(Debug, Default)]
pub struct WalletQueryParams {
    pub risk_category: Option<String>,
    pub account_status: Option<String>,
    pub min_risk_score: Option<f64>,
    pub limit: Option<i64>,
}

pub async fn fetch_wallets(params: Option<&WalletQueryParams>) -> Vec<Wallet> {
    let mut query_params: Vec<(&str, String)> = Vec::new();
    if let Some(p) = params {
        if let Some(v) = &p.risk_category {
            query_params.push(("risk_category", v.clone()));
        }
        if let Some(v) = &p.account_status {
            query_params.push(("account_status", v.clone()));
        }
        if let Some(v) = p.min_risk_score {
            query_params.push(("min_risk_score", v.to_string()));
        }
        if let Some(v) = p.limit {
            query_params.push(("limit", v.to_string()));
        }
    }
    let qs = build_query(&query_params);
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(&format!("{API_BASE}/wallets{qs}"), init).await {
        Ok(res) if res.ok() => {
            if let Some(value) = try_response_json(&res).await {
                if let Some(wallets) = value.get("wallets").and_then(|w| w.as_array()).cloned() {
                    if let Ok(parsed) = serde_json::from_value(serde_json::Value::Array(wallets)) {
                        return parsed;
                    }
                }
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

pub async fn fetch_wallet_stats(address: &str) -> Result<WalletStats, String> {
    let normalized = normalize_address(address);
    if !is_valid_address(&normalized) {
        return Err("Invalid wallet address format".to_string());
    }
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/wallets/{normalized}/stats"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to fetch wallet stats ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletStats>(&payload)
        .ok_or_else(|| "invalid wallet stats payload".to_string())
}

pub async fn fetch_wallet_transaction_history(
    address: &str,
    limit: i64,
) -> Result<Vec<WalletTransaction>, String> {
    let normalized = normalize_address(address);
    if !is_valid_address(&normalized) {
        return Err("Invalid wallet address format".to_string());
    }
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(
        &format!("{API_BASE}/wallet/{normalized}/transactions?limit={limit}"),
        init,
    )
    .await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to fetch wallet transactions ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    let data = unwrap_payload::<serde_json::Value>(&payload).unwrap_or(serde_json::Value::Null);
    let transactions = data
        .get("transactions")
        .and_then(|t| t.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(transactions))
        .map_err(|e| format!("invalid transactions payload: {e}"))
}

pub async fn update_wallet_status(
    address: &str,
    status: &str,
    reason: Option<&str>,
) -> Result<Wallet, String> {
    let normalized = normalize_address(address);
    let body = serde_json::json!({
        "status": status,
        "reason": reason.unwrap_or("Manual status change"),
    });
    let init = post_init(body)?;
    let res = fetch_api_mutate(&format!("{API_BASE}/wallet/{normalized}/status"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to update wallet status ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<Wallet>(&payload).ok_or_else(|| "invalid wallet payload".to_string())
}

pub async fn fetch_wallet_connections(address: &str) -> Result<WalletConnectionsResponse, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/wallet/{address}/connections"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch wallet connections".to_string());
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletConnectionsResponse>(&payload)
        .ok_or_else(|| "invalid wallet connections payload".to_string())
}

pub async fn fetch_recent_alerts(
    limit: i64,
    severity: Option<&str>,
    search: Option<&str>,
    chain: &str,
) -> (Vec<Alert>, serde_json::Value) {
    let mut params: Vec<(&str, String)> =
        vec![("limit", limit.to_string()), ("chain", chain.to_string())];
    if let Some(s) = severity {
        if s != "all" {
            params.push(("severity", s.to_string()));
        }
    }
    if let Some(s) = search {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            params.push(("search", trimmed.to_string()));
        }
    }
    let qs = build_query(&params);
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(&format!("{API_BASE}/alerts/recent{qs}"), init).await {
        Ok(res) if res.ok() => {
            if let Some(value) = try_response_json(&res).await {
                let alerts = value
                    .get("alerts")
                    .and_then(|a| a.as_array())
                    .cloned()
                    .unwrap_or_default();
                let alerts: Vec<Alert> =
                    serde_json::from_value(serde_json::Value::Array(alerts)).unwrap_or_default();
                let statistics = value
                    .get("statistics")
                    .cloned()
                    .unwrap_or(serde_json::Value::Object(Default::default()));
                return (alerts, statistics);
            }
            (Vec::new(), serde_json::Value::Object(Default::default()))
        }
        _ => (Vec::new(), serde_json::Value::Object(Default::default())),
    }
}

pub async fn acknowledge_alert(alert_id: &str) -> Result<serde_json::Value, String> {
    let init = api_init_without_body("POST")?;
    let res = fetch_api_mutate(&format!("{API_BASE}/alerts/{alert_id}/acknowledge"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to acknowledge alert ({})", res.status()),
        ));
    }
    response_json(&res).await
}

fn api_init_without_body(method: &str) -> Result<RequestInit, String> {
    let init = RequestInit::new();
    init.set_method(method);
    init.set_headers_headers(&json_headers()?);
    Ok(init)
}

pub async fn fetch_latest_alerts() -> Result<Vec<Alert>, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/alerts/latest"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch latest alerts".to_string());
    }
    let data = response_json(&res).await?;
    let alerts = data
        .get("alerts")
        .and_then(|a| a.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(alerts))
        .map_err(|e| format!("invalid alerts payload: {e}"))
}

pub async fn fetch_blocked_transfers(
    limit: i64,
    search: Option<&str>,
    min_risk: Option<f64>,
    chain: &str,
) -> (Vec<BlockedTransfer>, serde_json::Value) {
    let mut params: Vec<(&str, String)> =
        vec![("limit", limit.to_string()), ("chain", chain.to_string())];
    if let Some(s) = search {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            params.push(("search", trimmed.to_string()));
        }
    }
    if let Some(r) = min_risk {
        params.push(("min_risk", r.to_string()));
    }
    let qs = build_query(&params);
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(&format!("{API_BASE}/blocked-transfers{qs}"), init).await {
        Ok(res) if res.ok() => {
            if let Some(value) = try_response_json(&res).await {
                let transfers = value
                    .get("blocked_transfers")
                    .and_then(|t| t.as_array())
                    .cloned()
                    .unwrap_or_default();
                let transfers: Vec<BlockedTransfer> =
                    serde_json::from_value(serde_json::Value::Array(transfers)).unwrap_or_default();
                let statistics = value
                    .get("statistics")
                    .cloned()
                    .unwrap_or(serde_json::Value::Object(Default::default()));
                return (transfers, statistics);
            }
            (Vec::new(), serde_json::Value::Object(Default::default()))
        }
        _ => (Vec::new(), serde_json::Value::Object(Default::default())),
    }
}

pub async fn fetch_flow_stats(chain: &str) -> Vec<FlowStats> {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(
        &format!("{API_BASE}/statistics/flow?minutes=5&chain={chain}"),
        init,
    )
    .await
    {
        Ok(res) if res.ok() => {
            if let Some(data) = try_response_json(&res).await {
                let flow_data = data.get("flow_data").cloned().unwrap_or(data.clone());
                if let Some(items) = flow_data.as_array() {
                    return items
                        .iter()
                        .filter_map(|item| {
                            serde_json::from_value::<FlowDataPoint>(item.clone()).ok()
                        })
                        .map(|item| FlowStats {
                            date: item.date,
                            inflow: item.inflow_eth.or(item.inflow).unwrap_or(0.0),
                            outflow: item.outflow_eth.or(item.outflow).unwrap_or(0.0),
                        })
                        .collect();
                }
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

pub async fn fetch_user_history(wallet_address: &str) -> Result<UserHistory, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/user/{wallet_address}/history"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch user history".to_string());
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<UserHistory>(&payload)
        .ok_or_else(|| "invalid user history payload".to_string())
}

pub async fn fetch_wallet_balance(address: &str) -> Result<WalletBalance, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/wallet/{address}/balance"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to fetch wallet balance ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletBalance>(&payload)
        .ok_or_else(|| "invalid wallet balance payload".to_string())
}

pub async fn send_protected_transfer(
    from_address: &str,
    to_address: &str,
    amount_eth: f64,
    confirm_risk: bool,
    chain: &str,
    asset: &str,
) -> Result<TransferResponse, String> {
    let body = serde_json::json!({
        "from_wallet_id": from_address,
        "to_wallet_id": to_address,
        "to_address": to_address,
        "amount": amount_eth,
        "amount_eth": amount_eth,
        "chain": chain,
        "asset": asset,
        "confirm_risk": confirm_risk,
    });
    let init = post_init(body)?;
    let res = fetch_api_mutate(&format!("{API_BASE}/transfer/protected"), init).await?;
    if !res.ok() {
        let status = res.status();
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        if status == 403 {
            // The backend refuses blocked transfers with HTTP 403 (same
            // contract as /send). The envelope keeps the structured detail
            // under error.details.
            let from_envelope = body
                .pointer("/error/details")
                .and_then(|d| d.as_object())
                .map(|o| serde_json::Value::Object(o.clone()));
            let from_detail = body
                .get("detail")
                .and_then(|d| d.as_object())
                .map(|o| serde_json::Value::Object(o.clone()));
            let resolved = from_envelope.or(from_detail).unwrap_or(body);
            let is_blocked = resolved.get("blocked") == Some(&serde_json::Value::Bool(true))
                || resolved.get("status") == Some(&serde_json::Value::from("blocked"));
            if is_blocked {
                let receiver_risk = resolved
                    .get("receiver_risk")
                    .or_else(|| resolved.get("risk"))
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let message = resolved
                    .get("message")
                    .or_else(|| resolved.get("reason"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Transfer blocked")
                    .to_string();
                return Ok(TransferResponse {
                    status: TransferStatus::Blocked,
                    requires_confirmation: Some(false),
                    receiver_risk: Some(receiver_risk),
                    current_warnings: None,
                    max_warnings: None,
                    message,
                    warning_text: None,
                    tx_hash: None,
                });
            }
            return Err(extract_error_message(
                &resolved,
                &format!("Failed to send transfer ({status})"),
            ));
        }
        return Err(extract_error_message(
            &body,
            &format!("Failed to send transfer ({status})"),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<TransferResponse>(&payload)
        .ok_or_else(|| "invalid transfer payload".to_string())
}

pub async fn send_feedback(
    category: &str,
    message: &str,
    wallet_address: Option<&str>,
) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({ "category": category, "message": message, "wallet_address": wallet_address });
    let init = post_init(body)?;
    let res = fetch_api_mutate(&format!("{API_BASE}/feedback"), init).await?;
    if !res.ok() {
        return Err("Failed to send feedback".to_string());
    }
    response_json(&res).await
}

pub async fn send_test_notification() -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "channel": "email",
        "recipient": "admin@sentinel.io",
        "severity": "LOW",
        "message": "Test notification from Blockchain AI Sentinel"
    });
    let init = post_init(body)?;
    let res =
        fetch_api_mutate(&format!("{API_BASE}/ops/security/notifications/test"), init).await?;
    if !res.ok() {
        return Err("Failed to send test notification".to_string());
    }
    response_json(&res).await
}

pub async fn fetch_feedback_stats() -> Result<serde_json::Value, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/feedback/stats"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch feedback stats".to_string());
    }
    response_json(&res).await
}

pub async fn fetch_audit_logs(limit: i64) -> Result<Vec<DiagnosticLog>, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(
        &format!("{API_BASE}/admin/diagnostics/logs?limit={limit}"),
        init,
    )
    .await?;
    if !res.ok() {
        return Err("Failed to fetch audit logs".to_string());
    }
    let data = response_json(&res).await?;
    let logs = data
        .get("logs")
        .and_then(|l| l.as_array())
        .cloned()
        .unwrap_or_else(|| data.as_array().cloned().unwrap_or_default());
    serde_json::from_value(serde_json::Value::Array(logs))
        .map_err(|e| format!("invalid logs payload: {e}"))
}

pub async fn analyze_address(address: &str) -> Result<AnalyzeAddressResponse, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/analyze/{address}"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to analyze address ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<AnalyzeAddressResponse>(&payload)
        .ok_or_else(|| "invalid analyze payload".to_string())
}

pub async fn fetch_feature_configs(enabled_only: bool) -> Result<Vec<FeatureConfig>, String> {
    let param = if enabled_only {
        "?enabled_only=true"
    } else {
        ""
    };
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/admin/features{param}"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch feature configs".to_string());
    }
    let data = response_json(&res).await?;
    let items = data
        .get("items")
        .or_else(|| data.get("features"))
        .and_then(|i| i.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(items))
        .map_err(|e| format!("invalid feature configs payload: {e}"))
}

pub async fn fetch_model_registry(active_only: bool) -> Result<Vec<ModelRegistryItem>, String> {
    let param = if active_only { "?active_only=true" } else { "" };
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/admin/models{param}"), init).await?;
    if !res.ok() {
        return Err("Failed to fetch model registry".to_string());
    }
    let data = response_json(&res).await?;
    let items = data
        .get("items")
        .and_then(|i| i.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(items))
        .map_err(|e| format!("invalid model registry payload: {e}"))
}

pub async fn fetch_pipeline_metrics(limit: i64) -> Result<Vec<PipelineMetric>, String> {
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(
        &format!("{API_BASE}/admin/models/metrics?limit={limit}"),
        init,
    )
    .await?;
    if !res.ok() {
        return Err("Failed to fetch pipeline metrics".to_string());
    }
    let data = response_json(&res).await?;
    let items = data
        .get("items")
        .and_then(|i| i.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(items))
        .map_err(|e| format!("invalid pipeline metrics payload: {e}"))
}

pub async fn fetch_organizations() -> OrganizationsResponse {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(&format!("{API_BASE}/ops/system/organizations"), init).await {
        Ok(res) if res.ok() => {
            if let Some(data) = try_response_json(&res).await {
                if let Some(parsed) = serde_json::from_value::<OrganizationsResponse>(data).ok() {
                    return parsed;
                }
            }
            OrganizationsResponse {
                count: 0,
                items: Vec::new(),
            }
        }
        _ => OrganizationsResponse {
            count: 0,
            items: Vec::new(),
        },
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizationsResponse {
    pub count: i64,
    pub items: Vec<Organization>,
}

pub async fn control_stress_test(cmd: &StressCommand) -> Result<StressControlResponse, String> {
    let init = post_init(serde_json::to_value(cmd).unwrap_or(serde_json::Value::Null))?;
    let res = fetch_api_mutate(&format!("{API_BASE}/admin/stress"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Stress control failed ({})", res.status()),
        ));
    }
    response_json(&res).await.and_then(|v| {
        serde_json::from_value::<StressControlResponse>(v)
            .map_err(|e| format!("invalid stress control payload: {e}"))
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StressControlResponse {
    pub ok: bool,
    pub running: bool,
    pub message: String,
}

pub async fn fetch_stress_status() -> StressStatus {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(&format!("{API_BASE}/admin/stress/status"), init).await {
        Ok(res) if res.ok() => {
            if let Ok(status) = response_json(&res).await.and_then(|v| {
                serde_json::from_value::<StressStatus>(v)
                    .map_err(|e| format!("invalid stress status payload: {e}"))
            }) {
                return status;
            }
            StressStatus {
                running: false,
                rate: 0.0,
                case_mix: "mixed".to_string(),
                injected: 0,
                detected: 0,
                blocked: 0,
                accuracy: 0.0,
                true_positives: 0,
                false_positives: 0,
                uptime_s: 0.0,
            }
        }
        _ => StressStatus {
            running: false,
            rate: 0.0,
            case_mix: "mixed".to_string(),
            injected: 0,
            detected: 0,
            blocked: 0,
            accuracy: 0.0,
            true_positives: 0,
            false_positives: 0,
            uptime_s: 0.0,
        },
    }
}

pub async fn fetch_stress_events(limit: i64) -> Vec<StressEvent> {
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(
        &format!("{API_BASE}/admin/stress/events?limit={limit}"),
        init,
    )
    .await
    {
        Ok(res) if res.ok() => {
            if let Some(data) = try_response_json(&res).await {
                let events = data
                    .get("events")
                    .and_then(|e| e.as_array())
                    .cloned()
                    .unwrap_or_default();
                if let Ok(parsed) = serde_json::from_value(serde_json::Value::Array(events)) {
                    return parsed;
                }
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

pub async fn fetch_wallet_risk(address: &str) -> Result<WalletScanResult, String> {
    let normalized = normalize_address(address);
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(&format!("{API_BASE}/wallets/{normalized}/risk"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to fetch wallet risk ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletScanResult>(&payload)
        .ok_or_else(|| "invalid wallet risk payload".to_string())
}

pub async fn scan_wallet(
    address: &str,
    force: bool,
    tx_limit: i64,
    window_days: i64,
    chain: &str,
) -> Result<WalletScanResult, String> {
    let normalized = normalize_address(address);
    let body = serde_json::json!({
        "force": force,
        "tx_limit": tx_limit,
        "window_days": window_days,
        "chain": chain,
    });
    let init = post_init(body)?;
    // A scan persists an assessment and writes a decision event; a retried
    // POST would duplicate both, so use the non-retrying mutation helper.
    let res = fetch_api_mutate(&format!("{API_BASE}/wallets/{normalized}/scan"), init).await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Wallet scan failed ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletScanResult>(&payload)
        .ok_or_else(|| "invalid wallet scan payload".to_string())
}

pub async fn fetch_wallet_risk_history(address: &str, limit: i64) -> Vec<WalletRiskHistoryItem> {
    let normalized = normalize_address(address);
    let init = RequestInit::new();
    init.set_method("GET");
    match fetch_api(
        &format!("{API_BASE}/wallets/{normalized}/risk/history?limit={limit}"),
        init,
    )
    .await
    {
        Ok(res) if res.ok() => {
            if let Some(payload) = try_response_json(&res).await {
                let data = unwrap_payload::<serde_json::Value>(&payload)
                    .unwrap_or(serde_json::Value::Null);
                let history = data
                    .get("history")
                    .and_then(|h| h.as_array())
                    .cloned()
                    .unwrap_or_default();
                if let Ok(parsed) = serde_json::from_value(serde_json::Value::Array(history)) {
                    return parsed;
                }
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

pub async fn fetch_wallet_network(
    address: &str,
    params: &WalletNetworkParams,
) -> Result<WalletNetwork, String> {
    let normalized = normalize_address(address);
    let mut search: Vec<(&str, String)> = Vec::new();
    if let Some(d) = params.depth {
        search.push(("depth", d.to_string()));
    }
    if let Some(n) = params.limit_nodes {
        search.push(("limit_nodes", n.to_string()));
    }
    if let Some(v) = params.min_value_eth {
        search.push(("min_value_eth", v.to_string()));
    }
    if let Some(dir) = &params.direction {
        let dir = match dir {
            WalletNetworkDirection::Both => "both".to_string(),
            WalletNetworkDirection::In => "in".to_string(),
            WalletNetworkDirection::Out => "out".to_string(),
        };
        search.push(("direction", dir));
    }
    search.push((
        "chain",
        params
            .chain
            .clone()
            .unwrap_or_else(|| "ethereum".to_string()),
    ));
    let qs = build_query(&search);
    let init = RequestInit::new();
    init.set_method("GET");
    let res = fetch_api(
        &format!("{API_BASE}/wallets/{normalized}/network{qs}"),
        init,
    )
    .await?;
    if !res.ok() {
        let body = try_response_json(&res)
            .await
            .unwrap_or(serde_json::Value::Null);
        return Err(extract_error_message(
            &body,
            &format!("Failed to fetch wallet network ({})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    unwrap_payload::<WalletNetwork>(&payload)
        .ok_or_else(|| "invalid wallet network payload".to_string())
}

// ---------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------

fn assistant_offline_response(
    role: &str,
    screen_scope: &str,
    answer: &str,
) -> AssistantChatResponse {
    AssistantChatResponse {
        answer: answer.to_string(),
        context: AssistantChatContext {
            role: role.to_string(),
            screen_scope: Some(screen_scope.to_string()),
            overview: DashboardOverview {
                total_wallets: 0,
                total_alerts: 0,
                critical_alerts: 0,
                alerts_today: 0,
                total_blocked: 0,
                total_transactions: 0,
                total_clusters: 0,
                scan_latency_p95_ms: 0.0,
                risk_critical: 0,
                risk_high: 0,
                risk_medium: 0,
                risk_low: 0,
            },
            top_risky_wallets: Vec::new(),
            wallet_focus: None,
        },
        sources: Vec::new(),
        knowledge_sources: Vec::new(),
        model_enabled: false,
    }
}

/// POST `/assistant/chat`. Never fails — mirrors the TS fallback responses
/// (Vietnamese UI copy) when the backend is unreachable or not ok.
pub async fn ask_dashboard_assistant(
    message: &str,
    role: &str,
    wallet_address: Option<&str>,
    conversation_history: Option<Vec<(String, String)>>,
    screen_scope: &str,
    assistant_context: Option<serde_json::Map<String, serde_json::Value>>,
) -> AssistantChatResponse {
    let history: Vec<serde_json::Value> = conversation_history
        .unwrap_or_default()
        .iter()
        .map(|(r, c)| serde_json::json!({ "role": r, "content": c }))
        .collect();
    let body = serde_json::json!({
        "message": message,
        "role": role,
        "wallet_address": wallet_address,
        "screen_scope": screen_scope,
        "conversation_history": history,
        "context": assistant_context,
    });
    let init = match post_init(body) {
        Ok(init) => init,
        Err(_) => {
            web_sys::console::error_1(&wasm_bindgen::JsValue::from_str(
                "Assistant chat error: cannot build request",
            ));
            return assistant_offline_response(
                role,
                screen_scope,
                "Không thể kết nối với trợ lý. Vui lòng kiểm tra kết nối mạng và thử lại.",
            );
        }
    };
    let res = match fetch_api_mutate(&format!("{API_BASE}/assistant/chat"), init).await {
        Ok(res) => res,
        Err(_) => {
            web_sys::console::error_1(&wasm_bindgen::JsValue::from_str(
                "Assistant chat error: network",
            ));
            return assistant_offline_response(
                role,
                screen_scope,
                "Không thể kết nối với trợ lý. Vui lòng kiểm tra kết nối mạng và thử lại.",
            );
        }
    };
    if !res.ok() {
        web_sys::console::warn_1(&wasm_bindgen::JsValue::from_str(&format!(
            "Assistant chat response not ok: {}",
            res.status()
        )));
        return assistant_offline_response(
            role,
            screen_scope,
            &format!(
                "Không thể lấy câu trả lời từ trợ lý (lỗi {}). Vui lòng thử lại.",
                res.status()
            ),
        );
    }
    match response_json(&res).await {
        Ok(payload) => match serde_json::from_value::<AssistantChatResponse>(
            payload.get("data").cloned().unwrap_or(payload),
        ) {
            Ok(parsed) => parsed,
            Err(error) => {
                // A shape mismatch is a client bug, not a network failure: log it
                // so it is diagnosable instead of silently showing "offline".
                web_sys::console::error_1(&wasm_bindgen::JsValue::from_str(&format!(
                    "Assistant chat payload did not match the expected shape: {error}"
                )));
                assistant_offline_response(
                    role,
                    screen_scope,
                    "Không thể đọc câu trả lời từ trợ lý. Vui lòng thử lại.",
                )
            }
        },
        Err(_) => assistant_offline_response(
            role,
            screen_scope,
            "Không thể kết nối với trợ lý. Vui lòng kiểm tra kết nối mạng và thử lại.",
        ),
    }
}
