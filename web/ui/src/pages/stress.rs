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

//! `/stress` — R4 owns this file.
//!
//! Port of `frontend/src/app/stress/page.tsx`. The console loads the stress
//! status, recent events, seed accounts and trace accounts from the backend
//! and shows exactly what comes back — no synthetic events.

use gloo_timers::callback::Interval;
use js_sys::JSON;
use leptos::prelude::*;
use serde_json::json;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{spawn_local, JsFuture};

use crate::api::{self, StressAction, StressCaseMix, StressEvent, StressStatus};
use crate::components::badge::Badge;
use crate::components::button::Button;
use crate::components::cx;
use crate::components::input::Input;
use crate::components::readout::Readout;
use crate::components::shell::ConsoleShell;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::zone::{Zone, ZoneBody, ZoneCell, ZoneGrid};
use crate::format::{format_address_dash, format_eth_value};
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
fn IconPlay(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg class=cx("h-3.5 w-3.5", class.as_deref()) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
    }
}

#[component]
fn IconSquare(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg class=cx("h-3.5 w-3.5", class.as_deref()) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="5" y="5" width="14" height="14" rx="2" ry="2"></rect>
        </svg>
    }
}

#[component]
fn IconRefresh(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg class=cx("h-3.5 w-3.5", class.as_deref()) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
        </svg>
    }
}

fn error_box(message: String) -> impl IntoView {
    view! {
        <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 font-mono text-[0.72rem] uppercase tracking-[0.06em] text-hazard-text">
            {message}
        </p>
    }
}

/// `0x` + 40 hex digits.
fn is_valid_ethereum_address(address: &str) -> bool {
    let normalized = address.trim().to_lowercase();
    normalized.len() == 42
        && normalized.starts_with("0x")
        && normalized[2..].chars().all(|c| c.is_ascii_hexdigit())
}

fn default_stress_status() -> StressStatus {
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

fn json_str(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn json_f64(value: &serde_json::Value, key: &str) -> Option<f64> {
    value.get(key).and_then(|v| v.as_f64())
}

fn json_i64(value: &serde_json::Value, key: &str) -> Option<i64> {
    value.get(key).and_then(|v| v.as_i64())
}

fn uptime_text(seconds: f64) -> String {
    let total = seconds as u64;
    format!("{:02}:{:02}", total / 60, total % 60)
}

/// The four console loads — each its own spawned task, so they run in parallel.
fn load_stress_data(
    status: RwSignal<StressStatus>,
    accounts: RwSignal<Vec<serde_json::Value>>,
    trace_accounts: RwSignal<Vec<serde_json::Value>>,
    events: RwSignal<Vec<StressEvent>>,
) {
    spawn_local(async move {
        status.set(api::fetch_stress_status().await);
    });
    spawn_local(async move {
        events.set(api::fetch_stress_events(50).await);
    });
    spawn_local(async move {
        accounts
            .set(api::fetch_json("/api/accounts?limit=20", Vec::<serde_json::Value>::new()).await);
    });
    spawn_local(async move {
        trace_accounts
            .set(api::fetch_json("/api/trace/accounts", Vec::<serde_json::Value>::new()).await);
    });
}

/// 5s poll while the console is open. The interval is leaked deliberately so
/// it lives for the component's lifetime.
fn start_polling(
    status: RwSignal<StressStatus>,
    accounts: RwSignal<Vec<serde_json::Value>>,
    trace_accounts: RwSignal<Vec<serde_json::Value>>,
    events: RwSignal<Vec<StressEvent>>,
) {
    Interval::new(5000, move || {
        load_stress_data(status, accounts, trace_accounts, events);
    })
    .forget();
}

/// Start / stop via `control_stress_test`. Optional command fields are `None`
/// for stop; start fills them from the form (with the TS defaults when blank).
fn run_stress_command(
    start: bool,
    rate: f64,
    duration: i64,
    case_mix: StressCaseMix,
    status: RwSignal<StressStatus>,
    accounts: RwSignal<Vec<serde_json::Value>>,
    trace_accounts: RwSignal<Vec<serde_json::Value>>,
    events: RwSignal<Vec<StressEvent>>,
    is_saving: RwSignal<bool>,
    error: RwSignal<Option<String>>,
    toast: ToastContext,
) {
    if is_saving.get() {
        return;
    }
    is_saving.set(true);
    error.set(None);
    let command = if start {
        api::StressCommand {
            action: StressAction::Start,
            rate: Some(rate),
            case_mix: Some(case_mix),
            duration: Some(duration),
            seed: Some("sentinel-stress".to_string()),
        }
    } else {
        api::StressCommand {
            action: StressAction::Stop,
            rate: None,
            case_mix: None,
            duration: None,
            seed: None,
        }
    };
    spawn_local(async move {
        match api::control_stress_test(&command).await {
            Ok(response) => {
                status.set(api::fetch_stress_status().await);
                toast.push.run((response.message, ToastTone::Success));
            }
            Err(message) => error.set(Some(message)),
        }
        is_saving.set(false);
    });
}

/// `POST /api/trace` with `{sender, receiver, amount}` — shows the raw
/// response so the operator sees exactly what the node returned.
fn inject_trace(
    sender: String,
    receiver: String,
    amount: f64,
    sending: RwSignal<bool>,
    result: RwSignal<Option<serde_json::Value>>,
    error: RwSignal<Option<String>>,
    toast: ToastContext,
) {
    if sending.get() {
        return;
    }
    sending.set(true);
    result.set(None);
    error.set(None);
    spawn_local(async move {
        let body = json!({ "sender": sender, "receiver": receiver, "amount": amount });
        let outcome = match api::json_init("POST", Some(body)) {
            Ok(init) => match api::fetch_api_mutate("/api/trace", init).await {
                Ok(res) => {
                    if res.ok() {
                        match response_json(&res).await {
                            Ok(value) => Ok(value),
                            Err(message) => Err(format!("Trace response parse failed: {message}")),
                        }
                    } else {
                        let body = response_json(&res).await.unwrap_or(json!({}));
                        Err(api::extract_error_message(
                            &body,
                            &format!("Trace failed (HTTP {})", res.status()),
                        ))
                    }
                }
                Err(message) => Err(message),
            },
            Err(message) => Err(message),
        };
        match outcome {
            Ok(value) => {
                toast.push.run((
                    "Transaction injected on-chain".to_string(),
                    ToastTone::Success,
                ));
                result.set(Some(value));
            }
            Err(message) => error.set(Some(message)),
        }
        sending.set(false);
    });
}

/// `GET /api/analyze/{addr}` — typed scan of a single wallet.
fn scan_address(
    address: String,
    scanning: RwSignal<bool>,
    result: RwSignal<Option<api::AnalyzeAddressResponse>>,
    error: RwSignal<Option<String>>,
) {
    if scanning.get() {
        return;
    }
    scanning.set(true);
    result.set(None);
    error.set(None);
    spawn_local(async move {
        match api::analyze_address(&address).await {
            Ok(value) => result.set(Some(value)),
            Err(message) => error.set(Some(message)),
        }
        scanning.set(false);
    });
}

fn risk_badge_variant(level: &str) -> &'static str {
    match level.to_uppercase().as_str() {
        "CRITICAL" => "critical",
        "HIGH" => "high",
        "MEDIUM" => "medium",
        "LOW" => "low",
        _ => "outline",
    }
}

#[component]
pub fn StressPage() -> impl IntoView {
    let toast = use_toast();
    let toast_cmd = toast.clone();
    let toast_trace = toast.clone();

    let status = RwSignal::new(default_stress_status());
    let accounts = RwSignal::new(Vec::<serde_json::Value>::new());
    let trace_accounts = RwSignal::new(Vec::<serde_json::Value>::new());
    let events = RwSignal::new(Vec::<StressEvent>::new());
    let stress_error = RwSignal::new(None::<String>);
    let is_saving = RwSignal::new(false);

    let rate_text = RwSignal::new(String::new());
    let duration_text = RwSignal::new(String::new());
    let mix = RwSignal::new("mixed".to_string());

    let trace_sender = RwSignal::new(String::new());
    let trace_receiver = RwSignal::new(String::new());
    let trace_amount_text = RwSignal::new(String::new());
    let sending = RwSignal::new(false);
    let trace_result = RwSignal::new(None::<serde_json::Value>);
    let trace_error = RwSignal::new(None::<String>);

    let scan_addr = RwSignal::new(String::new());
    let scanning = RwSignal::new(false);
    let scan_result = RwSignal::new(None::<api::AnalyzeAddressResponse>);
    let scan_error = RwSignal::new(None::<String>);

    Effect::new(move |_| {
        load_stress_data(status, accounts, trace_accounts, events);
        start_polling(status, accounts, trace_accounts, events);
    });

    let toast_start = toast_cmd.clone();
    let toast_stop = toast_cmd.clone();

    // Start / Stop buttons.
    let start_button = move || {
        let busy = is_saving.get();
        let running = status.get().running;
        let disabled = busy || running;
        view! {
            <button type="button" class="inline-flex items-center justify-center gap-2 rounded-full bg-hazard px-3 py-1.5 text-[12px] font-semibold text-phosphor transition-all hover:-translate-y-0.5 hover:bg-hazard-dim disabled:opacity-50" disabled=disabled on:click=move |_| {
                let rate = rate_text
                    .get()
                    .trim()
                    .parse::<f64>()
                    .ok()
                    .filter(|rate| *rate > 0.0)
                    .unwrap_or(5.0);
                let duration = duration_text.get().trim().parse::<i64>().unwrap_or(0);
                let case_mix = match mix.get().as_str() {
                    "threats" => StressCaseMix::Threats,
                    "normal" => StressCaseMix::Normal,
                    _ => StressCaseMix::Mixed,
                };
                run_stress_command(
                    true,
                    rate,
                    duration,
                    case_mix,
                    status,
                    accounts,
                    trace_accounts,
                    events,
                    is_saving,
                    stress_error,
                    toast_start.clone(),
                );
            }>
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                <IconPlay class="h-3.5 w-3.5" />
                {"Start"}
            </button>
        }
        .into_any()
    };

    let stop_button = move || {
        let busy = is_saving.get();
        let running = status.get().running;
        let disabled = busy || !running;
        view! {
            <button type="button" class="inline-flex items-center justify-center gap-2 rounded-full border border-frame bg-white px-3 py-1.5 text-[12px] font-semibold text-dim transition-all hover:-translate-y-0.5 hover:border-hazard-hair hover:text-hazard-text disabled:opacity-50" disabled=disabled on:click=move |_| {
                run_stress_command(
                    false,
                    0.0,
                    0,
                    StressCaseMix::Mixed,
                    status,
                    accounts,
                    trace_accounts,
                    events,
                    is_saving,
                    stress_error,
                    toast_stop.clone(),
                );
            }>
                <IconSquare class="h-3.5 w-3.5" />
                {"Stop"}
            </button>
        }
        .into_any()
    };

    let refresh_button = move || {
        view! {
            <Button variant="outline" size="sm" on_click=Callback::new(move |_: web_sys::MouseEvent| {
                load_stress_data(status, accounts, trace_accounts, events);
            })>
                <IconRefresh class="h-3.5 w-3.5" />
                {"Refresh"}
            </Button>
        }
        .into_any()
    };

    let load_trace_accounts = move |_| {
        let trace_accounts = trace_accounts;
        spawn_local(async move {
            let loaded =
                api::fetch_json("/api/trace/accounts", Vec::<serde_json::Value>::new()).await;
            trace_accounts.set(loaded.clone());
            if trace_sender.get().is_empty() {
                if let Some(first) = loaded
                    .first()
                    .and_then(|a| a.get("address").and_then(|v| v.as_str()))
                {
                    trace_sender.set(first.to_string());
                }
            }
            if trace_receiver.get().is_empty() {
                if let Some(second) = loaded
                    .get(1)
                    .and_then(|a| a.get("address").and_then(|v| v.as_str()))
                {
                    trace_receiver.set(second.to_string());
                }
            }
        });
    };

    let inject_button = move || {
        let busy = sending.get();
        view! {
            <Button r#type="button" size="sm" disabled=busy on_click=Callback::new(move |_: web_sys::MouseEvent| {
                let amount = trace_amount_text
                    .get()
                    .trim()
                    .parse::<f64>()
                    .ok()
                    .filter(|amount| *amount > 0.0)
                    .unwrap_or(0.01);
                inject_trace(
                    trace_sender.get(),
                    trace_receiver.get(),
                    amount,
                    sending,
                    trace_result,
                    trace_error,
                    toast_trace.clone(),
                );
            })>
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                {"Inject on-chain TX"}
            </Button>
        }
        .into_any()
    };

    let scan_button = move || {
        let busy = scanning.get();
        view! {
            <Button r#type="button" size="sm" disabled=busy on_click=Callback::new(move |_: web_sys::MouseEvent| {
                let address = scan_addr.get().trim().to_lowercase();
                if !is_valid_ethereum_address(&address) {
                    scan_error.set(Some("Invalid wallet address".to_string()));
                    return;
                }
                scan_address(address, scanning, scan_result, scan_error);
            })>
                {if busy {
                    view! { <Spinner /> }.into_any()
                } else {
                    ().into_any()
                }}
                {"Scan"}
            </Button>
        }
        .into_any()
    };

    // Static for this route: the signal type keeps the shell's prop contract
    // uniform with the dashboard, where the feature id does change.
    let active_feature = RwSignal::new(20);
    view! {
        <ConsoleShell active_feature=active_feature.read_only() title="Stress Console" subtitle="Adversarial traffic injection and detector accuracy telemetry">
            <main class="app-main min-h-0 min-w-0 flex-1 p-3 pb-24 text-phosphor md:p-5 md:pb-24">
            <div class="mx-auto flex w-full max-w-[1280px] flex-col gap-4">
                <Zone label="STRESS CONSOLE">
                    <ZoneBody class="flex flex-wrap items-end justify-between gap-3">
                        <div class="min-w-0">
                            <div class="flex items-center gap-2">
                                <h1 class="text-phosphor">"Traffic Injection Control"</h1>
                                {move || {
                                    let running = status.get().running;
                                    let variant: &'static str = if running { "live" } else { "outline" };
                                    let label = if running { "Running" } else { "Idle" };
                                    view! { <Badge variant=variant>{label}</Badge> }.into_any()
                                }}
                            </div>
                            <p class="mt-2 font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">
                                {"Adversarial load // detector accuracy telemetry"}
                            </p>
                            <div class="mt-3 flex flex-wrap items-end gap-2">
                                <div class="flex flex-col gap-1">
                                    <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Tx rate"</label>
                                    <Input
                                        r#type="number"
                                        value=rate_text.get()
                                        on_change=Callback::new(move |value| rate_text.set(value))
                                        placeholder="5"
                                    />
                                </div>
                                <div class="flex flex-col gap-1">
                                    <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Duration (s)"</label>
                                    <Input
                                        r#type="number"
                                        value=duration_text.get()
                                        on_change=Callback::new(move |value| duration_text.set(value))
                                        placeholder="0"
                                    />
                                </div>
                                <div class="flex flex-col gap-1">
                                    <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Case mix"</label>
                                    <select
                                        class="terminal-input"
                                        on:change=move |ev| {
                                            if let Some(target) = ev.target().and_then(|t| t.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                                mix.set(target.value());
                                            }
                                        }
                                    >
                                        <option value="mixed" selected=true>"Mixed"</option>
                                        <option value="threats">"Threats"</option>
                                        <option value="normal">"Normal"</option>
                                    </select>
                                </div>
                                <div class="flex flex-col gap-1">
                                    <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost" aria-hidden=true></label>
                                    <div class="flex gap-2">
                                        {start_button()}
                                        {stop_button()}
                                        {refresh_button()}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </ZoneBody>
                </Zone>

                {move || match stress_error.get() {
                    Some(message) => view! { {error_box(message)} }.into_any(),
                    None => ().into_any(),
                }}

                {move || {
                    let injected = status.get().injected.to_string();
                    let detected = status.get().detected.to_string();
                    let blocked = status.get().blocked.to_string();
                    let true_positives = status.get().true_positives.to_string();
                    let accuracy = format!("{:.1}", status.get().accuracy);
                    let uptime = if status.get().running {
                        uptime_text(status.get().uptime_s)
                    } else {
                        "--".to_string()
                    };
                    view! {
                        <ZoneGrid cols=6>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Injected"</span>
                                <Readout value=injected class="mt-2" />
                            </ZoneCell>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Detected"</span>
                                <Readout value=detected class="mt-2" />
                            </ZoneCell>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Blocked"</span>
                                <Readout value=blocked tone="hazard" class="mt-2" />
                            </ZoneCell>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"True +"</span>
                                <Readout value=true_positives tone="dim" class="mt-2" />
                            </ZoneCell>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Accuracy"</span>
                                <Readout value=accuracy unit="%" class="mt-2" />
                            </ZoneCell>
                            <ZoneCell>
                                <span class="font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Uptime"</span>
                                <Readout value=uptime tone="dim" class="mt-2" />
                            </ZoneCell>
                        </ZoneGrid>
                    }
                    .into_any()
                }}

                <div class="flex flex-wrap items-center justify-between gap-2 border border-frame bg-panel px-3 py-2 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">
                    <span>{move || format!("{} tracked wallets", accounts.get().len())}</span>
                    <span>{move || format!("{} TPS", status.get().rate)}</span>
                    <span>{move || format!("Mix: {}", status.get().case_mix)}</span>
                    <span>{"Poll: 5s"}</span>
                </div>

                <Zone label="SEED ACCOUNTS">
                    <ZoneBody class="p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>"Address"</TableHead>
                                    <TableHead>"Type"</TableHead>
                                    <TableHead class="txt-right">"Risk"</TableHead>
                                    <TableHead class="txt-right">"Balance"</TableHead>
                                    <TableHead class="txt-right">"Txs"</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {move || {
                                    let rows = accounts.get();
                                    if rows.is_empty() {
                                        view! {
                                            <TableRow>
                                                <TableCell class="empty-note">
                                                    {"No seed accounts loaded"}
                                                </TableCell>
                                            </TableRow>
                                        }
                                        .into_any()
                                    } else {
                                        view! {
                                            {rows.into_iter().map(|account| {
                                                let address = json_str(&account, "address");
                                                let entity_type = json_str(&account, "entity_type").unwrap_or_default();
                                                let risk_score = json_f64(&account, "risk_score").unwrap_or(0.0);
                                                let balance = format_eth_value(json_f64(&account, "balance_eth"));
                                                let total_txs = json_i64(&account, "total_transactions").unwrap_or(0);
                                                let risk_tone = if risk_score > 50.0 { "text-hazard-text" } else { "text-dim" };
                                                let address_text = address
                                                    .as_deref()
                                                    .map(|a| format_address_dash(Some(a)))
                                                    .unwrap_or_else(|| "-".to_string());
                                                view! {
                                                    <TableRow>
                                                        <TableCell>
                                                            <span class="font-mono text-[0.74rem] text-dim">{address_text}</span>
                                                        </TableCell>
                                                        <TableCell>
                                                            <span class="text-[11px] text-ghost">{entity_type}</span>
                                                        </TableCell>
                                                        <TableCell class="txt-right">
                                                            <span class=format!("font-mono text-[0.74rem] {risk_tone}")>
                                                                {format!("{risk_score:.1}")}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell class="txt-right">
                                                            <span class="font-mono text-[0.74rem] text-phosphor">{balance}</span>
                                                        </TableCell>
                                                        <TableCell class="txt-right">
                                                            <span class="font-mono text-[0.74rem] text-dim">{total_txs}</span>
                                                        </TableCell>
                                                    </TableRow>
                                                }
                                            }).collect_view()}
                                        }
                                        .into_any()
                                    }
                                }}
                            </TableBody>
                        </Table>
                    </ZoneBody>
                </Zone>

                <Zone label="INJECTED EVENTS">
                    <ZoneBody class="p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>"Tx"</TableHead>
                                    <TableHead>"Case"</TableHead>
                                    <TableHead class="txt-right">"Risk"</TableHead>
                                    <TableHead>"Hit"</TableHead>
                                    <TableHead>"Blocked"</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {move || {
                                    let rows = events.get();
                                    if rows.is_empty() {
                                        view! {
                                            <TableRow>
                                                <TableCell class="empty-note">
                                                    {"No injected events"}
                                                </TableCell>
                                            </TableRow>
                                        }
                                        .into_any()
                                    } else {
                                        view! {
                                            {rows.into_iter().map(|event| {
                                                let risk_tone = if event.risk_score > 50.0 { "text-hazard-text" } else { "text-dim" };
                                                let hit_tone = if event.detected { "text-phosphor" } else { "text-ghost" };
                                                let blocked_tone = if event.blocked { "text-hazard-text" } else { "text-ghost" };
                                                let blocked_text = if event.blocked { "yes" } else { "--" };
                                                let hit_text = if event.detected { "yes" } else { "no" };
                                                view! {
                                                    <TableRow>
                                                        <TableCell>
                                                            <span class="font-mono text-[0.74rem] text-dim">
                                                                {format_address_dash(Some(&event.tx_hash))}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell>
                                                            <span class="font-mono text-[0.74rem] text-phosphor">{event.case_label.clone()}</span>
                                                        </TableCell>
                                                        <TableCell class="txt-right">
                                                            <span class=format!("font-mono text-[0.74rem] {risk_tone}")>
                                                                {format!("{:.1}", event.risk_score)}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell>
                                                            <span class=format!("font-mono text-[0.74rem] {hit_tone}")>{hit_text}</span>
                                                        </TableCell>
                                                        <TableCell>
                                                            <span class=format!("font-mono text-[0.74rem] {blocked_tone}")>{blocked_text}</span>
                                                        </TableCell>
                                                    </TableRow>
                                                }
                                            }).collect_view()}
                                        }
                                        .into_any()
                                    }
                                }}
                            </TableBody>
                        </Table>
                    </ZoneBody>
                </Zone>

                <Zone label="INJECT ON-CHAIN TX">
                    <ZoneBody class="flex flex-col gap-3">
                        <div class="flex flex-wrap items-center gap-2">
                            <Button variant="ghost" size="sm" on_click=Callback::new(move |_: web_sys::MouseEvent| load_trace_accounts(()))>
                                {move || format!("Load Anvil accounts ({})", trace_accounts.get().len())}
                            </Button>
                            {inject_button()}
                        </div>
                        <div class="flex flex-wrap items-end gap-2">
                            <div class="flex flex-col gap-1">
                                <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"From"</label>
                                <Input
                                    value=trace_sender.get()
                                    on_change=Callback::new(move |value| trace_sender.set(value))
                                    placeholder="auto = 1st funded"
                                />
                            </div>
                            <div class="flex flex-col gap-1">
                                <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"To"</label>
                                <Input
                                    value=trace_receiver.get()
                                    on_change=Callback::new(move |value| trace_receiver.set(value))
                                    placeholder="auto = 2nd funded"
                                />
                            </div>
                            <div class="flex flex-col gap-1">
                                <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Amount (ETH)"</label>
                                <Input
                                    r#type="number"
                                    value=trace_amount_text.get()
                                    on_change=Callback::new(move |value| trace_amount_text.set(value))
                                />
                            </div>
                        </div>
                        {move || match trace_error.get() {
                            Some(message) => view! {
                                <p class="font-mono text-[0.72rem] text-hazard-text">{message}</p>
                            }
                            .into_any(),
                            None => ().into_any(),
                        }}
                        {move || match trace_result.get() {
                            Some(value) => view! {
                                <pre class="max-h-[60vh] overflow-auto border border-frame bg-deck p-2 font-mono text-[0.68rem] text-dim">
                                    {serde_json::to_string_pretty(&value).unwrap_or_else(|_| value.to_string())}
                                </pre>
                            }
                            .into_any(),
                            None => ().into_any(),
                        }}
                    </ZoneBody>
                </Zone>

                <Zone label="WALLET RISK SCAN">
                    <ZoneBody class="flex flex-col gap-3">
                        <div class="flex flex-wrap items-center gap-2">
                            <div class="flex flex-col gap-1 min-w-0">
                                <label class="block font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">"Address"</label>
                                <Input
                                    value=scan_addr.get()
                                    on_change=Callback::new(move |value| scan_addr.set(value))
                                    placeholder="0x … 42 chars"
                                    required=true
                                />
                            </div>
                            {scan_button()}
                        </div>
                        {move || match scan_error.get() {
                            Some(message) => view! {
                                <p class="font-mono text-[0.72rem] text-hazard-text">{message}</p>
                            }
                            .into_any(),
                            None => ().into_any(),
                        }}
                        {move || match scan_result.get() {
                            Some(result) => {
                                let tone = if result.risk_score > 50.0 { "hazard" } else { "default" };
                                view! {
                                <div class="flex flex-col gap-2 border-t border-hair pt-2">
                                    <p class="break-all font-mono text-[0.7rem] text-dim">{result.address.clone()}</p>
                                    <div class="flex flex-wrap gap-2">
                                        <Badge variant=risk_badge_variant(&result.risk_level)>
                                            {result.risk_level.clone()}
                                        </Badge>
                                        <Readout
                                            value=format!("{:.1}", result.risk_score)
                                            unit="%"
                                            tone=tone
                                        />
                                        <Badge variant="outline">
                                            {format!("Detections: {}", result.detection_count)}
                                        </Badge>
                                    </div>
                                    {move || {
                                        let details = result.details.clone();
                                        view! {
                                            <pre class="max-h-[60vh] overflow-auto border border-frame bg-deck p-2 font-mono text-[0.68rem] text-dim">
                                                {serde_json::to_string_pretty(&details).unwrap_or_default()}
                                            </pre>
                                        }
                                        .into_any()
                                    }}
                                </div>
                            }.into_any()
                            }
                            None => ().into_any(),
                        }}
                    </ZoneBody>
                </Zone>
            </div>
            </main>
        </ConsoleShell>
    }
}
