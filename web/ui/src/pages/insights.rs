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

//! `/insights/*` — R4 owns this file. Exact component names are router contract.
//!
//! Ports of `frontend/src/app/insights/{wallet,case,policy}/**`. Route params
//! come from `use_params_map()`; the pages load only what the backend returns
//! and never invent values.

use js_sys::JSON;
use leptos::prelude::*;
use leptos_router::hooks::{use_params_map, use_query_map};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{spawn_local, JsFuture};

use crate::api::{
    self, WalletBalance, WalletDeepScan as DeepScanData, WalletNetwork, WalletScanResult,
    WalletStats, WalletTransaction,
};
use crate::components::badge::Badge;
use crate::components::button::{button_class, Button};
use crate::components::cx;
use crate::components::empty::Empty;
use crate::components::hazbar::Hazbar;
use crate::components::input::Input;
use crate::components::readout::Readout;
use crate::components::tabs::{Tabs, TabsContent, TabsList, TabsTrigger};
use crate::components::wallet::wallet_counterparty_mix::WalletCounterpartyMix;
use crate::components::wallet::wallet_deep_scan::WalletDeepScan;
use crate::components::wallet::wallet_flow_graph::WalletFlowGraph;
use crate::components::wallet::wallet_identity::WalletIdentity;
use crate::components::wallet::wallet_network_findings::WalletNetworkFindings;
use crate::components::wallet::wallet_network_graph::WalletNetworkGraph;
use crate::components::wallet::wallet_panel::WalletPanel;
use crate::components::wallet::wallet_transactions::WalletTransactions;
use crate::components::wallet::wallet_verdict::WalletVerdict;
use crate::components::zone::{Zone, ZoneBody, ZoneCell, ZoneGrid};
use crate::components::IconChevronRight;
use crate::format::{format_address, format_date_time, format_eth_value};
use crate::toast::{use_toast, ToastContext, ToastTone};

/// `res.json()` → `serde_json::Value` — same conversion the api module uses.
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

/// SVG spinner — SMIL rotation, since `animate-spin` is not in the generated CSS.
#[component]
fn Spinner(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional, into)] label: Option<String>,
) -> impl IntoView {
    view! {
        <div class="flex items-center gap-2 text-ghost">
            <svg
                class=cx("h-4 w-4", class.as_deref())
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                aria-hidden="true"
            >
                <circle cx="12" cy="12" r="9"></circle>
                <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"></animateTransform>
            </svg>
            {match label {
                Some(label) => {
                    view! { <span class="font-mono text-[0.74rem] uppercase tracking-[0.06em]">{label}</span> }
                        .into_any()
                }
                None => ().into_any(),
            }}
        </div>
    }
}

#[component]
fn IconArrowLeft(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg class=cx("h-3.5 w-3.5", class.as_deref()) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 12H5"></path>
            <path d="m12 19-7-7 7-7"></path>
        </svg>
    }
}

fn error_box(message: String) -> impl IntoView {
    view! {
        <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] leading-relaxed text-hazard-text">
            {message}
        </p>
    }
}

/// `0x` + 40 hex digits — ports `ADDRESS_RE` from the TS page.
fn is_valid_ethereum_address(address: &str) -> bool {
    let normalized = address.trim().to_lowercase();
    normalized.len() == 42
        && normalized.starts_with("0x")
        && normalized[2..].chars().all(|c| c.is_ascii_hexdigit())
}

fn set_error(errors: RwSignal<HashMap<String, String>>, key: &str, message: Option<String>) {
    errors.update(|map| match message {
        Some(message) => {
            map.insert(key.to_string(), message);
        }
        None => {
            map.remove(key);
        }
    });
}

// ---------------------------------------------------------------------------
// Wallet insight
// ---------------------------------------------------------------------------

/// Five parallel fetches; each runs as its own spawned task.
fn load_wallet_data(
    address: &str,
    chain: &str,
    risk: RwSignal<Option<WalletScanResult>>,
    stats: RwSignal<Option<WalletStats>>,
    balance: RwSignal<Option<WalletBalance>>,
    transactions: RwSignal<Option<Vec<WalletTransaction>>>,
    network: RwSignal<Option<WalletNetwork>>,
    errors: RwSignal<HashMap<String, String>>,
) {
    let address = address.to_string();
    {
        let address = address.clone();
        spawn_local(async move {
            match api::fetch_wallet_risk(&address).await {
                Ok(value) => risk.set(Some(value)),
                Err(message) => set_error(errors, "risk", Some(message)),
            }
        });
    }
    {
        let address = address.clone();
        spawn_local(async move {
            match api::fetch_wallet_stats(&address).await {
                Ok(value) => stats.set(Some(value)),
                Err(message) => set_error(errors, "stats", Some(message)),
            }
        });
    }
    {
        let address = address.clone();
        spawn_local(async move {
            match api::fetch_wallet_balance(&address).await {
                Ok(value) => balance.set(Some(value)),
                Err(message) => set_error(errors, "balance", Some(message)),
            }
        });
    }
    {
        let address = address.clone();
        spawn_local(async move {
            match api::fetch_wallet_transaction_history(&address, 50).await {
                Ok(value) => transactions.set(Some(value)),
                Err(message) => set_error(errors, "transactions", Some(message)),
            }
        });
    }
    {
        let address = address.clone();
        let chain = chain.to_string();
        spawn_local(async move {
            let params = api::WalletNetworkParams {
                depth: Some(2),
                limit_nodes: Some(20),
                min_value_eth: None,
                direction: Some(api::WalletNetworkDirection::Both),
                chain: Some(chain),
            };
            match api::fetch_wallet_network(&address, &params).await {
                Ok(value) => network.set(Some(value)),
                Err(message) => set_error(errors, "network", Some(message)),
            }
        });
    }
}

/// Scan, then reload the page data so every section reflects the fresh
/// assessment. `force` distinguishes the manual "Run scan" button.
fn run_wallet_scan(
    address: &str,
    chain: &str,
    force: bool,
    scanning: RwSignal<bool>,
    risk: RwSignal<Option<WalletScanResult>>,
    stats: RwSignal<Option<WalletStats>>,
    balance: RwSignal<Option<WalletBalance>>,
    transactions: RwSignal<Option<Vec<WalletTransaction>>>,
    network: RwSignal<Option<WalletNetwork>>,
    errors: RwSignal<HashMap<String, String>>,
    toast: ToastContext,
) {
    let address = address.to_string();
    let chain = chain.to_string();
    scanning.set(true);
    set_error(errors, "scan", None);
    spawn_local(async move {
        match api::scan_wallet(&address, force, 200, 90, "ethereum").await {
            Ok(result) => {
                // Report the fresh assessment score, not the decision score:
                // a retained standing score would otherwise look like this
                // scan's verdict. `assessment_score` falls back to the
                // decision score for older payloads that only send risk_score.
                let score = if result.assessment_score > 0.0 {
                    result.assessment_score
                } else {
                    result.risk_score
                };
                let level = if result.assessment_level.is_empty() {
                    result.risk_level.clone()
                } else {
                    result.assessment_level.clone()
                };
                // Reload the risk assessment (and the rest of the page) from
                // the server after the scan completes.
                load_wallet_data(
                    &address,
                    &chain,
                    risk,
                    stats,
                    balance,
                    transactions,
                    network,
                    errors,
                );
                let retained = if result.score_retained {
                    format!(" · standing score {:.1}% retained", result.headline_score)
                } else {
                    String::new()
                };
                let label = if force {
                    format!("Scan complete — this window {score:.1}% {level}{retained}")
                } else {
                    format!("Initial scan complete — {score:.1}% {level}{retained}")
                };
                let tone = if level == "HIGH" || level == "CRITICAL" {
                    ToastTone::Warning
                } else {
                    ToastTone::Success
                };
                toast.push.run((label, tone));
            }
            Err(message) => set_error(errors, "scan", Some(message)),
        }
        scanning.set(false);
    });
}

/// Block / Escalate via `update_wallet_status`; success only on `Ok`.
fn wallet_status_action(
    address: String,
    chain: String,
    kind: &'static str,
    risk: RwSignal<Option<WalletScanResult>>,
    stats: RwSignal<Option<WalletStats>>,
    balance: RwSignal<Option<WalletBalance>>,
    transactions: RwSignal<Option<Vec<WalletTransaction>>>,
    network: RwSignal<Option<WalletNetwork>>,
    errors: RwSignal<HashMap<String, String>>,
    action_busy: RwSignal<Option<String>>,
    toast: ToastContext,
) {
    if action_busy.get().is_some() {
        return;
    }
    let reason = risk.get().map(|result| {
        format!(
            "AI verdict: {} (headline {:.1}%)",
            result.headline_level, result.headline_score
        )
    });
    action_busy.set(Some(kind.to_string()));
    spawn_local(async move {
        let status = if kind == "block" {
            "frozen"
        } else {
            "under_review"
        };
        let reason = reason.unwrap_or_else(|| "Manual status change".to_string());
        match api::update_wallet_status(&address, status, Some(&reason)).await {
            Ok(_) => {
                let label = if kind == "block" {
                    "Wallet frozen — AuditLog entry written"
                } else {
                    "Wallet escalated to under_review — AuditLog entry written"
                };
                toast.push.run((label.to_string(), ToastTone::Warning));
                load_wallet_data(
                    &address,
                    &chain,
                    risk,
                    stats,
                    balance,
                    transactions,
                    network,
                    errors,
                );
            }
            Err(message) => set_error(
                errors,
                "action",
                Some(format!("Status change failed: {message}")),
            ),
        }
        action_busy.set(None);
    });
}

#[component]
fn KpiCard(
    label: String,
    #[prop(into)] value: Callback<(), String>,
    #[prop(optional, into)] unit: Option<String>,
    #[prop(optional)] tone: &'static str,
) -> impl IntoView {
    let tone = if tone.is_empty() { "default" } else { tone };
    let color = if tone == "hazard" {
        "text-hazard-text"
    } else if tone == "dim" {
        "text-dim"
    } else {
        "text-phosphor"
    };
    view! {
        <div class="flex flex-col gap-1 rounded-[18px] border border-frame bg-panel px-4 py-3 shadow-[0_10px_30px_-24px_rgba(17,17,20,0.35)] transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_18px_40px_-26px_rgba(17,17,20,0.4)]">
            <span class="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ghost">{label}</span>
            <span class=format!("font-mono text-[20px] font-semibold {color} flex items-baseline gap-1")>
                {move || value.run(())}
                {match unit {
                    Some(unit) => {
                        view! { <span class="font-sans text-[12.5px] font-normal text-ghost">{unit}</span> }
                            .into_any()
                    }
                    None => ().into_any(),
                }}
            </span>
        </div>
    }
}

#[component]
pub fn WalletInsightPage() -> impl IntoView {
    let params = use_params_map();
    let query = use_query_map();
    let toast = use_toast();

    let raw_address = params.get().get("address").unwrap_or_default();
    let address = raw_address.trim().to_lowercase();
    let chain = query
        .get()
        .get("chain")
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "ethereum".to_string());
    let back_href = "/reporting/dashboard?feature=21";

    // Malformed address — honest error state, no API calls.
    if !is_valid_ethereum_address(&address) {
        return view! {
            <main class="wallet-page app-main min-h-0 min-w-0 bg-canvas px-4 py-10 text-phosphor md:px-6">
                <div class="mx-auto flex w-full max-w-[1440px] flex-col gap-4">
                    <nav class="flex items-center gap-2 text-[12.5px] text-dim" aria-label="Breadcrumb">
                        <a href=back_href class="-mx-1 px-1 py-1 transition-colors hover:text-phosphor">"Sentinel"</a>
                        <IconChevronRight class="h-3.5 w-3.5 text-ghost" />
                        <span class="text-phosphor">"Wallet intelligence"</span>
                    </nav>
                    <Zone label="INVALID ADDRESS">
                        <ZoneBody class="flex flex-col items-center gap-4 py-16 text-center">
                            <p class="max-w-lg break-all font-mono text-[15px] text-hazard-text">
                                {raw_address.clone()}
                            </p>
                            <p class="max-w-md text-[13px] leading-relaxed text-dim">
                                {"Expected a 42-character hex address (0x + 40 hex digits). Navigation and graph links are disabled for malformed addresses."}
                            </p>
                            <a href=back_href class=button_class("outline", "sm", None)>
                                {"Back to dashboard"}
                            </a>
                        </ZoneBody>
                    </Zone>
                </div>
            </main>
        }
        .into_any();
    }

    let address_identity = address.clone();
    let address_data = address.clone();
    let address_auto = address.clone();
    let address_scan = address.clone();
    let address_block = address.clone();
    let address_escalate = address.clone();
    let chain_data = chain.clone();
    let chain_auto = chain.clone();
    let chain_scan = chain.clone();
    let chain_block = chain.clone();
    let chain_escalate = chain.clone();
    let toast_auto = toast.clone();
    let toast_scan = toast.clone();
    let toast_block = toast.clone();
    let toast_escalate = toast.clone();

    let risk = RwSignal::new(None::<WalletScanResult>);
    let stats = RwSignal::new(None::<WalletStats>);
    let balance = RwSignal::new(None::<WalletBalance>);
    let transactions = RwSignal::new(None::<Vec<WalletTransaction>>);
    let network = RwSignal::new(None::<WalletNetwork>);
    let errors = RwSignal::new(HashMap::<String, String>::new());
    let scanning = RwSignal::new(false);
    let action_busy = RwSignal::new(None::<String>);
    let auto_scan_done = RwSignal::new(false);

    Effect::new(move |_| {
        load_wallet_data(
            &address_data,
            &chain_data,
            risk,
            stats,
            balance,
            transactions,
            network,
            errors,
        );
    });

    // Auto-scan exactly once when the wallet has never been assessed. The
    // guard stops loops when the post-scan reload updates `risk`.
    {
        Effect::new(move |_| {
            if auto_scan_done.get() {
                return;
            }
            let needs_scan = risk
                .get()
                .as_ref()
                .map(|result| result.status == "never_scanned")
                .unwrap_or(false);
            if needs_scan {
                auto_scan_done.set(true);
                run_wallet_scan(
                    &address_auto,
                    &chain_auto,
                    false,
                    scanning,
                    risk,
                    stats,
                    balance,
                    transactions,
                    network,
                    errors,
                    toast_auto.clone(),
                );
            }
        });
    }

    let header_view = {
        move || {
            match risk.get() {
            Some(result) => view! {
                <div class="flex flex-col gap-3">
                    <WalletIdentity result=result.clone() chain=chain.clone() />
                    <div class="flex flex-col gap-1">
                        {move || match balance.get() {
                            Some(value) => view! {
                                <p class="font-mono text-[0.72rem] text-dim">
                                    {format!("{:.4} ETH · {} tx", value.balance_eth, value.total_transactions)}
                                </p>
                            }
                            .into_any(),
                            None => ().into_any(),
                        }}
                        {move || match errors.get().get("balance").cloned() {
                            Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }
                                .into_any(),
                            None => ().into_any(),
                        }}
                    </div>
                </div>
            }
            .into_any(),
            None => view! {
                <div class="flex flex-col gap-2 border border-frame bg-panel px-4 py-3">
                    <h1 class="font-mono text-[15px] font-semibold tracking-[0.02em] text-phosphor">
                        {format_address(Some(&address_identity), 6)}
                    </h1>
                    <p class="break-all font-mono text-[0.72rem] text-ghost">
                        {address_identity.clone()}
                    </p>
                    <div class="mt-2 flex items-center gap-2">
                        <Spinner label="Fetching assessment" />
                        {move || match errors.get().get("risk").cloned() {
                            Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }
                                .into_any(),
                            None => ().into_any(),
                        }}
                    </div>
                </div>
            }
            .into_any(),
        }
        }
    };

    let stats_loading = move || stats.get().is_none() && !errors.get().contains_key("stats");
    let risk_loading = move || risk.get().is_none() && !errors.get().contains_key("risk");

    let kpi_net_flow = move || {
        if stats_loading() {
            "—".to_string()
        } else {
            stats
                .get()
                .map(|value| format_eth_value(value.net_flow_eth.or(Some(value.eth_balance))))
                .unwrap_or_else(|| "—".to_string())
        }
    };
    let kpi_total_in = move || {
        if stats_loading() {
            "—".to_string()
        } else {
            stats
                .get()
                .map(|value| format_eth_value(Some(value.eth_received)))
                .unwrap_or_else(|| "—".to_string())
        }
    };
    let kpi_total_out = move || {
        if stats_loading() {
            "—".to_string()
        } else {
            stats
                .get()
                .map(|value| format_eth_value(Some(value.eth_sent)))
                .unwrap_or_else(|| "—".to_string())
        }
    };
    let kpi_transactions = move || {
        if stats_loading() {
            "—".to_string()
        } else {
            let count = stats
                .get()
                .map(|value| value.total_transactions)
                .unwrap_or_else(|| transactions.get().map(|txs| txs.len() as i64).unwrap_or(0));
            count.to_string()
        }
    };
    let kpi_detections = move || {
        if risk_loading() {
            "—".to_string()
        } else {
            risk.get()
                .map(|value| value.detection_count.to_string())
                .unwrap_or_else(|| "—".to_string())
        }
    };
    let detections_value = move || risk.get().map(|value| value.detection_count).unwrap_or(0);
    let detections_tone = move || {
        if detections_value() > 0 {
            "hazard"
        } else {
            "dim"
        }
    };

    let verdict_card = move || {
        match risk.get() {
        Some(result) => view! { <WalletVerdict result=result /> }.into_any(),
        None => match errors.get().get("risk").cloned() {
            Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }.into_any(),
            None => {
                view! { <div class="flex items-center gap-2"><Spinner label="Fetching assessment" /></div> }
                    .into_any()
            }
        },
    }
    };

    let panel_card = move || match risk.get() {
        Some(result) => view! { <WalletPanel result=result /> }.into_any(),
        None => ().into_any(),
    };

    let mix_card = move || {
        match network.get() {
        Some(net) => view! { <WalletCounterpartyMix network=net /> }.into_any(),
        None => match errors.get().get("network").cloned() {
            Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }.into_any(),
            None => {
                view! { <div class="flex items-center gap-2"><Spinner label="Loading network" /></div> }
                    .into_any()
            }
        },
    }
    };

    let flow_card = move || match network.get() {
        Some(net) => view! { <WalletFlowGraph network=net /> }.into_any(),
        None => match errors.get().get("network").cloned() {
            Some(message) => {
                view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }.into_any()
            }
            None => view! {
                <div class="flex items-center justify-center gap-2 py-10">
                    <Spinner label="Loading network" />
                </div>
            }
            .into_any(),
        },
    };

    let transactions_card = move || match transactions.get() {
        Some(txs) => view! { <WalletTransactions transactions=txs /> }.into_any(),
        None => match errors.get().get("transactions").cloned() {
            Some(message) => {
                view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }.into_any()
            }
            None => view! {
                <div class="flex items-center justify-center gap-2 py-10">
                    <Spinner label="Loading transactions" />
                </div>
            }
            .into_any(),
        },
    };

    let network_tab = move || match network.get() {
        Some(net) => view! {
            <div class="flex flex-col gap-4">
                <WalletNetworkGraph network=net.clone() />
                <WalletNetworkFindings network=net />
            </div>
        }
        .into_any(),
        None => match errors.get().get("network").cloned() {
            Some(message) => {
                view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }.into_any()
            }
            None => view! {
                <div class="flex items-center justify-center gap-2 py-10">
                    <Spinner label="Loading network" />
                </div>
            }
            .into_any(),
        },
    };

    let deep_scan_tab = move || {
        if risk.get().is_none() && !errors.get().contains_key("risk") {
            return view! {
                <div class="flex items-center justify-center gap-2 py-10">
                    <Spinner label="Loading assessment" />
                </div>
            }
            .into_any();
        }
        let details: Option<DeepScanData> = risk
            .get()
            .and_then(|result| result.details)
            .and_then(|details| details.deep_scan)
            .flatten();
        view! { <WalletDeepScan details=details /> }.into_any()
    };

    let scan_button = move || {
        let busy = scanning.get();
        view! {
            <Button
                variant="default"
                size="sm"
                disabled=busy
                on_click=Callback::new(move |_: web_sys::MouseEvent| {
                    run_wallet_scan(
                        &address_scan,
                        &chain_scan,
                        true,
                        scanning,
                        risk,
                        stats,
                        balance,
                        transactions,
                        network,
                        errors,
                        toast_scan.clone(),
                    );
                })
            >
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                {"Run scan"}
            </Button>
        }
        .into_any()
    };

    let block_button = move || {
        let busy = action_busy.get().as_deref() == Some("block");
        let label = if busy { "Blocking…" } else { "Block" };
        view! {
            <Button
                variant="destructive"
                size="sm"
                disabled=busy
                on_click=Callback::new(move |_: web_sys::MouseEvent| {
                    wallet_status_action(
                        address_block.clone(),
                        chain_block.clone(),
                        "block",
                        risk,
                        stats,
                        balance,
                        transactions,
                        network,
                        errors,
                        action_busy,
                        toast_block.clone(),
                    );
                })
            >
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                {label}
            </Button>
        }
        .into_any()
    };

    let escalate_button = move || {
        let busy = action_busy.get().as_deref() == Some("escalate");
        let label = if busy { "Escalating…" } else { "Escalate" };
        view! {
            <Button
                variant="outline"
                size="sm"
                disabled=busy
                on_click=Callback::new(move |_: web_sys::MouseEvent| {
                    wallet_status_action(
                        address_escalate.clone(),
                        chain_escalate.clone(),
                        "escalate",
                        risk,
                        stats,
                        balance,
                        transactions,
                        network,
                        errors,
                        action_busy,
                        toast_escalate.clone(),
                    );
                })
            >
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                {label}
            </Button>
        }
        .into_any()
    };

    view! {
        <main class="wallet-page app-main min-h-0 min-w-0 bg-canvas px-4 py-5 text-phosphor md:px-6">
            <div class="mx-auto flex w-full max-w-[1440px] flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <nav class="flex items-center gap-2 text-[12.5px] text-dim" aria-label="Breadcrumb">
                        <a href=back_href class="-mx-1 px-1 py-1 transition-colors hover:text-phosphor">"Sentinel"</a>
                        <IconChevronRight class="h-3.5 w-3.5 text-ghost" />
                        <span class="text-phosphor">"Wallet intelligence"</span>
                    </nav>
                    <a
                        href=back_href
                        class="-my-1 inline-flex items-center gap-1.5 px-1 py-1.5 text-[12.5px] text-dim transition-colors hover:text-phosphor"
                    >
                        <IconArrowLeft class="h-3.5 w-3.5" />
                        {"Back to dashboard"}
                    </a>
                </div>

                {header_view}

                <div class="flex flex-wrap items-center gap-2">
                    {scan_button()}
                    {block_button()}
                    {escalate_button()}
                </div>

                <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                    <KpiCard label="Net flow".to_string() value=move || kpi_net_flow() unit="ETH" tone="dim" />
                    <KpiCard label="Total in".to_string() value=move || kpi_total_in() unit="ETH" />
                    <KpiCard label="Total out".to_string() value=move || kpi_total_out() unit="ETH" />
                    <KpiCard label="Transactions".to_string() value=move || kpi_transactions() tone="dim" />
                    <KpiCard label="Detections".to_string() value=move || kpi_detections() tone=detections_tone() />
                </div>

                <Tabs default_value="overview".to_string()>
                    <TabsList class="w-full flex-wrap justify-start gap-1">
                        <TabsTrigger value="overview".to_string()>"Overview"</TabsTrigger>
                        <TabsTrigger value="transactions".to_string()>"Transactions"</TabsTrigger>
                        <TabsTrigger value="network".to_string()>"Network"</TabsTrigger>
                        <TabsTrigger value="deep_scan".to_string()>"Deep scan"</TabsTrigger>
                    </TabsList>

                    <TabsContent value="overview".to_string() class="mt-4">
                        <div class="flex flex-col gap-4">
                            <div class="flex flex-wrap items-center gap-2">
                                {move || match errors.get().get("scan").cloned() {
                                    Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }
                                        .into_any(),
                                    None => ().into_any(),
                                }}
                                {move || match errors.get().get("action").cloned() {
                                    Some(message) => view! { <p class="text-[12.5px] text-hazard-text">{message}</p> }
                                        .into_any(),
                                    None => ().into_any(),
                                }}
                            </div>
                            {verdict_card}
                            {panel_card}
                            {mix_card}
                            {flow_card}
                        </div>
                    </TabsContent>

                    <TabsContent value="transactions".to_string() class="mt-4">
                        {transactions_card}
                    </TabsContent>

                    <TabsContent value="network".to_string() class="mt-4">
                        {network_tab}
                    </TabsContent>

                    <TabsContent value="deep_scan".to_string() class="mt-4">
                        {deep_scan_tab}
                    </TabsContent>
                </Tabs>
            </div>
        </main>
    }
    .into_any()
}

// ---------------------------------------------------------------------------
// Case insight
// ---------------------------------------------------------------------------

/// `GET /api/cases/{txHash}/history` payload — mirrors the TS types.
#[derive(Debug, Clone, Deserialize)]
struct CaseTransaction {
    #[serde(default)]
    tx_hash: Option<String>,
    #[serde(default)]
    from_address: Option<String>,
    #[serde(default)]
    to_address: Option<String>,
    #[serde(default)]
    value_wei: Option<String>,
    #[serde(default)]
    value_eth: Option<f64>,
    #[serde(default)]
    block_number: Option<i64>,
    #[serde(default)]
    timestamp: Option<String>,
    #[serde(default)]
    risk_score: Option<f64>,
    #[serde(default)]
    is_flagged: Option<bool>,
    #[serde(default)]
    flag_reason: Option<String>,
    #[serde(default)]
    chain_id: Option<String>,
    #[serde(default)]
    gas_used: Option<i64>,
    #[serde(default)]
    status: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
struct CaseHistoryItem {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    action: Option<String>,
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    analyst_id: Option<String>,
    #[serde(default)]
    note: Option<String>,
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct CaseHistoryResponse {
    #[serde(default)]
    tx_hash: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    assigned_to: Option<String>,
    #[serde(default)]
    transaction: Option<Option<CaseTransaction>>,
    #[serde(default)]
    history: Vec<CaseHistoryItem>,
}

#[derive(Debug, Clone)]
enum CaseFetchError {
    Http(u16),
    Transport(String),
    Parse(String),
}

impl CaseFetchError {
    fn message(&self) -> String {
        match self {
            CaseFetchError::Http(status) => format!("Failed to fetch case history (HTTP {status})"),
            CaseFetchError::Transport(message) => message.clone(),
            CaseFetchError::Parse(message) => message.clone(),
        }
    }
}

async fn fetch_case_history(tx_hash: &str) -> Result<CaseHistoryResponse, CaseFetchError> {
    let init = api::json_init("GET", None).map_err(CaseFetchError::Transport)?;
    let res = api::fetch_api(&format!("/api/cases/{tx_hash}/history"), init)
        .await
        .map_err(CaseFetchError::Transport)?;
    if !res.ok() {
        return Err(CaseFetchError::Http(res.status()));
    }
    let payload = response_json(&res).await.map_err(CaseFetchError::Parse)?;
    serde_json::from_value(payload)
        .map_err(|e| CaseFetchError::Parse(format!("invalid case history payload: {e}")))
}

#[derive(Debug, Clone)]
enum CaseLoad {
    Loading,
    NotFound,
    Error(String),
    Ready(CaseHistoryResponse),
}

fn reload_case_history(
    tx_hash: String,
    load_state: RwSignal<CaseLoad>,
    action_result: RwSignal<Option<serde_json::Value>>,
    action_error: RwSignal<Option<String>>,
) {
    load_state.set(CaseLoad::Loading);
    action_result.set(None);
    action_error.set(None);
    spawn_local(async move {
        match fetch_case_history(&tx_hash).await {
            Ok(value) => load_state.set(CaseLoad::Ready(value)),
            Err(CaseFetchError::Http(404)) => load_state.set(CaseLoad::NotFound),
            Err(err) => load_state.set(CaseLoad::Error(err.message())),
        }
    });
}

/// `POST /api/cases/{txHash}/action` with `{action, notes}`. On success the
/// response is shown and the history is reloaded; the caller reports errors.
fn apply_case_action(
    tx_hash: String,
    action_value: String,
    notes_value: String,
    acting: RwSignal<Option<String>>,
    action_result: RwSignal<Option<serde_json::Value>>,
    action_error: RwSignal<Option<String>>,
    reload: Callback<()>,
    toast: ToastContext,
) {
    if acting.get().is_some() {
        return;
    }
    acting.set(Some(action_value.clone()));
    action_result.set(None);
    action_error.set(None);
    spawn_local(async move {
        let body = json!({ "action": action_value, "notes": notes_value });
        let result = match api::json_init("POST", Some(body)) {
            Ok(init) => match api::fetch_api_mutate(&format!("/api/cases/{tx_hash}/action"), init)
                .await
            {
                Ok(res) => {
                    if res.ok() {
                        match response_json(&res).await {
                            Ok(value) => Ok(value),
                            Err(message) => Err(format!("Action response parse failed: {message}")),
                        }
                    } else {
                        let body = response_json(&res).await.unwrap_or(json!({}));
                        Err(api::extract_error_message(
                            &body,
                            &format!("Action failed (HTTP {})", res.status()),
                        ))
                    }
                }
                Err(message) => Err(message),
            },
            Err(message) => Err(message),
        };
        match result {
            Ok(_) => {
                toast
                    .push
                    .run(("Case action recorded".to_string(), ToastTone::Success));
                reload.run(());
            }
            Err(message) => action_error.set(Some(message)),
        }
        acting.set(None);
    });
}

fn status_tone(status: Option<&str>) -> &'static str {
    match status.unwrap_or("").to_uppercase().as_str() {
        "FRAUD" => "critical",
        "VERIFIED" => "safe",
        "IGNORED" => "outline",
        _ => "high",
    }
}

fn risk_tier(score: Option<f64>) -> (String, &'static str) {
    let score = score.unwrap_or(0.0);
    let pct = if score <= 1.0 { score * 100.0 } else { score };
    if pct >= 80.0 {
        ("CRITICAL".to_string(), "critical")
    } else if pct >= 50.0 {
        ("HIGH".to_string(), "high")
    } else if pct >= 20.0 {
        ("MEDIUM".to_string(), "medium")
    } else {
        ("LOW".to_string(), "low")
    }
}

fn on_chain_status(status: Option<i64>) -> &'static str {
    match status {
        Some(0) => "Failed",
        Some(1) => "Success",
        _ => "Confirmed",
    }
}

#[component]
pub fn CaseInsightPage() -> impl IntoView {
    let params = use_params_map();
    let toast = use_toast();

    let tx_hash = params.get().get("txHash").unwrap_or_default();
    let back_href = "/reporting/dashboard?feature=5";

    let load_state = RwSignal::new(CaseLoad::Loading);
    let action = RwSignal::new("approve".to_string());
    let notes = RwSignal::new(String::new());
    let acting = RwSignal::new(None::<String>);
    let action_result = RwSignal::new(None::<serde_json::Value>);
    let action_error = RwSignal::new(None::<String>);

    {
        let tx_hash = tx_hash.clone();
        Effect::new(move |_| {
            if tx_hash.is_empty() {
                load_state.set(CaseLoad::NotFound);
                return;
            }
            reload_case_history(tx_hash.clone(), load_state, action_result, action_error);
        });
    }

    view! {
        <main class="console-page min-h-0 bg-canvas p-3 text-phosphor md:p-5">
            <div class="mx-auto flex w-full max-w-[1200px] flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.75rem] uppercase tracking-[0.08em]">
                    <div class="flex items-center gap-1.5 text-ghost">
                        <a href=back_href class="-mx-1 px-1 py-1 transition-colors hover:text-hazard-text">"Dashboard"</a>
                        <span>{"/"}</span>
                        <span class="text-dim">"Case insight"</span>
                    </div>
                    <a
                        href=back_href
                        class="inline-flex items-center gap-1.5 border border-frame px-2.5 py-1.5 text-ghost transition-colors hover:border-hazard-hair hover:text-hazard-text"
                    >
                        <IconArrowLeft class="h-3 w-3" />
                        {"Back to context"}
                    </a>
                </div>

                {move || {
                    // Cloned for the retry callback so this reactive closure
                    // stays `Fn` — it re-runs on every `load_state` change.
                    let retry_tx = tx_hash.clone();
                    match load_state.get() {
                    CaseLoad::Loading => view! {
                        <div class="flex items-center justify-center py-20">
                            <Spinner label="Loading case…" />
                        </div>
                    }
                    .into_any(),
                    CaseLoad::NotFound => view! {
                        <>
                            <Empty message="No case found for this hash — check the transaction hash and try again.".to_string() />
                            <div class="flex justify-center">
                                <a href=back_href class=button_class("outline", "sm", None)>
                                    {"Back to dashboard"}
                                </a>
                            </div>
                        </>
                    }
                    .into_any(),
                    CaseLoad::Error(message) => view! {
                        <>
                            {error_box(message.clone())}
                            <div class="flex justify-center">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    on_click=Callback::new(move |_: web_sys::MouseEvent| {
                                        reload_case_history(
                                            retry_tx.clone(),
                                            load_state,
                                            action_result,
                                            action_error,
                                        );
                                    })
                                >
                                    {"Retry"}
                                </Button>
                            </div>
                        </>
                    }
                    .into_any(),
                    CaseLoad::Ready(data) => {
                        // The payload is static once loaded — derive plain
                        // locals so no view closure captures owned data.
                        // `action_tx` / `action_toast` are owned arm locals so
                        // the apply-action closure below can take them by
                        // value without moving the page closure's captures.
                        let action_tx = tx_hash.clone();
                        let action_toast = toast.clone();
                        let tx_hash_text = data.tx_hash.clone().unwrap_or_default();
                        let status_text = data.status.clone().unwrap_or_else(|| "PENDING".to_string());
                        let status_variant = status_tone(Some(status_text.as_str()));
                        let status_badge = status_text.clone();
                        let status_action = status_text.clone();
                        let assigned_text = data
                            .assigned_to
                            .clone()
                            .unwrap_or_else(|| "Unassigned".to_string());
                        let history = data.history.clone();
                        let history_count = history.len().to_string();
                        let history_empty = history.is_empty();
                        let tx = data.transaction.flatten();
                        let chain_id = tx.as_ref().and_then(|tx| tx.chain_id.clone());
                        let chain_badge: AnyView = match chain_id {
                            Some(chain_id) => view! { <Badge variant="outline">{chain_id}</Badge> }
                                .into_any(),
                            None => ().into_any(),
                        };
                        let risk_score = tx.as_ref().and_then(|tx| tx.risk_score).unwrap_or(0.0);
                        let score_pct = if risk_score <= 1.0 { risk_score * 100.0 } else { risk_score };
                        let score_text = format!("{score_pct:.1}");
                        let score_tone: &'static str = if score_pct > 50.0 { "hazard" } else { "default" };
                        let (tier_label, tier_variant) = risk_tier(tx.as_ref().and_then(|tx| tx.risk_score));
                        let overview_zone: AnyView = match tx {
                            Some(tx) => {
                                let from_text = tx
                                    .from_address
                                    .clone()
                                    .unwrap_or_else(|| "-".to_string());
                                let to_text = tx
                                    .to_address
                                    .clone()
                                    .unwrap_or_else(|| "-".to_string());
                                let value_text = tx
                                    .value_eth
                                    .map(|value| format!("{value:.4} ETH"))
                                    .unwrap_or_else(|| "-".to_string());
                                let wei_text = tx
                                    .value_wei
                                    .filter(|wei| !wei.is_empty())
                                    .map(|wei| format!("{wei} wei"));
                                let block_text = tx
                                    .block_number
                                    .map(|block| format!("#{block}"))
                                    .unwrap_or_else(|| "-".to_string());
                                let time_text = format_date_time(tx.timestamp.as_deref());
                                let flagged = tx.is_flagged.unwrap_or(false);
                                let flag_tone: &'static str = if flagged {
                                    "text-hazard-text"
                                } else {
                                    "text-dim"
                                };
                                let flag_label = if flagged {
                                    "Flagged"
                                } else {
                                    "No anomaly detected"
                                };
                                let reason_text = tx
                                    .flag_reason
                                    .filter(|reason| !reason.is_empty())
                                    .map(|reason| format!("({reason})"));
                                let onchain_text = on_chain_status(tx.status);
                                let onchain_tone: &'static str = if tx.status == Some(0) {
                                    "text-hazard-text"
                                } else {
                                    "text-phosphor"
                                };
                                let gas_text = tx.gas_used.map(|gas| format!("Gas used: {gas}"));
                                view! {
                                    <Zone label="TRANSACTION OVERVIEW">
                                        <ZoneBody>
                                            <div class="grid gap-px bg-frame sm:grid-cols-2">
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"From address"</span>
                                                    <p class="mt-1 break-all font-mono text-[0.72rem] text-phosphor">
                                                        {from_text}
                                                    </p>
                                                </div>
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"To address"</span>
                                                    <p class="mt-1 break-all font-mono text-[0.72rem] text-phosphor">
                                                        {to_text}
                                                    </p>
                                                </div>
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"Value"</span>
                                                    <div class="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                                                        <span class="font-mono text-[0.72rem] font-bold text-phosphor">
                                                            {value_text}
                                                        </span>
                                                        {match &wei_text {
                                                            Some(wei) => view! { <span class="truncate font-mono text-[0.74rem] text-ghost">{wei.clone()}</span> }
                                                                .into_any(),
                                                            None => ().into_any(),
                                                        }}
                                                    </div>
                                                </div>
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"Block & time"</span>
                                                    <div class="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                                                        <span class="font-mono text-[0.72rem] text-phosphor">
                                                            {block_text}
                                                        </span>
                                                        <span class="font-mono text-[0.74rem] text-dim">
                                                            {time_text}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"Risk status"</span>
                                                    <div class="mt-1 flex flex-wrap items-center justify-between gap-2">
                                                        <span class=format!("inline-flex items-center gap-1.5 font-mono text-[0.72rem] {flag_tone}")>
                                                            {flag_label}
                                                        </span>
                                                        {match &reason_text {
                                                            Some(reason) => view! { <span class="font-mono text-[0.74rem] text-ghost">{reason.clone()}</span> }
                                                                .into_any(),
                                                            None => ().into_any(),
                                                        }}
                                                    </div>
                                                </div>
                                                <div class="bg-panel p-2.5">
                                                    <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">"On-chain status"</span>
                                                    <div class="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[0.72rem]">
                                                        <span class=onchain_tone>
                                                            {onchain_text}
                                                        </span>
                                                        {match &gas_text {
                                                            Some(gas) => view! { <span class="text-[0.74rem] text-ghost">{gas.clone()}</span> }
                                                                .into_any(),
                                                            None => ().into_any(),
                                                        }}
                                                    </div>
                                                </div>
                                            </div>
                                            <div class="mt-3 max-w-sm">
                                                <Hazbar value=score_pct label="Case hazard" />
                                            </div>
                                        </ZoneBody>
                                    </Zone>
                                }
                                .into_any()
                            }
                            None => view! {
                                <Zone label="TRANSACTION OVERVIEW">
                                    <ZoneBody>
                                        <Empty message="No transaction record found for this hash".to_string() />
                                    </ZoneBody>
                                </Zone>
                            }
                            .into_any(),
                        };
                        view! {
                            <div class="flex flex-col gap-4">
                                <Zone label="CASE">
                                    <ZoneBody class="flex flex-wrap items-start justify-between gap-3">
                                        <div class="min-w-0">
                                            <h1 class="text-phosphor">"Case Drill-down"</h1>
                                            <div class="mt-2 flex items-center gap-2">
                                                <span class="truncate font-mono text-[0.72rem] text-ghost">
                                                    {tx_hash_text}
                                                </span>
                                            </div>
                                        </div>
                                        {chain_badge}
                                    </ZoneBody>
                                </Zone>

                                <ZoneGrid cols=4>
                                    <ZoneCell>
                                        <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Status"</span>
                                        <div class="mt-2">
                                            <Badge variant=status_variant>{status_badge}</Badge>
                                        </div>
                                    </ZoneCell>
                                    <ZoneCell>
                                        <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Assigned to"</span>
                                        <p class="mt-2 break-all font-mono text-[0.72rem] leading-relaxed text-phosphor">
                                            {assigned_text}
                                        </p>
                                    </ZoneCell>
                                    <ZoneCell>
                                        <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Risk score"</span>
                                        <div class="mt-2 flex items-baseline justify-between gap-2">
                                            <Readout value=score_text.clone() unit="%" tone=score_tone />
                                            <Badge variant=tier_variant>{tier_label}</Badge>
                                        </div>
                                    </ZoneCell>
                                    <ZoneCell>
                                        <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"History items"</span>
                                        <Readout value=history_count.clone() class="mt-2" />
                                    </ZoneCell>
                                </ZoneGrid>

                                <Zone label="ANALYST ACTIONS">
                                    <ZoneBody class="flex flex-col gap-3">
                                        <div class="flex flex-wrap items-center gap-2">
                                            <select
                                                class="terminal-input"
                                                on:change=move |ev| {
                                                    if let Some(target) = ev.target().and_then(|t| t.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                                        action.set(target.value());
                                                    }
                                                }
                                            >
                                                <option value="approve">"Approve"</option>
                                                <option value="reject">"Reject"</option>
                                                <option value="escalate">"Escalate"</option>
                                            </select>
                                            <Input
                                                value=notes.get()
                                                on_change=Callback::new(move |value| notes.set(value))
                                                placeholder="Investigation note (optional)"
                                                class="min-w-0"
                                            />
                                            {move || {
                                                let busy = acting.get().is_some();
                                                let label = if busy { "Applying…" } else { "Apply action" };
                                                // Fresh owned locals per run — the click
                                                // callback takes these by value, which
                                                // keeps this reactive closure `Fn`.
                                                let click_tx = action_tx.clone();
                                                let click_toast = action_toast.clone();
                                                view! {
                                                    <Button
                                                        variant="default"
                                                        size="sm"
                                                        disabled=busy
                                                        on_click=Callback::new(move |_: web_sys::MouseEvent| {
                                                            let reload_tx = click_tx.clone();
                                                            apply_case_action(
                                                                click_tx.clone(),
                                                                action.get(),
                                                                notes.get(),
                                                                acting,
                                                                action_result,
                                                                action_error,
                                                                Callback::new(move |_| {
                                                                    reload_case_history(
                                                                        reload_tx.clone(),
                                                                        load_state,
                                                                        action_result,
                                                                        action_error,
                                                                    );
                                                                }),
                                                                click_toast.clone(),
                                                            );
                                                        })
                                                    >
                                                        {if busy {
                                                            view! { <Spinner /> }.into_any()
                                                        } else {
                                                            ().into_any()
                                                        }}
                                                        {label}
                                                    </Button>
                                                }
                                                .into_any()
                                            }}
                                        </div>
                                        {move || match action_error.get() {
                                            Some(message) => view! {
                                                <p class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 font-mono text-[0.72rem] text-hazard-text">
                                                    {message}
                                                </p>
                                            }
                                            .into_any(),
                                            None => ().into_any(),
                                        }}
                                        {move || match action_result.get() {
                                            Some(value) => view! {
                                                <pre class="max-h-[60vh] overflow-auto border border-frame bg-deck p-2 font-mono text-[0.75rem] text-dim">
                                                    {serde_json::to_string_pretty(&value).unwrap_or_else(|_| value.to_string())}
                                                </pre>
                                            }
                                            .into_any(),
                                            None => ().into_any(),
                                        }}
                                    </ZoneBody>
                                </Zone>

                                {overview_zone}

                                <Zone label="CASE TIMELINE">
                                    <ZoneBody class="p-0">
                                        {if history_empty {
                                            view! {
                                                <div class="px-4 py-8 text-center">
                                                    <p class="mt-2 font-mono text-[0.74rem] uppercase tracking-[0.06em] text-phosphor">
                                                        {"No action history"}
                                                    </p>
                                                    <p class="mx-auto mt-1 max-w-md font-mono text-[0.7rem] leading-relaxed text-ghost">
                                                        {format!(
                                                            "Case is {} — no analyst has classified it yet. Use the actions above to record a decision.", status_action
                                                        )}
                                                    </p>
                                                </div>
                                            }
                                            .into_any()
                                        } else {
                                            view! {
                                                <div>
                                                    {history.into_iter().map(|entry| {
                                                        let tone = status_tone(entry.state.as_deref());
                                                        let state = entry.state.clone().unwrap_or_else(|| "PENDING".to_string());
                                                        let analyst = entry.analyst_id.clone().unwrap_or_else(|| "System".to_string());
                                                        let action_text = entry.action.clone().unwrap_or_else(|| "-".to_string());
                                                        let time_text = format_date_time(entry.created_at.as_deref());
                                                        let note_text = entry.note.clone();
                                                        view! {
                                                            <div class="border-b border-hair px-3 py-2.5 last:border-b-0">
                                                                <div class="flex flex-wrap items-center justify-between gap-2">
                                                                    <span class="inline-flex items-center gap-1.5 font-mono text-[0.72rem] uppercase tracking-[0.05em] text-phosphor">
                                                                        {action_text}
                                                                    </span>
                                                                    <Badge variant=tone>{state}</Badge>
                                                                </div>
                                                                <div class="mt-1.5 flex flex-wrap items-center gap-4 font-mono text-[0.74rem] uppercase tracking-[0.06em] text-ghost">
                                                                    <span>
                                                                        {"Analyst: "}<span class="text-dim">{analyst}</span>
                                                                    </span>
                                                                    <span>{time_text}</span>
                                                                </div>
                                                                {match note_text {
                                                                    Some(note) if !note.is_empty() => view! {
                                                                        <div class="mt-1.5 border-l-2 border-frame bg-deck px-2 py-1.5 font-mono text-[0.7rem] text-dim">
                                                                            {note}
                                                                        </div>
                                                                    }
                                                                    .into_any(),
                                                                    _ => ().into_any(),
                                                                }}
                                                            </div>
                                                        }
                                                    }).collect_view()}
                                                </div>
                                            }
                                            .into_any()
                                        }}
                                    </ZoneBody>
                                </Zone>

                                <div class="flex items-center gap-1.5 border border-frame bg-panel px-3 py-2 font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">
                                    {"Evidence chain // append-only"}
                                </div>
                            </div>
                        }
                        .into_any()
                    }
                    }
                }
                }
            </div>
        </main>
    }
}

// ---------------------------------------------------------------------------
// Policy insight
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
enum PolicyLoad {
    Loading,
    Error(String),
    Ready(Vec<api::PolicyRule>),
}

/// `GET /api/ops/compliance/policy-rules` → the `{items}` array.
async fn fetch_policy_rules() -> Result<Vec<api::PolicyRule>, String> {
    let init = api::json_init("GET", None)?;
    let res = api::fetch_api("/api/ops/compliance/policy-rules", init).await?;
    if !res.ok() {
        let body = response_json(&res).await.unwrap_or(json!({}));
        return Err(api::extract_error_message(
            &body,
            &format!("Failed to fetch policy rules (HTTP {})", res.status()),
        ));
    }
    let payload = response_json(&res).await?;
    let items = payload
        .get("items")
        .and_then(|value| value.as_array())
        .cloned()
        .unwrap_or_default();
    serde_json::from_value(serde_json::Value::Array(items))
        .map_err(|e| format!("invalid policy rules payload: {e}"))
}

fn reload_policies(load_state: RwSignal<PolicyLoad>) {
    load_state.set(PolicyLoad::Loading);
    spawn_local(async move {
        match fetch_policy_rules().await {
            Ok(rules) => load_state.set(PolicyLoad::Ready(rules)),
            Err(message) => load_state.set(PolicyLoad::Error(message)),
        }
    });
}

fn switch_row(label: &str, on: bool) -> impl IntoView + use<'_> {
    let variant = if on { "critical" } else { "outline" };
    let state = if on { "On" } else { "Off" };
    view! {
        <div class="flex items-center justify-between gap-2 border-b border-hair px-3 py-2 last:border-b-0">
            <span class="font-mono text-[0.72rem] uppercase tracking-[0.05em] text-dim">{label}</span>
            <Badge variant=variant>{state}</Badge>
        </div>
    }
}

#[component]
pub fn PolicyInsightPage() -> impl IntoView {
    let params = use_params_map();

    let policy_id = params.get().get("policyId").unwrap_or_default();
    let back_href = "/reporting/dashboard?feature=7";

    let load_state = RwSignal::new(PolicyLoad::Loading);

    Effect::new(move |_| {
        reload_policies(load_state);
    });

    view! {
        <main class="console-page min-h-0 bg-canvas p-3 text-phosphor md:p-5">
            <div class="mx-auto flex w-full max-w-[1200px] flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.75rem] uppercase tracking-[0.08em]">
                    <div class="flex items-center gap-1.5 text-ghost">
                        <a href=back_href class="-mx-1 px-1 py-1 transition-colors hover:text-hazard-text">"Dashboard"</a>
                        <span>{"/"}</span>
                        <span class="text-dim">"Policy insight"</span>
                    </div>
                    <a
                        href=back_href
                        class="inline-flex items-center gap-1.5 border border-frame px-2.5 py-1.5 text-ghost transition-colors hover:border-hazard-hair hover:text-hazard-text"
                    >
                        <IconArrowLeft class="h-3 w-3" />
                        {"Back to context"}
                    </a>
                </div>

                {move || match load_state.get() {
                    PolicyLoad::Loading => view! {
                        <div class="flex items-center justify-center py-20">
                            <Spinner label="Loading policy…" />
                        </div>
                    }
                    .into_any(),
                    PolicyLoad::Error(message) => view! {
                        <>
                            {error_box(message.clone())}
                            <div class="flex justify-center">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    on_click=Callback::new(move |_: web_sys::MouseEvent| {
                                        reload_policies(load_state)
                                    })
                                >
                                    {"Retry"}
                                </Button>
                            </div>
                        </>
                    }
                    .into_any(),
                    PolicyLoad::Ready(rules) => {
                        match rules.iter().find(|rule| rule.id == policy_id).cloned() {
                            Some(rule) => {
                                // Static once loaded — plain locals only.
                                let rule_name = rule.rule_name.clone();
                                let policy_id_text = format!("Policy ID: {policy_id}");
                                let active_variant: &'static str = if rule.is_active { "live" } else { "outline" };
                                let active_label = if rule.is_active { "Active" } else { "Inactive" };
                                let yes_label = if rule.is_active { "Yes" } else { "No" };
                                let description = rule
                                    .description
                                    .clone()
                                    .unwrap_or_else(|| "No description".to_string());
                                let min_risk = rule.min_risk_score;
                                let priority_text = rule.priority.to_string();
                                let created_text = format!("Created: {}", format_date_time(rule.created_at.as_deref()));
                                let updated_text = format!("Updated: {}", format_date_time(rule.updated_at.as_deref()));
                                view! {
                                    <div class="flex flex-col gap-4">
                                        <Zone label="POLICY">
                                            <ZoneBody class="flex flex-wrap items-end justify-between gap-3">
                                                <div class="min-w-0">
                                                    <h1 class="truncate text-phosphor">{rule_name}</h1>
                                                    <p class="mt-1 truncate font-mono text-[0.7rem] text-ghost">
                                                        {policy_id_text}
                                                    </p>
                                                </div>
                                                <Badge variant=active_variant>{active_label}</Badge>
                                            </ZoneBody>
                                        </Zone>

                                        <Zone label="SUMMARY">
                                            <ZoneBody class="flex flex-col gap-3">
                                                <p class="font-mono text-[0.74rem] leading-relaxed text-dim">
                                                    {description}
                                                </p>
                                                <Hazbar value=min_risk label="Risk threshold" />
                                            </ZoneBody>
                                        </Zone>

                                        <ZoneGrid cols=3>
                                            <ZoneCell>
                                                <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Risk threshold"</span>
                                                <Readout value=min_risk.to_string() unit="SCORE" tone="hazard" class="mt-2" />
                                            </ZoneCell>
                                            <ZoneCell>
                                                <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Priority"</span>
                                                <Readout value=priority_text.clone() tone="dim" class="mt-2" />
                                            </ZoneCell>
                                            <ZoneCell>
                                                <span class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Active"</span>
                                                <div class="mt-2">
                                                    <Badge variant=active_variant>{yes_label}</Badge>
                                                </div>
                                            </ZoneCell>
                                        </ZoneGrid>

                                        <Zone label="CONTROL SWITCHES">
                                            <ZoneBody class="p-0">
                                                {switch_row("Block blacklisted", rule.block_blacklisted)}
                                                {switch_row("Block suspended", rule.block_suspended)}
                                                {switch_row("Notify on block", rule.notify_on_block)}
                                            </ZoneBody>
                                        </Zone>

                                        <div class="flex flex-wrap items-center justify-between gap-2 border border-frame bg-panel px-3 py-2 font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">
                                            <span>{created_text}</span>
                                            <span>{updated_text}</span>
                                        </div>
                                    </div>
                                }
                                .into_any()
                            }
                            None => view! {
                                <>
                                    <Empty message="Policy not found — check the policy ID".to_string() />
                                    <div class="flex justify-center">
                                        <a href=back_href class=button_class("outline", "sm", None)>
                                            {"Back to dashboard"}
                                        </a>
                                    </div>
                                </>
                            }
                            .into_any(),
                        }
                    }
                }}
            </div>
        </main>
    }
}
