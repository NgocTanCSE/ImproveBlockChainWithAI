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

//! Test workspace — the operator's manual test surface.
//!
//! One page, four groups, in the order an operator actually works: scan an
//! address, seed/evaluate a scenario, push a CSV batch, then fix the wallet
//! fixture the scan should recognise. The groups are anchor targets, so a long
//! report list never hides the next action.
//!
//! The panels themselves are reused, never copied: the scan console and the
//! batch upload read their state from `DashboardData`. This module only owns the
//! page composition plus the Lab state (scenario list, engine reports, wallet
//! fixtures) that used to live inside `pages/lab.rs`. `LabPage` renders this same
//! component, so `/lab` and `?feature=22` can never drift apart.

use gloo_timers::callback::Interval;
use leptos::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::json;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;

use crate::api;
use crate::components::badge::Badge;
use crate::components::button::Button;
use crate::components::empty::Empty;
use crate::components::panels::{batch_upload_zones, is_scan_address, scan_console_zone};
use crate::components::zone::{Zone, ZoneBody};
use crate::dashboard_data::DashboardData;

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

#[derive(Debug, Clone, Deserialize, Default)]
struct ReportItem {
    #[serde(default)]
    name: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    size_bytes: i64,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct ReportList {
    #[serde(default)]
    items: Vec<ReportItem>,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct ReportData {
    #[serde(default)]
    content: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct RunResult {
    #[serde(default)]
    report: serde_json::Value,
    #[serde(default)]
    markdown: String,
    #[serde(default)]
    markdown_name: String,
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

/// Last scenario write, kept as typed data so the UI can show readouts instead
/// of dumping the raw JSON envelope.
#[derive(Debug, Clone)]
enum ScenarioOp {
    Loaded(LoadResult),
    Reset(ResetCounts),
}

/// State the fixture form needs from the scenario runner: which scenario a new
/// wallet belongs to. Owned by `TestWorkspacePanel` so both groups read the same
/// selection (the old Lab form silently used the scenario selected above it).
#[derive(Clone, Copy)]
struct TestWorkspaceState {
    scenarios: RwSignal<Vec<ScenarioSummary>>,
    scenarios_loading: RwSignal<bool>,
    selected: RwSignal<String>,
}

fn fmt_size(bytes: i64) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.1} kB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

/// One metric tile. Mirrors the `Kpi` tile used by the dashboard panels without
/// pulling in its private helper.
fn metric(label: &str, value: impl Into<String>) -> impl IntoView {
    view! {
        <div class="flex flex-col gap-1 rounded-[18px] border border-frame bg-panel px-4 py-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_18px_40px_-28px_rgba(17,17,20,0.4)]">
            <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">{label.to_string()}</span>
            <span class="font-mono text-[20px] font-semibold text-phosphor">{value.into()}</span>
        </div>
    }
}

fn error_box(message: String) -> impl IntoView {
    view! {
        <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] leading-relaxed text-hazard-text">
            {message}
        </p>
    }
}

/// The whole Test workspace. `ConsoleShell` stays with the caller: the dashboard
/// already owns a shell on this route, and `/lab` mounts its own.
#[component]
pub fn TestWorkspacePanel(
    /// Section to bring into view on mount. The old Batch Upload tab linked to
    /// `?feature=9`; landing at the top of the page would hide the panel the
    /// operator asked for, so the tab hands its anchor down instead.
    #[prop(optional, into)]
    focus: Option<String>,
) -> impl IntoView {
    // `/lab` does not poll the dashboard, but the scan console and the batch
    // panel read `DashboardData`. Reuse the dashboard's store when it exists
    // (a scan survives the 2s poll) and create a local one on `/lab`, where a
    // missing context would otherwise panic the whole page.
    if use_context::<DashboardData>().is_none() {
        provide_context(DashboardData::new("ethereum"));
    }

    let scenarios = RwSignal::new(Vec::<ScenarioSummary>::new());
    let scenarios_loading = RwSignal::new(true);
    let selected = RwSignal::new(String::new());
    provide_context(TestWorkspaceState {
        scenarios,
        scenarios_loading,
        selected,
    });

    Effect::new(move |_| {
        spawn_local(async move {
            let list =
                api::fetch_json::<ScenarioList>("/api/ops/lab/scenarios", ScenarioList::default())
                    .await;
            if let Some(first) = list.items.first() {
                selected.set(first.id.clone());
            }
            scenarios.set(list.items);
            scenarios_loading.set(false);
        });
    });

    // A `?feature=9` deep link opens the Test page on the Batch group. Runs once:
    // scrolling again on every re-render would fight the operator's own scroll.
    if let Some(anchor) = focus.clone() {
        Effect::new(move |_| {
            if anchor.is_empty() {
                return;
            }
            // The target section must exist before scrolling, so wait one frame
            // for the panel tree to be attached.
            if let Some(element) = web_sys::window()
                .and_then(|window| window.document())
                .and_then(|document| document.get_element_by_id(&anchor))
            {
                element.scroll_into_view();
            }
        });
    }

    view! {
        <div class="flex min-w-0 flex-col gap-4">
            <p class="text-[12.5px] leading-relaxed text-dim">
                "Type any wallet address and test the engine by hand: run a scan, seed a deterministic scenario and evaluate it, push a CSV batch, or create the wallet fixture the scan should recognise. Every result below comes from the live API."
            </p>

            // Anchor row instead of a tab strip: all four groups are on the same
            // page, so plain `#id` links keep the URL shareable and the SSR-free
            // CSR router out of it.
            <nav class="panel-tabs" aria-label="Test workspace sections">
                <a class="panel-tab" href="#manual-scan">"Manual scan"</a>
                <a class="panel-tab" href="#scenarios">"Scenarios & evaluation"</a>
                <a class="panel-tab" href="#batch">"Batch CSV"</a>
                <a class="panel-tab" href="#wallet-fixture">"Wallet fixture"</a>
            </nav>

            <section id="manual-scan" class="min-w-0" style="scroll-margin-top: 76px">
                {scan_console_zone("MANUAL SCAN")}
            </section>

            <section id="scenarios" class="min-w-0" style="scroll-margin-top: 76px">
                <LabRunner />
            </section>

            <section id="batch" class="min-w-0" style="scroll-margin-top: 76px">
                {batch_upload_zones("BATCH CSV")}
            </section>

            <section id="wallet-fixture" class="min-w-0" style="scroll-margin-top: 76px">
                <WalletFixturePanel />
            </section>

            <p class="font-mono text-[0.65rem] text-ghost">
                "Scenario seeds and wallet writes are recorded by the API and visible in Diagnostics."
            </p>
        </div>
    }
}

// ---------------------------------------------------------------------------
// Scenarios & evaluation
// ---------------------------------------------------------------------------

/// Scenario seed/reset, engine evaluation and the saved report list. Moved out
/// of `pages/lab.rs` unchanged in behaviour so the Lab route and the Test tab
/// share one implementation.
#[component]
pub fn LabRunner() -> impl IntoView {
    let state = expect_context::<TestWorkspaceState>();
    let scenarios = state.scenarios;
    let scenarios_loading = state.scenarios_loading;
    let selected = state.selected;

    let busy = RwSignal::new(false);
    let error = RwSignal::new(None::<String>);
    let operation = RwSignal::new(None::<ScenarioOp>);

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
                Ok(value) => {
                    // The two endpoints return different shapes; parse into the
                    // matching typed struct so the view never prints raw JSON.
                    let parsed = if reset {
                        serde_json::from_value::<ResetCounts>(value)
                            .ok()
                            .map(ScenarioOp::Reset)
                    } else {
                        serde_json::from_value::<LoadResult>(value)
                            .ok()
                            .map(ScenarioOp::Loaded)
                    };
                    match parsed {
                        Some(op) => operation.set(Some(op)),
                        None => error.set(Some(
                            "The API answered, but not with the expected counts.".to_string(),
                        )),
                    }
                }
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    // Engine eval / load reports. The API writes them to the report dir; the UI
    // lists and renders the Markdown it just produced.
    let run_busy = RwSignal::new(false);
    let run_error = RwSignal::new(None::<String>);
    let run_status = RwSignal::new(String::new());
    // Elapsed seconds while a run is in flight. A load test legitimately takes
    // 30-120s; without a clock the UI just looks hung.
    let run_elapsed = RwSignal::new(0u32);
    let reports = RwSignal::new(Vec::<ReportItem>::new());
    let reports_loading = RwSignal::new(true);
    let report_body = RwSignal::new(String::new());
    let report_name = RwSignal::new(String::new());

    let load_reports = Callback::new(move |_: ()| {
        spawn_local(async move {
            let list =
                api::fetch_json::<ReportList>("/api/ops/lab/reports", ReportList::default()).await;
            // Newest first, capped: the directory grows with every run.
            let mut items = list.items;
            items.truncate(12);
            reports.set(items);
            reports_loading.set(false);
        });
    });
    Effect::new(move |_| load_reports.run(()));

    let run = Callback::new(move |kind: &'static str| {
        if run_busy.get_untracked() {
            return;
        }
        run_busy.set(true);
        run_error.set(None);
        run_elapsed.set(0);
        run_status.set(match kind {
            "load" => "Running load test…".to_string(),
            _ => "Running evaluation…".to_string(),
        });
        // Not `.forget()`: the handle moves into the task below and dropping it
        // when the request settles stops the clock.
        let ticker = Interval::new(1_000, move || {
            if run_busy.get_untracked() {
                run_elapsed.update(|value| *value += 1);
            }
        });
        spawn_local(async move {
            let _clock = ticker;
            let path = if kind == "load" {
                "/api/ops/lab/load"
            } else {
                "/api/ops/lab/eval"
            };
            // Load runs are capped server-side; these are the demo defaults.
            let payload = if kind == "load" {
                json!({"wallets": 2000, "tx_per_wallet": 5, "scan_sample": 20, "cleanup": true})
            } else {
                json!({})
            };
            // `post_json` already unwraps `{data: ...}`.
            match api::post_json::<RunResult>(path, payload).await {
                Ok(result) => {
                    let verdict = result
                        .report
                        .get("verdict")
                        .and_then(|verdict| verdict.as_str())
                        .unwrap_or("unknown");
                    run_status.set(format!(
                        "{} complete: {verdict}",
                        if kind == "load" {
                            "Load test"
                        } else {
                            "Evaluation"
                        }
                    ));
                    if !result.markdown.trim().is_empty() {
                        report_name.set(result.markdown_name.clone());
                        report_body.set(result.markdown);
                    }
                    load_reports.run(());
                }
                Err(message) => {
                    run_error.set(Some(message));
                    run_status.set(String::new());
                }
            }
            run_busy.set(false);
        });
    });

    let open_report = Callback::new(move |name: String| {
        spawn_local(async move {
            report_name.set(name.clone());
            let path = format!("/api/ops/lab/reports/{name}");
            // `fetch_json` unwraps `{data: ...}`, so this is the report itself.
            let data = api::fetch_json::<ReportData>(&path, ReportData::default()).await;
            if !data.content.trim().is_empty() {
                report_body.set(data.content);
            }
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
        <div class="flex min-w-0 flex-col gap-4">
            <Zone label="SCENARIOS & EVALUATION">
                <ZoneBody class="flex flex-col gap-4">
                    <p class="text-[12.5px] leading-relaxed text-dim">
                        "Seed a deterministic fixture universe, then run the accuracy evaluation or a bounded load test. Both use the same engine code as the CLI scripts and write a report to the server."
                    </p>

                    {move || {
                        if scenarios_loading.get() {
                            // Signal starts empty, so "no scenarios" before the
                            // first fetch would be a lie.
                            view! {
                                <div class="flex flex-col gap-2" aria-busy="true" aria-live="polite">
                                    <span class="skeleton h-9 w-full rounded-[14px]"></span>
                                    <span class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">"Loading scenarios…"</span>
                                </div>
                            }.into_any()
                        } else if scenarios.get().is_empty() {
                            view! {
                                <Empty message="No scenarios returned. The Lab endpoints require an admin session; sign in and reload.".to_string() />
                            }.into_any()
                        } else {
                            view! {
                                <label class="flex min-w-0 flex-col gap-1 sm:max-w-[420px]">
                                    <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Scenario"</span>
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
                            }.into_any()
                        }
                    }}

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

                    // No `busy.get()` guard on the wrapper: the buttons already
                    // subscribe, so rebuilding the row would only drop focus.
                    <div class="flex flex-wrap gap-2">
                        <Button
                            variant="default"
                            size="md"
                            disabled=busy.get()
                            on_click=Callback::new(move |_| post.run(false))
                        >
                            {move || if busy.get() { "Seeding…" } else { "Seed scenario" }}
                        </Button>
                        <Button
                            variant="outline"
                            size="md"
                            disabled=busy.get()
                            on_click=Callback::new(move |_| post.run(true))
                        >
                            "Reset scenario"
                        </Button>
                        <Button
                            variant="ghost"
                            size="md"
                            on_click=Callback::new(move |_| load_reports.run(()))
                        >
                            "Refresh reports"
                        </Button>
                    </div>

                    {move || error.get().map(error_box)}

                    <div class="flex flex-col gap-2">
                        <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Last scenario operation"</span>
                        {move || match operation.get() {
                            None => view! {
                                <p class="text-[12.5px] leading-relaxed text-ghost">
                                    "Nothing seeded yet. Seeding loads the scenario's wallets and transfers; reset removes them again."
                                </p>
                            }.into_any(),
                            Some(ScenarioOp::Loaded(result)) => view! {
                                <div class="flex flex-col gap-3">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <Badge variant="low">"Seeded"</Badge>
                                        <span class="font-mono text-[0.7rem] text-dim">{result.scenario_id.clone()}</span>
                                    </div>
                                    <div class="grid grid-cols-2 gap-2 md:grid-cols-3">
                                        {metric("Wallets created", result.created_wallets.to_string())}
                                        {metric("Wallets updated", result.updated_wallets.to_string())}
                                        {metric("Transfers created", result.created_transactions.to_string())}
                                        {metric("Transfers skipped", result.skipped_transactions.to_string())}
                                        {metric("Reset wallets", result.reset.wallets.to_string())}
                                        {metric("Reset transfers", result.reset.transactions.to_string())}
                                    </div>
                                </div>
                            }.into_any(),
                            Some(ScenarioOp::Reset(counts)) => view! {
                                <div class="flex flex-col gap-3">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <Badge variant="outline">"Reset"</Badge>
                                        <span class="font-mono text-[0.7rem] text-dim">"scenario rows removed"</span>
                                    </div>
                                    <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
                                        {metric("Wallets", counts.wallets.to_string())}
                                        {metric("Transfers", counts.transactions.to_string())}
                                        {metric("Alerts", counts.alerts.to_string())}
                                        {metric("Blocked", counts.blocked_transfers.to_string())}
                                    </div>
                                </div>
                            }.into_any(),
                        }}
                    </div>
                </ZoneBody>
            </Zone>

            <Zone label="ENGINE REPORTS">
                <ZoneBody class="flex flex-col gap-4">
                    <div class="flex flex-wrap items-center gap-2">
                        <Button
                            variant="default"
                            size="md"
                            disabled=run_busy.get()
                            on_click=Callback::new(move |_| run.run("eval"))
                        >
                            {move || if run_busy.get() { "Working…" } else { "Run evaluation" }}
                        </Button>
                        <Button
                            variant="outline"
                            size="md"
                            disabled=run_busy.get()
                            on_click=Callback::new(move |_| run.run("load"))
                        >
                            "Run load test (2k wallets)"
                        </Button>
                    </div>

                    {move || (!run_status.get().is_empty()).then(|| view! {
                        <p class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-dim" aria-live="polite">
                            {move || {
                                let elapsed = run_elapsed.get();
                                if run_busy.get() {
                                    format!("{} ({}s)", run_status.get(), elapsed)
                                } else {
                                    run_status.get()
                                }
                            }}
                        </p>
                    })}

                    {move || run_error.get().map(error_box)}

                    <div class="grid min-w-0 gap-3 lg:grid-cols-[280px_1fr]">
                        <div class="flex max-h-[320px] flex-col gap-1.5 overflow-auto rounded-[18px] border border-frame bg-white p-2">
                            {move || {
                                let items = reports.get();
                                if items.is_empty() {
                                    if reports_loading.get() {
                                        view! {
                                            <div class="flex flex-col gap-2 px-2 py-3" aria-busy="true">
                                                <span class="skeleton h-3.5 w-full rounded-full"></span>
                                                <span class="skeleton h-3.5 w-2/3 rounded-full"></span>
                                            </div>
                                        }.into_any()
                                    } else {
                                        view! { <p class="px-2 py-3 text-[12px] text-ghost">"No reports on the server yet. Run an evaluation or a load test first."</p> }.into_any()
                                    }
                                } else {
                                    items.into_iter().map(|item| {
                                        let name = item.name.clone();
                                        let active = {
                                            let name = name.clone();
                                            move || report_name.get() == name
                                        };
                                        view! {
                                            <button
                                                type="button"
                                                class=move || {
                                                    let base = "flex w-full flex-col gap-0.5 rounded-[12px] px-2.5 py-2 text-left transition-colors";
                                                    if active() {
                                                        format!("{base} bg-elev text-phosphor")
                                                    } else {
                                                        format!("{base} text-dim hover:bg-elev/60 hover:text-phosphor")
                                                    }
                                                }
                                                on:click={
                                                    let name = item.name.clone();
                                                    move |_| {
                                                        report_name.set(name.clone());
                                                        open_report.run(name.clone());
                                                    }
                                                }
                                            >
                                                <span class="truncate font-mono text-[0.7rem]">{item.name.clone()}</span>
                                                <span class="font-mono text-[0.62rem] uppercase tracking-[0.06em] text-ghost">{format!("{} · {}", item.kind, fmt_size(item.size_bytes))}</span>
                                            </button>
                                        }
                                    }).collect_view().into_any()
                                }
                            }}
                        </div>
                        <pre class="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-[18px] border border-frame bg-white px-4 py-3 font-mono text-[0.7rem] leading-relaxed text-dim">{move || if report_body.get().is_empty() { "Run a test or pick a report.".to_string() } else { report_body.get() }}</pre>
                    </div>
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// Wallet fixture
// ---------------------------------------------------------------------------

/// What the last wallet write did, so the view can show a readout instead of
/// the raw API envelope.
#[derive(Debug, Clone)]
struct WalletOutcome {
    action: &'static str,
    address: String,
    label: Option<String>,
    risk: f64,
    status: String,
}

#[component]
pub fn WalletFixturePanel() -> impl IntoView {
    let state = expect_context::<TestWorkspaceState>();
    // Optional: the panel is only rendered under `TestWorkspacePanel`, but the
    // "load into scan" shortcut needs the store and should degrade quietly.
    let data = use_context::<DashboardData>();

    let address = RwSignal::new(String::new());
    let label = RwSignal::new(String::new());
    let risk = RwSignal::new("0".to_string());
    let status = RwSignal::new("active".to_string());
    let busy = RwSignal::new(false);
    let outcome = RwSignal::new(None::<WalletOutcome>);
    let error = RwSignal::new(None::<String>);

    let create_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address_value = address.get_untracked().trim().to_lowercase();
        if !is_scan_address(&address_value) {
            error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if busy.get_untracked() {
            return;
        }
        busy.set(true);
        error.set(None);
        let label_value = label.get_untracked();
        let risk_value = risk.get_untracked().parse::<f64>().unwrap_or(0.0);
        let status_value = status.get_untracked();
        let scenario_id = state.selected.get_untracked();
        spawn_local(async move {
            let body = json!({
                "address": address_value,
                "label": if label_value.trim().is_empty() { serde_json::Value::Null } else { json!(label_value) },
                "entity_type": "Trader",
                "risk_score": risk_value,
                "account_status": status_value,
                "scenario_id": if scenario_id.is_empty() { serde_json::Value::Null } else { json!(scenario_id) },
            });
            match api::post_json::<serde_json::Value>("/api/wallets", body).await {
                Ok(_) => outcome.set(Some(WalletOutcome {
                    action: "Created",
                    address: address_value.clone(),
                    label: (!label_value.trim().is_empty()).then_some(label_value.clone()),
                    risk: risk_value,
                    status: status_value.clone(),
                })),
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    let update_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address_value = address.get_untracked().trim().to_lowercase();
        if !is_scan_address(&address_value) {
            error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if busy.get_untracked() {
            return;
        }
        busy.set(true);
        error.set(None);
        let label_value = label.get_untracked();
        let risk_value = risk.get_untracked().parse::<f64>().unwrap_or(0.0);
        let status_value = status.get_untracked();
        spawn_local(async move {
            let body = json!({
                "label": if label_value.trim().is_empty() { serde_json::Value::Null } else { json!(label_value) },
                "risk_score": risk_value,
                "account_status": status_value,
            });
            match api::send_json::<serde_json::Value>(
                "PATCH",
                &format!("/api/wallets/{address_value}"),
                Some(body),
            )
            .await
            {
                Ok(_) => outcome.set(Some(WalletOutcome {
                    action: "Updated",
                    address: address_value.clone(),
                    label: (!label_value.trim().is_empty()).then_some(label_value.clone()),
                    risk: risk_value,
                    status: status_value.clone(),
                })),
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    let delete_wallet = Callback::new(move |_: web_sys::MouseEvent| {
        let address_value = address.get_untracked().trim().to_lowercase();
        if !is_scan_address(&address_value) {
            error.set(Some("Address must be 0x + 40 hex characters.".to_string()));
            return;
        }
        if busy.get_untracked() {
            return;
        }
        busy.set(true);
        error.set(None);
        spawn_local(async move {
            match api::send_json::<serde_json::Value>(
                "DELETE",
                &format!("/api/wallets/{address_value}"),
                None,
            )
            .await
            {
                Ok(_) => outcome.set(Some(WalletOutcome {
                    action: "Deleted",
                    address: address_value.clone(),
                    label: None,
                    risk: 0.0,
                    status: "removed".to_string(),
                })),
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    // One-click handoff to the scan console: creating a fixture is only useful
    // if the operator can immediately scan it.
    let load_into_scan = Callback::new(move |address_value: String| {
        if let Some(data) = data.clone() {
            data.scan_address.set(address_value);
            // The previous wallet's result would otherwise read as this one's.
            data.scan_result.set(None);
            data.scan_error.set(None);
        }
        if let Some(element) = web_sys::window()
            .and_then(|window| window.document())
            .and_then(|document| document.get_element_by_id("manual-scan"))
        {
            element.scroll_into_view();
        }
    });

    view! {
        <Zone label="WALLET FIXTURE">
            <ZoneBody class="flex flex-col gap-3">
                <p class="text-[12.5px] leading-relaxed text-dim">
                    "Create or update a wallet for the scan engine to find. Delete is blocked while the wallet has transactions; reset its scenario instead."
                </p>

                <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ghost">"Attaches to"</span>
                    {move || {
                        let id = state.selected.get();
                        if id.is_empty() {
                            view! { <Badge variant="outline">"no scenario selected"</Badge> }.into_any()
                        } else {
                            view! { <Badge variant="info">{id}</Badge> }.into_any()
                        }
                    }}
                </div>

                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    <label class="flex min-w-0 flex-col gap-1 sm:col-span-2">
                        <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Address"</span>
                        <input
                            class="terminal-input min-w-0"
                            placeholder="0x…"
                            prop:value=move || address.get()
                            on:input=move |ev| {
                                if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                    address.set(input.value());
                                }
                            }
                        />
                    </label>
                    <label class="flex min-w-0 flex-col gap-1">
                        <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Label"</span>
                        <input
                            class="terminal-input min-w-0"
                            placeholder="Wallet label"
                            prop:value=move || label.get()
                            on:input=move |ev| {
                                if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                    label.set(input.value());
                                }
                            }
                        />
                    </label>
                    <label class="flex min-w-0 flex-col gap-1">
                        <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Risk score"</span>
                        <input
                            class="terminal-input min-w-0"
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            prop:value=move || risk.get()
                            on:input=move |ev| {
                                if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                    risk.set(input.value());
                                }
                            }
                        />
                    </label>
                    <label class="flex min-w-0 flex-col gap-1">
                        <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Status"</span>
                        <select
                            class="terminal-input min-w-0"
                            prop:value=move || status.get()
                            on:change=move |ev| {
                                if let Some(target) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                    status.set(target.value());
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
                    <Button variant="default" size="sm" disabled=busy.get() on_click=create_wallet.clone()>"Create"</Button>
                    <Button variant="secondary" size="sm" disabled=busy.get() on_click=update_wallet.clone()>"Update"</Button>
                    <Button variant="destructive" size="sm" disabled=busy.get() on_click=delete_wallet.clone()>"Delete"</Button>
                </div>

                {move || error.get().map(error_box)}

                {move || outcome.get().map(|result| {
                    let variant = match result.action {
                        "Deleted" => "outline",
                        _ => "low",
                    };
                    view! {
                        <div class="flex flex-col gap-3 rounded-[16px] border border-frame bg-elev px-3 py-3">
                            <div class="flex flex-wrap items-center gap-2">
                                <Badge variant=variant>{result.action}</Badge>
                                <span class="break-all font-mono text-[0.7rem] text-dim">{result.address.clone()}</span>
                            </div>
                            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.68rem] text-ghost">
                                {result.label.clone().map(|label| view! {
                                    <span>{format!("label {label}")}</span>
                                })}
                                {match result.action {
                                    "Deleted" => view! {
                                        <span>"wallet removed from the ledger"</span>
                                    }.into_any(),
                                    _ => view! {
                                        <span>{format!("risk {:.1}", result.risk)}</span>
                                        <span>{format!("status {}", result.status)}</span>
                                    }.into_any(),
                                }}
                            </div>
                            {match result.action {
                                "Deleted" => ().into_any(),
                                _ => view! {
                                    <div>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            on_click=Callback::new(move |_| load_into_scan.run(result.address.clone()))
                                        >
                                            "Load into scan"
                                        </Button>
                                    </div>
                                }.into_any(),
                            }}
                        </div>
                    }
                })}
            </ZoneBody>
        </Zone>
    }
}
