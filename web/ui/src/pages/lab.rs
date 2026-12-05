//! `/lab` — fixture manager for synthetic scenarios. Deliberately a test/demo
//! surface, not a wallet-management product.

use leptos::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::json;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;

use crate::api;
use crate::components::button::Button;
use crate::components::zone::{Zone, ZoneBody};

#[derive(Debug, Clone, Deserialize, Default)]
struct ScenarioSummary {
    #[serde(default)]
    id: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    wallet_count: i64,
    #[serde(default)]
    transaction_count: i64,
    #[serde(default)]
    risky_wallet_count: i64,
    #[serde(default)]
    cluster_count: i64,
    #[serde(default)]
    cycle_count: i64,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct ScenarioList {
    #[serde(default)]
    items: Vec<ScenarioSummary>,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
struct ResetCounts {
    #[serde(default)]
    transactions: i64,
    #[serde(default)]
    wallets: i64,
    #[serde(default)]
    alerts: i64,
    #[serde(default)]
    blocked_transfers: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
struct LoadResult {
    #[serde(default)]
    scenario_id: String,
    #[serde(default)]
    reset: ResetCounts,
    #[serde(default)]
    created_wallets: i64,
    #[serde(default)]
    updated_wallets: i64,
    #[serde(default)]
    created_transactions: i64,
    #[serde(default)]
    skipped_transactions: i64,
}

fn metric(label: &str, value: impl Into<String>) -> impl IntoView {
    view! {
        <div class="flex flex-col gap-1 rounded-[18px] border border-frame bg-panel px-4 py-3">
            <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">{label.to_string()}</span>
            <span class="font-mono text-[20px] font-semibold text-phosphor">{value.into()}</span>
        </div>
    }
}

#[component]
pub fn LabPage() -> impl IntoView {
    let scenarios = RwSignal::new(Vec::<ScenarioSummary>::new());
    let selected = RwSignal::new(String::new());
    let busy = RwSignal::new(false);
    let error = RwSignal::new(None::<String>);
    let report = RwSignal::new(String::new());

    Effect::new(move |_| {
        spawn_local(async move {
            let list =
                api::fetch_json::<ScenarioList>("/api/ops/lab/scenarios", ScenarioList::default())
                    .await;
            if let Some(first) = list.items.first() {
                selected.set(first.id.clone());
            }
            scenarios.set(list.items);
        });
    });

    let post = Callback::new(move |reset: bool| {
        if busy.get_untracked() {
            return;
        }
        let scenario_id = selected.get_untracked();
        if scenario_id.is_empty() {
            error.set(Some("Choose a scenario first.".to_string()));
            return;
        }
        busy.set(true);
        error.set(None);
        spawn_local(async move {
            let path = if reset {
                format!("/api/ops/lab/scenarios/{scenario_id}/reset")
            } else {
                format!("/api/ops/lab/scenarios/{scenario_id}/load?reset=true")
            };
            match api::post_json::<serde_json::Value>(&path, json!({})).await {
                Ok(value) => report
                    .set(serde_json::to_string_pretty(&value).unwrap_or_else(|_| "{}".to_string())),
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    let wallet_address = RwSignal::new(String::new());
    let wallet_label = RwSignal::new(String::new());
    let wallet_risk = RwSignal::new("0".to_string());
    let wallet_status = RwSignal::new("active".to_string());
    let wallet_busy = RwSignal::new(false);
    let wallet_report = RwSignal::new(String::new());
    let wallet_error = RwSignal::new(None::<String>);

    let create_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address = wallet_address.get_untracked().trim().to_lowercase();
        if address.len() != 42 || !address.starts_with("0x") {
            wallet_error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if wallet_busy.get_untracked() {
            return;
        }
        wallet_busy.set(true);
        wallet_error.set(None);
        let label = wallet_label.get_untracked();
        let risk = wallet_risk.get_untracked().parse::<f64>().unwrap_or(0.0);
        let status = wallet_status.get_untracked();
        let scenario_id = selected.get_untracked();
        spawn_local(async move {
            let body = json!({
                "address": address,
                "label": if label.trim().is_empty() { serde_json::Value::Null } else { json!(label) },
                "entity_type": "Trader",
                "risk_score": risk,
                "account_status": status,
                "scenario_id": if scenario_id.is_empty() { serde_json::Value::Null } else { json!(scenario_id) },
            });
            match api::post_json::<serde_json::Value>("/api/wallets", body).await {
                Ok(value) => wallet_report
                    .set(serde_json::to_string_pretty(&value).unwrap_or_else(|_| "{}".to_string())),
                Err(message) => wallet_error.set(Some(message)),
            }
            wallet_busy.set(false);
        });
    });

    let update_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address = wallet_address.get_untracked().trim().to_lowercase();
        if address.len() != 42 || !address.starts_with("0x") {
            wallet_error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if wallet_busy.get_untracked() {
            return;
        }
        wallet_busy.set(true);
        wallet_error.set(None);
        let label = wallet_label.get_untracked();
        let risk = wallet_risk.get_untracked().parse::<f64>().unwrap_or(0.0);
        let status = wallet_status.get_untracked();
        spawn_local(async move {
            let body = json!({
                "label": if label.trim().is_empty() { serde_json::Value::Null } else { json!(label) },
                "risk_score": risk,
                "account_status": status,
            });
            match api::send_json::<serde_json::Value>(
                "PATCH",
                &format!("/api/wallets/{address}"),
                Some(body),
            )
            .await
            {
                Ok(value) => wallet_report
                    .set(serde_json::to_string_pretty(&value).unwrap_or_else(|_| "{}".to_string())),
                Err(message) => wallet_error.set(Some(message)),
            }
            wallet_busy.set(false);
        });
    });

    let delete_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address = wallet_address.get_untracked().trim().to_lowercase();
        if address.len() != 42 || !address.starts_with("0x") {
            wallet_error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if wallet_busy.get_untracked() {
            return;
        }
        wallet_busy.set(true);
        wallet_error.set(None);
        spawn_local(async move {
            match api::send_json::<serde_json::Value>(
                "DELETE",
                &format!("/api/wallets/{address}"),
                None,
            )
            .await
            {
                Ok(value) => wallet_report
                    .set(serde_json::to_string_pretty(&value).unwrap_or_else(|_| "{}".to_string())),
                Err(message) => wallet_error.set(Some(message)),
            }
            wallet_busy.set(false);
        });
    });

    let selected_summary = move || {
        let id = selected.get();
        scenarios
            .get()
            .into_iter()
            .find(|scenario| scenario.id == id)
    };

    view! {
        <main class="console-page app-main min-h-[100dvh] min-w-0 bg-canvas p-3 text-phosphor md:p-5">
            <div class="mx-auto flex w-full max-w-[1280px] min-w-0 flex-col gap-4">
                <header class="flex flex-wrap items-end justify-between gap-3">
                    <div class="min-w-0">
                        <p class="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-hazard-text">
                            "Sentinel // lab"
                        </p>
                        <h1 class="console-title mt-1">"Lab / Fixtures"</h1>
                        <p class="console-subtitle text-[12.5px]">
                            "Seed deterministic scenarios, reset them, and inspect what the engine sees."
                        </p>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <a class="btn-ghost btn-sm" href="/reporting/dashboard?feature=22">"Scan console"</a>
                        <a class="btn-ghost btn-sm" href="/user/exchange">"Wallet demo"</a>
                        <a class="btn-ghost btn-sm" href="/reporting/dashboard">"Back to overview"</a>
                    </div>
                </header>

                <p class="border border-frame bg-deck px-3 py-2 font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">
                    "Synthetic / test data — fixtures are not production evidence."
                </p>

                <Zone label="SCENARIO FIXTURES">
                    <ZoneBody class="flex flex-col gap-4">
                        <div class="flex flex-wrap items-end gap-2">
                            <label class="flex min-w-[240px] flex-1 flex-col gap-1">
                                <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Scenario"</span>
                                <select
                                    class="terminal-input min-w-0"
                                    prop:value=move || selected.get()
                                    on:change=move |ev| {
                                        if let Some(target) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                            selected.set(target.value());
                                        }
                                    }
                                >
                                    {move || scenarios.get().into_iter().map(|scenario| view! {
                                        <option value=scenario.id.clone()>{scenario.id.clone()}</option>
                                    }).collect_view()}
                                </select>
                            </label>
                            <Button
                                variant="default"
                                size="md"
                                disabled=busy.get()
                                on_click=Callback::new(move |_| post.run(false))
                            >
                                {move || if busy.get() { "Seeding…" } else { "Load scenario" }}
                            </Button>
                            <Button
                                variant="outline"
                                size="md"
                                disabled=busy.get()
                                on_click=Callback::new(move |_| post.run(true))
                            >
                                "Reset scenario"
                            </Button>
                        </div>

                        {move || error.get().map(|message| view! {
                            <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard-text">
                                {message}
                            </p>
                        })}

                        {move || selected_summary().map(|scenario| view! {
                            <div class="flex flex-col gap-3">
                                <p class="text-[12.5px] leading-relaxed text-dim">{scenario.description}</p>
                                <div class="grid grid-cols-2 gap-2 md:grid-cols-5">
                                    {metric("Wallets", scenario.wallet_count.to_string())}
                                    {metric("Transactions", scenario.transaction_count.to_string())}
                                    {metric("Expected risky", scenario.risky_wallet_count.to_string())}
                                    {metric("Clusters", scenario.cluster_count.to_string())}
                                    {metric("Cycles", scenario.cycle_count.to_string())}
                                </div>
                            </div>
                        })}

                        <div class="flex flex-col gap-2">
                            <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Last operation"</span>
                            <pre class="max-h-[320px] overflow-auto whitespace-pre-wrap rounded-[18px] border border-frame bg-white px-4 py-3 font-mono text-[0.62rem] leading-relaxed text-dim">{move || if report.get().is_empty() { "No operation yet.".to_string() } else { report.get() }}</pre>
                        </div>
                    </ZoneBody>
                </Zone>

                <Zone label="WALLET FIXTURE">
                    <ZoneBody class="flex flex-col gap-3">
                        <p class="text-[12.5px] leading-relaxed text-dim">
                            "Create or update a single fixture wallet. Delete is blocked while the wallet has transactions; reset its scenario instead."
                        </p>
                        <div class="grid gap-2 md:grid-cols-4">
                            <label class="flex flex-col gap-1 md:col-span-2">
                                <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Address"</span>
                                <input
                                    class="terminal-input min-w-0"
                                    placeholder="0x…"
                                    prop:value=move || wallet_address.get()
                                    on:input=move |ev| {
                                        if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                            wallet_address.set(input.value());
                                        }
                                    }
                                />
                            </label>
                            <label class="flex flex-col gap-1">
                                <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Label"</span>
                                <input
                                    class="terminal-input min-w-0"
                                    placeholder="Fixture wallet"
                                    prop:value=move || wallet_label.get()
                                    on:input=move |ev| {
                                        if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                            wallet_label.set(input.value());
                                        }
                                    }
                                />
                            </label>
                            <label class="flex flex-col gap-1">
                                <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Risk score"</span>
                                <input
                                    class="terminal-input min-w-0"
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.1"
                                    prop:value=move || wallet_risk.get()
                                    on:input=move |ev| {
                                        if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                            wallet_risk.set(input.value());
                                        }
                                    }
                                />
                            </label>
                            <label class="flex flex-col gap-1">
                                <span class="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">"Status"</span>
                                <select
                                    class="terminal-input min-w-0"
                                    prop:value=move || wallet_status.get()
                                    on:change=move |ev| {
                                        if let Some(target) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                            wallet_status.set(target.value());
                                        }
                                    }
                                >
                                    <option value="active">"active"</option>
                                    <option value="under_review">"under_review"</option>
                                    <option value="suspended">"suspended"</option>
                                    <option value="frozen">"frozen"</option>
                                </select>
                            </label>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            <Button variant="default" size="sm" disabled=wallet_busy.get() on_click=create_wallet.clone()>"Create"</Button>
                            <Button variant="secondary" size="sm" disabled=wallet_busy.get() on_click=update_wallet.clone()>"Update"</Button>
                            <Button variant="destructive" size="sm" disabled=wallet_busy.get() on_click=delete_wallet.clone()>"Delete"</Button>
                        </div>
                        {move || wallet_error.get().map(|message| view! {
                            <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard-text">
                                {message}
                            </p>
                        })}
                        <pre class="max-h-[240px] overflow-auto whitespace-pre-wrap rounded-[18px] border border-frame bg-white px-4 py-3 font-mono text-[0.62rem] leading-relaxed text-dim">{move || if wallet_report.get().is_empty() { "No wallet operation yet.".to_string() } else { wallet_report.get() }}</pre>
                    </ZoneBody>
                </Zone>

                <p class="font-mono text-[0.58rem] text-ghost">
                    "Evaluation runner and 100k load report arrive in Phase 3; this page only seeds and resets fixtures."
                </p>
            </div>
        </main>
    }
}
