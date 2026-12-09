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

//! Dashboard panels. Feature id -> panel mapping copied from
//! `frontend/src/components/live/panel-registry.tsx`.

use leptos::prelude::*;
use serde_json::Value;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;

use crate::api::{
    self, AuditGap, CaseItem, DiagnosticLog, FeatureConfig, ModelRegistryItem, NotificationEvent,
    PipelineMetric, PolicyRule,
};
use crate::components::badge::Badge;
use crate::components::empty::Empty;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::zone::{Zone, ZoneBody};
use crate::dashboard_data::DashboardData;
use crate::features::{feature_for_tab, tabs_for};
use crate::format::{
    format_address_dash, format_compact, format_date_time, format_eth_units, severity_pill_variant,
};

pub fn panel_info(feature_id: i64) -> (&'static str, &'static str) {
    match feature_id {
        0 => (
            "Live Overview",
            "Wallet population, flow, alerts and transfer interventions",
        ),
        22 => (
            "Test workspace",
            "Scan any wallet, seed a scenario, evaluate the engine and push a batch",
        ),
        3 => (
            "Wallet / Lab",
            "Seed scenarios, run the engine evaluation and test a wallet by hand",
        ),
        4 => (
            "Alert Queue",
            "Real-time threat alarms with risk-level segregation",
        ),
        5 => (
            "Case Queue",
            "Active security tickets requiring analyst attention",
        ),
        6 => (
            "Notifications",
            "Delivery trail for sent security notifications",
        ),
        7 => (
            "Policy Rules",
            "Active detection triggers and AML guardrails",
        ),
        8 => (
            "Evidence / Audit",
            "Decision evidence, audit completeness and assurance gaps",
        ),
        9 => (
            "Batch Upload",
            "Paste a transfer CSV and screen every row before ingest",
        ),
        23 => (
            "Entity & Sanctions",
            "Attribution coverage and sanctions-list ingestion, reported as gaps",
        ),
        10 => ("Reporting", "30-day executive compliance and risk report"),
        11 => (
            "Feature Store",
            "Feature catalog and registered signal expressions",
        ),
        12 => (
            "Model Registry",
            "Model artifacts, versions and deployment posture",
        ),
        13 => ("Organizations", "Partner bank and exchange accounts"),
        14 => ("API Access", "API keys and connection health"),
        15 => (
            "Pipeline Ops",
            "Throughput and decode latency from the ingest pipeline",
        ),
        16 => (
            "Diagnostics",
            "System diagnostics, API monitoring and error tracking",
        ),
        17 => ("SLO", "Service-level metrics and endpoint health"),
        18 => (
            "Data Integrity",
            "Data integrity controls and module readiness",
        ),
        19 => ("Settings", "Project configuration and model updates"),
        21 => (
            "Clusters / Network",
            "Graph-first wallet clustering with behaviour as a secondary signal",
        ),
        _ => ("Dashboard", "Unified operations console"),
    }
}

/// Page header for a feature id.
///
/// Absorbed surfaces keep their own descriptions, but the heading stays the
/// host's: an operator who clicked "Notifications" is still inside Alert Queue,
/// and the tab strip right below already names the open pane.
pub fn panel_header(feature_id: i64) -> (&'static str, &'static str) {
    let host = crate::features::root_feature_id(feature_id);
    let (title, host_subtitle) = panel_info(host);
    if host == feature_id {
        (title, host_subtitle)
    } else {
        (title, panel_info(feature_id).1)
    }
}

pub fn render_panel(feature_id: i64) -> Option<AnyView> {
    match feature_id {
        0 => Some(OverviewPanel().into_any()),
        4 => Some(AlertQueuePanel().into_any()),
        5 => Some(CaseQueuePanel().into_any()),
        6 => Some(NotificationPanel().into_any()),
        7 => Some(PolicyRulesPanel().into_any()),
        8 => Some(AuditPanel().into_any()),
        9 => Some(BatchUploadPanel().into_any()),
        23 => Some(CoveragePanel().into_any()),
        10 => Some(ReportingSummaryPanel().into_any()),
        11 => Some(FeatureStorePanel().into_any()),
        12 => Some(ModelRegistryPanel().into_any()),
        13 => Some(OrganizationPanel().into_any()),
        14 => Some(ApiAccessPanel().into_any()),
        15 => Some(PipelinePanel().into_any()),
        16 => Some(DiagnosticsLogsPanel().into_any()),
        17 => Some(SloPanel().into_any()),
        18 => Some(DataIntegrityPanel().into_any()),
        19 => Some(SettingsPanel().into_any()),
        21 => Some(WalletIntelligencePanel().into_any()),
        22 => Some(ScanConsolePanel().into_any()),
        _ => None,
    }
}

/// Renders a host feature together with its absorbed tabs.
///
/// Absorbed surfaces used to be peer nav entries. They are tabs now, but the
/// route contract is unchanged: the tab links are plain `?feature=<id>` URLs, so
/// the URL stays the single source of truth and every old bookmark still lands
/// on the right pane.
#[component]
pub fn HostPanel(host: i64, active_tab: &'static str) -> impl IntoView {
    let data = expect_context::<DashboardData>();
    let tab_count = move |id: i64| -> Option<i64> {
        let count = match id {
            4 => data.total_alert_count.get(),
            5 => data.total_case_count.get(),
            6 => data.notification_events.get().len() as i64,
            _ => return None,
        };
        (count > 0).then_some(count)
    };
    let tabs = tabs_for(host);
    let (show_bar, tabs) = if tabs.len() > 1 {
        (true, tabs)
    } else {
        (false, tabs)
    };
    view! {
        <div class="flex flex-col gap-4">
            {show_bar.then(|| view! {
                <nav class="panel-tabs" aria-label="Panel sections">
                    {tabs.into_iter().map(|(id, tab, label)| {
                        let active = tab == active_tab;
                        let count = tab_count(id);
                        view! {
                            <a
                                href=format!("/reporting/dashboard?feature={id}")
                                class=if active { "panel-tab is-active" } else { "panel-tab" }
                                aria-current=if active { "page" } else { "false" }
                            >
                                {label}
                                {count.map(|count| view! {
                                    <span class="panel-tab-count">{count}</span>
                                })}
                            </a>
                        }
                    }).collect_view()}
                </nav>
            })}
            {render_panel(active_host_feature(host, active_tab))
                .unwrap_or_else(|| view! { <SettingsEmptyPanel /> }.into_any())}
        </div>
    }
}

/// The feature id whose panel body belongs to `tab`.
fn active_host_feature(host: i64, active_tab: &str) -> i64 {
    if active_tab.is_empty() {
        host
    } else {
        feature_for_tab(host, active_tab)
    }
}

#[component]
pub fn ExternalRoutePanel(
    #[prop(into)] route: String,
    #[prop(into)] label: String,
) -> impl IntoView {
    view! {
        <div class="flex flex-col items-center justify-center gap-4 rounded-[28px] border border-dashed border-frame bg-white/70 px-6 py-16 text-center">
            <h3 class="text-lg font-bold tracking-tight text-phosphor">{format!("{label} is a dedicated page")}</h3>
            <p class="max-w-sm text-[12px] leading-relaxed text-ghost">
                "This module renders inside a separate application route and is not available as an inline panel."
            </p>
            <a
                href=route
                class="inline-flex items-center gap-2 rounded-full bg-hazard px-5 py-2.5 text-[12.5px] font-semibold text-phosphor shadow-[0_10px_24px_-12px_rgba(255,74,28,0.85)]"
            >
                {format!("Open {label}")}
            </a>
        </div>
    }
}

#[component]
pub fn SettingsEmptyPanel() -> impl IntoView {
    view! {
        <Zone label="SETTINGS">
            <ZoneBody class="flex flex-col items-center gap-3 py-14 text-center">
                <p class="text-[13px] leading-relaxed text-dim">
                    "Settings is not rendered as an inline panel on this surface."
                </p>
                <a class="text-[12.5px] text-hazard-text underline" href="/reporting/dashboard?feature=0">
                    "Back to Live Overview"
                </a>
            </ZoneBody>
        </Zone>
    }
}

#[component]
pub fn PanelSkeleton() -> impl IntoView {
    view! {
        <div class="flex flex-col gap-4" aria-busy="true" aria-live="polite">
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                {(0..4).map(|_| view! {
                    <div class="flex flex-col gap-2 rounded-[20px] border border-frame bg-white px-4 py-3">
                        <span class="skeleton h-3 w-2/3 rounded-full"></span>
                        <span class="skeleton h-5 w-1/2 rounded-full"></span>
                        <span class="skeleton h-2.5 w-3/4 rounded-full"></span>
                    </div>
                }).collect_view()}
            </div>
            <Zone label="LOADING">
                <ZoneBody class="flex flex-col gap-2.5">
                    {(0..5).map(|_| view! {
                        <span class="skeleton h-3.5 w-full rounded-full"></span>
                    }).collect_view()}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

#[component]
fn Kpi(
    #[prop(into)] label: String,
    #[prop(into)] value: String,
    #[prop(into)] hint: String,
) -> impl IntoView {
    view! {
        <div class="flex flex-col gap-1 rounded-[20px] border border-frame bg-white px-4 py-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_18px_40px_-28px_rgba(17,17,20,0.4)]">
            <span class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">{label}</span>
            <span class="font-mono text-[22px] font-semibold tracking-[-0.04em] text-phosphor">{value}</span>
            <span class="text-[12px] leading-snug text-ghost">{hint}</span>
        </div>
    }
}

/// Skeleton rows that hold the table's height while the first poll is in flight.
fn table_skeleton() -> AnyView {
    view! {
        <div class="flex flex-col gap-2.5" aria-busy="true">
            {(0..4).map(|_| view! { <span class="skeleton h-3.5 w-full rounded-full"></span> }).collect_view()}
        </div>
    }.into_any()
}

/// Empty message only once the data actually settled; skeleton before that.
fn empty_state(message: &str, settled: bool) -> AnyView {
    if settled {
        view! { <Empty message=message.to_string() /> }.into_any()
    } else {
        table_skeleton()
    }
}

/// Rows table with an explicit loading state: an empty vector before the first
/// poll settles means "not fetched yet", not "no results".
fn simple_table(headers: Vec<&'static str>, rows: Vec<Vec<String>>, settled: bool) -> AnyView {
    if rows.is_empty() {
        return empty_state("No rows returned by the API.", settled);
    }
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    {headers.into_iter().map(|header| view! { <TableHead>{header}</TableHead> }).collect_view()}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.into_iter().map(|row| view! {
                    <TableRow>
                        {row.into_iter().map(|cell| view! { <TableCell><span class="text-[11.5px] text-dim">{cell}</span></TableCell> }).collect_view()}
                    </TableRow>
                }).collect_view()}
            </TableBody>
        </Table>
    }.into_any()
}

fn risk_variant(score: f64) -> &'static str {
    if score >= 90.0 {
        "critical"
    } else if score >= 70.0 {
        "high"
    } else if score >= 50.0 {
        "medium"
    } else {
        "low"
    }
}

// ---------------------------------------------------------------------------
// 0 — Overview
// ---------------------------------------------------------------------------

#[component]
pub fn OverviewPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    let overview = move || data.dashboard_stats.get().map(|stats| stats.overview);
    let alerts = move || data.recent_alerts.get();
    let blocked = move || data.blocked_transfers.get();
    let critical_share = move || {
        let stats = data.dashboard_stats.get();
        let total = stats
            .as_ref()
            .map(|value| value.overview.total_alerts)
            .unwrap_or(0);
        let critical = stats
            .as_ref()
            .map(|value| value.overview.critical_alerts)
            .unwrap_or(0);
        if total > 0 {
            critical as f64 / total as f64 * 100.0
        } else {
            0.0
        }
    };
    let threat_rows = move || {
        let stats = data.dashboard_stats.get();
        [
            (
                "Money laundering",
                stats
                    .as_ref()
                    .map(|value| value.money_laundering.wallet_count),
            ),
            (
                "Manipulation",
                stats.as_ref().map(|value| value.manipulation.wallet_count),
            ),
            (
                "Scam / honeypot",
                stats.as_ref().map(|value| value.scam.wallet_count),
            ),
        ]
    };
    // `None` means "not loaded yet"; the UI shows a dash instead of a fake zero.
    let posture_ready = move || data.dashboard_stats.get().is_some();

    view! {
        <div class="flex flex-col gap-4">
            <div class="grid gap-4 xl:grid-cols-[300px_1fr]">
                <div class="zone flex items-center gap-5 p-5">
                    <div class="score-ring shrink-0" style=move || format!("--score: {:.1}", critical_share())>
                        <div class="text-center">
                            <p class="font-mono text-[30px] font-black leading-none tracking-[-0.06em] text-phosphor">
                                {move || if posture_ready() { format!("{:.0}", critical_share()) } else { "—".to_string() }}
                                <span class="text-[0.8rem] text-ghost">"%"</span>
                            </p>
                            <p class="mt-1 font-mono text-[0.7rem] uppercase tracking-[0.1em] text-ghost">"critical share"</p>
                        </div>
                    </div>
                    <div class="min-w-0">
                        <p class="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-hazard-text">"Risk posture"</p>
                        <h2 class="mt-1 text-xl font-black tracking-[-0.04em] text-phosphor">"Live exposure"</h2>
                        <p class="mt-1 text-[11.5px] leading-relaxed text-ghost">
                            "Critical share of open alerts, straight from the live API."
                        </p>
                    </div>
                </div>
                <div class="zone flex flex-col justify-center gap-3 p-5">
                    <p class="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-ghost">"Threat categories"</p>
                    {move || {
                        let rows = threat_rows();
                        let loaded = posture_ready();
                        let max = rows
                            .iter()
                            .filter_map(|(_, value)| *value)
                            .max()
                            .unwrap_or(0)
                            .max(1);
                        rows.into_iter().map(|(label, value)| {
                            let (bar, text) = match value {
                                Some(value) => (
                                    format!("width: {:.1}%", value as f64 / max as f64 * 100.0),
                                    format_compact(value as f64),
                                ),
                                None if loaded => ("width: 0%".to_string(), "0".to_string()),
                                None => ("width: 0%".to_string(), "—".to_string()),
                            };
                            view! {
                                <div class="flex items-center gap-3">
                                    <span class="w-36 shrink-0 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-dim">{label}</span>
                                    <div class="h-2 flex-1 overflow-hidden rounded-full bg-elev">
                                        <div class="h-full rounded-full bg-hazard" style=bar></div>
                                    </div>
                                    <span class="w-12 text-right font-mono text-[0.74rem] text-phosphor">{text}</span>
                                </div>
                            }
                        }).collect_view()
                    }}
                </div>
            </div>

            <div class="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
                <Kpi label="Wallets" value=overview().map(|value| format_compact(value.total_wallets as f64)).unwrap_or_else(|| "—".to_string()) hint="Monitored addresses" />
                <Kpi label="Transactions" value=overview().map(|value| format_compact(value.total_transactions as f64)).unwrap_or_else(|| "—".to_string()) hint="Indexed rows" />
                <Kpi label="Clusters" value=overview().map(|value| format_compact(value.total_clusters as f64)).unwrap_or_else(|| "—".to_string()) hint="Graph components" />
                <Kpi label="Alerts" value=overview().map(|_| format_compact(data.total_alert_count.get() as f64)).unwrap_or_else(|| "—".to_string()) hint="All open signals" />
                <Kpi label="Critical" value=overview().map(|value| format_compact(value.critical_alerts as f64)).unwrap_or_else(|| "—".to_string()) hint="Needs action" />
                <Kpi label="Blocked" value=overview().map(|_| format_compact(data.total_blocked_count.get() as f64)).unwrap_or_else(|| "—".to_string()) hint="Held transfers" />
                <Kpi label="Scan p95" value=overview().map(|value| format!("{:.0} ms", value.scan_latency_p95_ms)).unwrap_or_else(|| "—".to_string()) hint="Last 200 decisions" />
                <Kpi label="Alerts today" value=overview().map(|value| format_compact(value.alerts_today as f64)).unwrap_or_else(|| "—".to_string()) hint="Since 00:00 UTC" />
            </div>

            <Zone label="RISK DISTRIBUTION">
                <ZoneBody>
                    <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {move || {
                            let value = overview();
                            let cell = |count: Option<i64>| {
                                count
                                    .map(|count| format_compact(count as f64))
                                    .unwrap_or_else(|| "—".to_string())
                            };
                            let bands = value.as_ref().map(|v| (v.risk_critical, v.risk_high, v.risk_medium, v.risk_low));
                            [
                                ("Critical", ">= 85", cell(bands.map(|bands| bands.0))),
                                ("High", "70–84", cell(bands.map(|bands| bands.1))),
                                ("Medium", "50–69", cell(bands.map(|bands| bands.2))),
                                ("Low", "< 50", cell(bands.map(|bands| bands.3))),
                            ].into_iter().map(|(label, band, count)| view! {
                                <Kpi label=label value=count hint=band />
                            }).collect_view()
                        }}
                    </div>
                </ZoneBody>
            </Zone>

            <div class="grid items-start gap-4 min-[1400px]:grid-cols-2">
                <Zone label="LIVE THREAT STREAM">
                    <ZoneBody>
                        {move || {
                            let rows = alerts();
                            if rows.is_empty() {
                                empty_state("No alerts returned by the API.", data.core_settled.get())
                            } else {
                                view! {
                                    <Table>
                                        <TableHeader><TableRow>
                                            <TableHead>"Severity"</TableHead><TableHead>"Wallet"</TableHead>
                                            <TableHead>"Type"</TableHead><TableHead>"Detected"</TableHead>
                                        </TableRow></TableHeader>
                                        <TableBody>
                                            {rows.into_iter().take(8).map(|alert| {
                                                let variant = risk_variant(alert.risk_score.unwrap_or(0.0));
                                                view! {
                                                    <TableRow>
                                                        <TableCell><Badge variant=variant>{alert.severity.clone()}</Badge></TableCell>
                                                        <TableCell>
                                                            <a class="font-mono text-[0.7rem] text-dim hover:text-hazard-text" href=format!("/insights/wallet/{}", alert.wallet_address)>
                                                                {format_address_dash(Some(&alert.wallet_address))}
                                                            </a>
                                                        </TableCell>
                                                        <TableCell><span class="text-[11px] text-ghost">{alert.alert_type.clone()}</span></TableCell>
                                                        <TableCell><span class="font-mono text-[0.68rem] text-ghost">{format_date_time(Some(&alert.detected_at))}</span></TableCell>
                                                    </TableRow>
                                                }
                                            }).collect_view()}
                                        </TableBody>
                                    </Table>
                                }.into_any()
                            }
                        }}
                    </ZoneBody>
                </Zone>

                <Zone label="BLOCKED TRANSFERS">
                    <ZoneBody>
                        {move || {
                            let rows = blocked();
                            if rows.is_empty() {
                                empty_state("No blocked transfers returned by the API.", data.core_settled.get())
                            } else {
                                view! {
                                    <Table>
                                        <TableHeader><TableRow>
                                            <TableHead>"Sender"</TableHead><TableHead>"Receiver"</TableHead>
                                            <TableHead>"ETH"</TableHead><TableHead>"Risk"</TableHead>
                                        </TableRow></TableHeader>
                                        <TableBody>
                                            {rows.into_iter().take(8).map(|item| {
                                                let variant = risk_variant(item.risk_score);
                                                view! {
                                                    <TableRow>
                                                        <TableCell><span class="font-mono text-[0.68rem] text-dim">{format_address_dash(Some(&item.sender_address))}</span></TableCell>
                                                        <TableCell><span class="font-mono text-[0.68rem] text-dim">{format_address_dash(Some(&item.receiver_address))}</span></TableCell>
                                                        <TableCell><span class="font-mono text-[0.72rem] text-phosphor">{format!("{:.4}", item.amount_eth)}</span></TableCell>
                                                        <TableCell><Badge variant=variant>{format!("{:.0}", item.risk_score)}</Badge></TableCell>
                                                    </TableRow>
                                                }
                                            }).collect_view()}
                                        </TableBody>
                                    </Table>
                                }.into_any()
                            }
                        }}
                    </ZoneBody>
                </Zone>
            </div>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 22 — Scan console
// ---------------------------------------------------------------------------

/// Shared with the Test workspace's wallet fixture form so both surfaces accept
/// exactly the same addresses (the CRUD form used to re-implement this check).
pub fn is_scan_address(value: &str) -> bool {
    let normalized = value.trim().to_lowercase();
    normalized.len() == 42
        && normalized.starts_with("0x")
        && normalized[2..].chars().all(|c| c.is_ascii_hexdigit())
}

#[component]
pub fn ScanConsolePanel() -> impl IntoView {
    scan_console_zone("SCAN CONSOLE")
}

/// The scan console's body. Split out from the component so the Test workspace
/// can embed it under its own group heading without a props struct or a second
/// copy of the scan state.
pub fn scan_console_zone(label: &'static str) -> impl IntoView {
    // Panel-local state lives in DashboardData so the 2s poll re-render does
    // not wipe an in-flight scan or its result.
    let data = expect_context::<DashboardData>();
    let address = data.scan_address;
    let busy = data.scan_busy;
    let result = data.scan_result;
    let error = data.scan_error;
    let tx_limit = data.scan_tx_limit;
    let window_days = data.scan_window_days;

    let run = Callback::new(move |_: web_sys::MouseEvent| {
        if busy.get_untracked() {
            return;
        }
        let value = address.get_untracked().trim().to_lowercase();
        if !is_scan_address(&value) {
            error.set(Some(
                "Wallet address must be 0x + 40 hex characters.".to_string(),
            ));
            return;
        }
        busy.set(true);
        error.set(None);
        // A new attempt must never leave the previous wallet's result on
        // screen: that reads as "this address scores X" when it does not.
        result.set(None);
        let limit = tx_limit.get_untracked();
        let days = window_days.get_untracked();
        let data = data.clone();
        spawn_local(async move {
            match api::scan_wallet(&value, true, limit, days, "ethereum").await {
                Ok(scan) => data.scan_result.set(Some(scan)),
                Err(message) => data.scan_error.set(Some(message)),
            }
            data.scan_busy.set(false);
        });
    });

    view! {
        <Zone label=label>
            <ZoneBody class="flex flex-col gap-4">
                <p class="text-[12.5px] leading-relaxed text-dim">
                    "Run the detection pipeline for any wallet address, including one this ledger has never seen. Results come from the live scan API; nothing is simulated in the browser."
                </p>
                <div class="flex flex-wrap items-center gap-2">
                    <input
                        class="terminal-input min-w-0 flex-1"
                        prop:value=move || address.get()
                        placeholder="0x…"
                        aria-label="Wallet address to scan"
                        on:input=move |ev| {
                            if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                address.set(input.value());
                            }
                        }
                    />
                    <button
                        type="button"
                        class="btn-primary btn-md shrink-0"
                        disabled=move || busy.get()
                        on:click=move |ev| run.run(ev)
                    >
                        {move || if busy.get() { "Scanning…" } else { "Run scan" }}
                    </button>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                    <label class="flex items-center gap-2 text-[11.5px] text-dim">
                        <span class="font-mono uppercase tracking-[0.08em] text-ghost">"Window"</span>
                        <select
                            class="terminal-input"
                            aria-label="Scan window in days"
                            prop:value=move || window_days.get().to_string()
                            on:change=move |ev| {
                                if let Some(target) = ev.target().and_then(|value| value.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                    if let Ok(days) = target.value().parse::<i64>() {
                                        window_days.set(days);
                                    }
                                }
                            }
                        >
                            <option value="7">"7 days"</option>
                            <option value="30">"30 days"</option>
                            <option value="90">"90 days"</option>
                            <option value="365">"1 year"</option>
                            <option value="3650">"10 years"</option>
                        </select>
                    </label>
                    <label class="flex items-center gap-2 text-[11.5px] text-dim">
                        <span class="font-mono uppercase tracking-[0.08em] text-ghost">"Tx limit"</span>
                        <select
                            class="terminal-input"
                            aria-label="Maximum transactions to analyse"
                            prop:value=move || tx_limit.get().to_string()
                            on:change=move |ev| {
                                if let Some(target) = ev.target().and_then(|value| value.dyn_into::<web_sys::HtmlSelectElement>().ok()) {
                                    if let Ok(limit) = target.value().parse::<i64>() {
                                        tx_limit.set(limit);
                                    }
                                }
                            }
                        >
                            <option value="50">"50"</option>
                            <option value="200">"200"</option>
                            <option value="500">"500"</option>
                            <option value="1000">"1000"</option>
                        </select>
                    </label>
                    <span class="text-[11px] text-ghost">
                        "The window bounds the transactions analysed; an existing standing risk score is kept separately."
                    </span>
                </div>
                {move || error.get().map(|message| view! {
                    <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] leading-relaxed text-hazard-text">
                        {message}
                    </p>
                })}
                {move || result.get().map(|scan| {
                    let variant = risk_variant(scan.headline_score);
                    let detected = scan.signals.iter().filter(|signal| signal.detected).count();
                    let model = scan
                        .model_version
                        .clone()
                        .or_else(|| scan.model.clone())
                        .unwrap_or_else(|| "model n/a".to_string());
                    let schema = scan
                        .schema_version
                        .clone()
                        .unwrap_or_else(|| "risk-result/legacy".to_string());
                    let policy = scan
                        .policy_version
                        .clone()
                        .unwrap_or_else(|| "policy n/a".to_string());
                    let evidence = scan
                        .evidence_id
                        .clone()
                        .unwrap_or_else(|| "no evidence".to_string());
                    let evidence_short = if evidence.len() > 10 {
                        format!("{}…", &evidence[..8])
                    } else {
                        evidence.clone()
                    };
                    let policy_short = policy.split('@').next().unwrap_or(&policy).to_string();
                    let assessment = scan.assessment_score;
                    let assessment_level = if scan.assessment_level.is_empty() {
                        scan.risk_level.clone()
                    } else {
                        scan.assessment_level.clone()
                    };
                    let retained = scan.score_retained;
                    let retained_source = if scan.score_source.is_empty() {
                        "standing intelligence".to_string()
                    } else {
                        scan.score_source.clone()
                    };
                    view! {
                        <div class="flex flex-col gap-3 rounded-[20px] border border-frame bg-elev px-4 py-4">
                            <div class="flex flex-wrap items-baseline gap-2 font-mono text-[0.7rem] text-ghost">
                                <span class="uppercase tracking-[0.1em]">"Result for"</span>
                                <a
                                    class="break-all text-hazard-text hover:underline"
                                    href=format!("/insights/wallet/{}", scan.address)
                                >
                                    {scan.address.clone()}
                                </a>
                                {scan.wallet_created.then(|| view! {
                                    <span class="rounded-full bg-hazard-glass px-2 py-0.5 text-[0.62rem] uppercase tracking-[0.08em] text-hazard-text">
                                        "Added to ledger"
                                    </span>
                                })}
                            </div>
                            <div class="flex flex-wrap items-center gap-3">
                                <div class="flex flex-col gap-1">
                                    <span class="font-mono text-[0.68rem] uppercase tracking-[0.1em] text-ghost">
                                        {if retained { "Screening score" } else { "Risk score" }}
                                    </span>
                                    <div class="flex items-center gap-2">
                                        <span class="font-mono text-[30px] font-black leading-none tracking-[-0.05em] text-phosphor">
                                            {format!("{:.1}%", scan.headline_score)}
                                        </span>
                                        <Badge variant=variant>{scan.headline_level.clone()}</Badge>
                                    </div>
                                </div>
                                {retained.then(|| view! {
                                    <div class="border-l border-frame pl-3">
                                        <span class="font-mono text-[0.68rem] uppercase tracking-[0.1em] text-ghost">
                                            "This scan"
                                        </span>
                                        <div class="flex items-center gap-2">
                                            <span class="font-mono text-[20px] font-bold leading-none tracking-[-0.04em] text-dim">
                                                {format!("{assessment:.1}%")}
                                            </span>
                                            <Badge variant=risk_variant(assessment)>{assessment_level}</Badge>
                                        </div>
                                    </div>
                                })}
                                <span class="ml-auto font-mono text-[0.68rem] text-ghost">{model}</span>
                            </div>
                            {retained.then(|| view! {
                                <p class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12px] leading-relaxed text-dim">
                                    {format!(
                                        "This window scored {assessment:.1}%. The higher standing score of {:.1}% is retained for transfer screening because its source is {retained_source}; a quiet window does not clear a standing flag.",
                                        scan.retained_score,
                                    )}
                                </p>
                            })}
                            <p class="text-[12.5px] leading-relaxed text-dim">{scan.recommended_action.clone()}</p>
                            {scan.decision_basis.clone().map(|basis| {
                                let label = match basis.score_source.as_str() {
                                    "rules_graph_ml" => "rules + graph + ML",
                                    "ml_only" => "ML only",
                                    "rules_graph" => "rules + graph",
                                    "no_signal" => "no signal",
                                    other => other,
                                }
                                .to_string();
                                let tone = if basis.score_source == "rules_graph_ml"
                                    || basis.score_source == "ml_only"
                                {
                                    "low"
                                } else if basis.score_source == "no_signal" {
                                    "outline"
                                } else {
                                    "medium"
                                };
                                view! {
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span class="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ghost">"Decided by"</span>
                                        <Badge variant=tone>{label.clone()}</Badge>
                                        {basis.ml_advisory.then(|| view! {
                                            <span class="font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ghost">
                                                {if basis.ml_decision_eligible { "ML active" } else { "ML advisory" }}
                                            </span>
                                        })}
                                    </div>
                                }.into_any()
                            })}
                            <p class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">
                                {format!(
                                    "confidence {:.0}% · {} detections · {} tx analysed · {}",
                                    scan.confidence * 100.0,
                                    scan.detection_count,
                                    scan.transaction_count,
                                    if scan.stale { "stale" } else { "fresh" },
                                )}
                            </p>
                            <p
                                class="font-mono text-[0.68rem] text-ghost"
                                title=format!("{policy} · evidence {evidence}")
                            >
                                {format!(
                                    "{schema} · signals {detected}/{} · policy {policy_short} · evidence {evidence_short}",
                                    scan.signals.len(),
                                )}
                            </p>
                        </div>
                    }.into_any()
                })}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 4 — Alert queue
// ---------------------------------------------------------------------------

#[component]
pub fn AlertQueuePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    let data_for_ack = data.clone();
    let ack_busy = RwSignal::new(None::<String>);
    let ack_error = RwSignal::new(None::<String>);

    let acknowledge = Callback::new(move |alert_id: String| {
        if ack_busy.get_untracked().is_some() {
            return;
        }
        ack_busy.set(Some(alert_id.clone()));
        ack_error.set(None);
        let data = data_for_ack.clone();
        spawn_local(async move {
            match api::acknowledge_alert(&alert_id).await {
                Ok(_) => {
                    // Reflect the new state immediately instead of waiting for
                    // the next poll (up to 2s of a stale "open" row).
                    let mut rows = data.recent_alerts.get_untracked();
                    for row in rows.iter_mut() {
                        if row.alert_id == alert_id {
                            row.acknowledged = true;
                        }
                    }
                    data.recent_alerts.set(rows);
                }
                Err(message) => ack_error.set(Some(message)),
            }
            ack_busy.set(None);
        });
    });

    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {move || data.alerts_summary.get().map(|summary| view! {
                    <Kpi label="Today" value=summary.today.to_string() hint="New alerts" />
                    <Kpi label="Critical" value=summary.critical.to_string() hint="P1" />
                    <Kpi label="High" value=summary.high.to_string() hint="P2" />
                    <Kpi label="Medium" value=summary.medium.to_string() hint="P3" />
                    <Kpi label="Low" value=summary.low.to_string() hint="P4" />
                })}
            </div>
            {move || ack_error.get().map(|message| view! {
                <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12px] text-hazard-text">
                    {message}
                </p>
            })}
            <Zone label="ALERT QUEUE">
                <ZoneBody>
                    {move || {
                        let rows = data.recent_alerts.get();
                        if rows.is_empty() {
                            empty_state("No alerts returned by the API.", data.core_settled.get())
                        } else {
                            view! {
                                <Table>
                                    <TableHeader><TableRow>
                                        <TableHead>"Severity"</TableHead><TableHead>"Wallet"</TableHead>
                                        <TableHead>"Type"</TableHead><TableHead>"Message"</TableHead>
                                        <TableHead>"Risk"</TableHead><TableHead>"Detected"</TableHead>
                                        <TableHead>"State"</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {rows.into_iter().map(|alert| {
                                            // Badge follows the alert's severity, not the
                                            // score: blocked-transfer alerts carry no score
                                            // (`risk_score: null`), and defaulting that to 0
                                            // painted a HIGH alert in the "low" colour.
                                            let variant = severity_pill_variant(&alert.severity);
                                            let alert_id = alert.alert_id.clone();
                                            let acknowledged = alert.acknowledged;
                                            let busy_this = ack_busy.get().as_deref() == Some(alert_id.as_str());
                                            view! {
                                                <TableRow>
                                                    <TableCell><Badge variant=variant>{alert.severity.clone()}</Badge></TableCell>
                                                    <TableCell>
                                                        <a class="font-mono text-[0.7rem] text-dim hover:text-hazard-text" href=format!("/insights/wallet/{}", alert.wallet_address)>
                                                            {format_address_dash(Some(&alert.wallet_address))}
                                                        </a>
                                                    </TableCell>
                                                    <TableCell><span class="text-[11px] text-ghost">{alert.alert_type.clone()}</span></TableCell>
                                                    <TableCell><span class="text-[11px] text-dim">{alert.message.clone()}</span></TableCell>
                                                    <TableCell>
                                                        <span class="font-mono text-[0.72rem] text-phosphor">
                                                            {alert.risk_score.map(|score| format!("{score:.0}")).unwrap_or_else(|| "—".to_string())}
                                                        </span>
                                                    </TableCell>
                                                    <TableCell><span class="font-mono text-[0.68rem] text-ghost">{format_date_time(Some(&alert.detected_at))}</span></TableCell>
                                                    <TableCell>
                                                        {if acknowledged {
                                                            let who = alert.acknowledged_by.clone().unwrap_or_else(|| "analyst".to_string());
                                                            view! {
                                                                <span
                                                                    class="font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ghost"
                                                                    title=format_date_time(alert.acknowledged_at.as_deref())
                                                                >
                                                                    {format!("ack · {who}")}
                                                                </span>
                                                            }.into_any()
                                                        } else {
                                                            let id = alert_id.clone();
                                                            view! {
                                                                <button
                                                                    type="button"
                                                                    class="btn-ghost btn-sm"
                                                                    disabled=move || busy_this || ack_busy.get().is_some()
                                                                    on:click=move |_| acknowledge.run(id.clone())
                                                                >
                                                                    {if busy_this { "Saving…" } else { "Acknowledge" }}
                                                                </button>
                                                            }.into_any()
                                                        }}
                                                    </TableCell>
                                                </TableRow>
                                            }
                                        }).collect_view()}
                                    </TableBody>
                                </Table>
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 5 — Case queue
// ---------------------------------------------------------------------------

#[component]
pub fn CaseQueuePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label="Matching" value=data.total_case_count.get().to_string() hint="Cases in scope" />
                {move || data.case_summary.get().map(|summary| view! {
                    <Kpi label="Unassigned" value=summary.unassigned.to_string() hint="Awaiting analyst" />
                    <Kpi label="High-risk" value=summary.high_risk_unassigned.to_string() hint="Unassigned P1" />
                    <Kpi label="Statuses" value=summary.totals.len().to_string() hint="Distinct states" />
                })}
            </div>
            <Zone label="CASE QUEUE">
                <ZoneBody>
                    {move || {
                        let rows = data.case_items.get();
                        if rows.is_empty() {
                            empty_state("No cases returned by the API.", data.settled.get())
                        } else {
                            view! {
                                <Table>
                                    <TableHeader><TableRow>
                                        <TableHead>"Tx"</TableHead><TableHead>"Status"</TableHead>
                                        <TableHead>"Risk"</TableHead><TableHead>"Assigned"</TableHead>
                                        <TableHead>"Reason"</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {rows.into_iter().map(|item: CaseItem| {
                                            let variant = risk_variant(item.risk_score.unwrap_or(0.0));
                                            view! {
                                                <TableRow>
                                                    <TableCell>
                                                        <a class="font-mono text-[0.7rem] text-dim hover:text-hazard-text" href=format!("/insights/case/{}", item.tx_hash)>
                                                            {format_address_dash(Some(&item.tx_hash))}
                                                        </a>
                                                    </TableCell>
                                                    <TableCell><Badge variant="outline">{item.status.clone()}</Badge></TableCell>
                                                    <TableCell><Badge variant=variant>{format!("{:.0}", item.risk_score.unwrap_or(0.0))}</Badge></TableCell>
                                                    <TableCell><span class="text-[11px] text-ghost">{item.assigned_to.clone().unwrap_or_else(|| "unassigned".to_string())}</span></TableCell>
                                                    <TableCell><span class="text-[11px] text-ghost">{item.flag_reason.clone().unwrap_or_else(|| "—".to_string())}</span></TableCell>
                                                </TableRow>
                                            }
                                        }).collect_view()}
                                    </TableBody>
                                </Table>
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 6 — Notifications
// ---------------------------------------------------------------------------

#[component]
pub fn NotificationPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="NOTIFICATIONS">
            <ZoneBody>
                {move || {
                    let rows: Vec<NotificationEvent> = data.notification_events.get();
                    simple_table(
                        vec!["Channel", "Recipient", "Severity", "Status", "Message", "Created"],
                        rows.into_iter().map(|item| vec![
                            item.channel, item.recipient, item.severity, item.status, item.message,
                            format_date_time(item.created_at.as_deref()),
                        ]).collect(),
                    data.settled.get())
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 7 — Policy rules
// ---------------------------------------------------------------------------

#[component]
pub fn PolicyRulesPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="POLICY RULES">
            <ZoneBody>
                {move || {
                    let rows: Vec<PolicyRule> = data.policy_rules.get();
                    simple_table(
                        vec!["Rule", "Min risk", "Blacklist", "Suspended", "Priority", "Active"],
                        rows.into_iter().map(|item| vec![
                            item.rule_name, format!("{:.0}", item.min_risk_score),
                            item.block_blacklisted.to_string(), item.block_suspended.to_string(),
                            item.priority.to_string(), item.is_active.to_string(),
                        ]).collect(),
                    data.settled.get())
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 8 — Audit
// ---------------------------------------------------------------------------

#[component]
pub fn AuditPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    let chain_valid = move || {
        data.audit_verify
            .get()
            .and_then(|value| value.get("valid").and_then(|inner| inner.as_bool()))
    };
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {move || data.audit_completeness.get().map(|audit| view! {
                    <Kpi label="Completeness" value=format!("{:.1}%", audit.completeness_pct) hint="Required actions covered" />
                    <Kpi label="Present" value=audit.present_actions.to_string() hint="Audit actions seen" />
                    <Kpi label="Required" value=audit.required_actions.to_string() hint="Required set" />
                    <Kpi label="Period" value=format!("{}d", audit.period_days) hint="Lookback" />
                })}
                {move || chain_valid().map(|valid| view! {
                    <Kpi label="Chain" value=if valid { "valid" } else { "broken" } hint="Hash chain" />
                })}
            </div>
            <div class="flex flex-wrap gap-2">
                <a class="btn-ghost btn-sm" href="/api/ops/compliance/reporting/export?format=evidence&days=30">"Export evidence JSON"</a>
                <a class="btn-ghost btn-sm" href="/api/ops/compliance/reporting/export?format=metrics&days=30">"Export metrics"</a>
            </div>
            <Zone label="DECISION EVIDENCE">
                <ZoneBody>
                    {move || {
                        let rows = data.evidence.get();
                        if rows.is_empty() {
                            return empty_state("No decision evidence returned by the API.", data.settled.get());
                        }
                        view! {
                            <Table>
                                <TableHeader><TableRow>
                                    <TableHead>"Event"</TableHead><TableHead>"Wallet"</TableHead>
                                    <TableHead>"Decision"</TableHead><TableHead>"Risk"</TableHead>
                                    <TableHead>"Policy"</TableHead><TableHead>"Chain"</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {rows.into_iter().take(20).map(|event| {
                                        let event_id = event.get("event_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                        let wallet = event.get("wallet").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                        let decision = event.get("decision").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                        let risk = event.get("risk").and_then(|v| v.as_f64()).unwrap_or(0.0);
                                        let policy = event.get("policy_version").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                        let valid = event.get("valid").and_then(|v| v.as_bool()).unwrap_or(false);
                                        let variant = risk_variant(risk);
                                        let policy_short = policy.split('@').next().unwrap_or(&policy).to_string();
                                        view! {
                                            <TableRow>
                                                <TableCell><span class="font-mono text-[0.68rem] text-dim" title=event_id.clone()>{event_id.chars().take(10).collect::<String>()}</span></TableCell>
                                                <TableCell>
                                                    <a class="font-mono text-[0.68rem] text-hazard-text underline" href=format!("/insights/wallet/{wallet}")>{format_address_dash(Some(&wallet))}</a>
                                                </TableCell>
                                                <TableCell><span class="font-mono text-[0.68rem] text-dim">{decision}</span></TableCell>
                                                <TableCell><Badge variant=variant>{format!("{risk:.0}")}</Badge></TableCell>
                                                <TableCell><span class="font-mono text-[0.65rem] text-ghost">{policy_short}</span></TableCell>
                                                <TableCell><Badge variant=if valid { "low" } else { "critical" }>{if valid { "valid" } else { "broken" }}</Badge></TableCell>
                                            </TableRow>
                                        }
                                    }).collect_view()}
                                </TableBody>
                            </Table>
                        }.into_any()
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="COMPLETENESS CHECKS">
                <ZoneBody>
                    {move || {
                        let checks = data.audit_completeness.get().map(|audit| audit.checks).unwrap_or_default();
                        simple_table(
                            vec!["Action", "Count", "Present"],
                            checks.into_iter().map(|check| vec![check.action_type, check.count.to_string(), check.present.to_string()]).collect(),
                        data.settled.get())
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="GAPS">
                <ZoneBody>
                    {move || {
                        let gaps: Option<AuditGap> = data.audit_gaps.get();
                        let rows = gaps.map(|value| value.missing_actions).unwrap_or_default();
                        simple_table(
                            vec!["Action", "Owner", "Reason", "Next step"],
                            rows.into_iter().map(|gap| vec![gap.action_type, gap.owner_role, gap.reason, gap.recommended_next_step]).collect(),
                        data.settled.get())
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 9 — Batch upload
// ---------------------------------------------------------------------------

#[component]
pub fn BatchUploadPanel() -> impl IntoView {
    batch_upload_zones("BATCH INGEST")
}

/// Batch ingest + result zones. Split out so the Test workspace can relabel the
/// ingest group without duplicating the parse/submit state.
pub fn batch_upload_zones(label: &'static str) -> impl IntoView {
    let data = expect_context::<DashboardData>();
    let csv = data.batch_csv;
    let result = data.batch_result;
    let error = data.batch_error;
    let busy = data.batch_busy;

    let parsed = Memo::new(move |_| crate::csv::parse_csv(&csv.get()));
    let issues = move || parsed.get().issues.clone();
    let row_count = move || parsed.get().rows.len();

    let submit = Callback::new(move |_: web_sys::MouseEvent| {
        let parsed = parsed.get_untracked();
        if parsed.rows.is_empty() {
            error.set(Some(
                "No valid rows. Expected from_address, to_address, amount.".to_string(),
            ));
            return;
        }
        if !parsed.issues.is_empty() {
            // Submitting would silently drop the rejected rows somewhere else;
            // make the operator fix them here instead.
            error.set(Some(format!(
                "Fix {} invalid row{} before submitting.",
                parsed.issues.len(),
                if parsed.issues.len() == 1 { "" } else { "s" },
            )));
            return;
        }
        busy.set(true);
        error.set(None);
        result.set(serde_json::Value::Null);
        spawn_local(async move {
            match api::json_init(
                "POST",
                Some(serde_json::json!({ "transfers": parsed.to_payload() })),
            ) {
                Ok(init) => match api::fetch_api_mutate("/api/transfers/batch", init).await {
                    Ok(response) => {
                        let status = response.status();
                        match crate::dashboard_data::response_json(&response).await {
                            Ok(value) => result.set(value),
                            Err(message) => error.set(Some(format!("HTTP {status}: {message}"))),
                        }
                    }
                    Err(message) => error.set(Some(message)),
                },
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    view! {
        <div class="flex flex-col gap-4">
            <Zone label=label>
                <ZoneBody class="flex flex-col gap-3">
                    <p class="text-[12.5px] leading-relaxed text-dim">
                        "Paste CSV rows: from_address, to_address, amount. The backend screens every row and applies the batch all-or-nothing."
                    </p>
                    <textarea
                        class="terminal-input min-h-[160px] w-full font-mono text-[11px]"
                        placeholder="from_address,to_address,amount"
                        aria-label="Batch transfer CSV"
                        prop:value=move || csv.get()
                        on:input=move |ev: web_sys::Event| {
                            if let Some(target) = ev.target().and_then(|value| value.dyn_into::<web_sys::HtmlTextAreaElement>().ok()) {
                                csv.set(target.value());
                            }
                        }
                    ></textarea>
                    <div class="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            class="btn-primary btn-md shrink-0"
                            disabled=move || busy.get() || !issues().is_empty()
                            on:click=move |ev| submit.run(ev)
                        >
                            {move || if busy.get() { "Uploading…" } else { "Submit batch" }}
                        </button>
                        <span class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">
                            {move || {
                                let issues = issues().len();
                                if row_count() == 0 && issues == 0 {
                                    "No rows yet".to_string()
                                } else if issues == 0 {
                                    format!("{} row(s) ready", row_count())
                                } else {
                                    format!("{} ready · {issues} need fixing", row_count())
                                }
                            }}
                        </span>
                        {move || error.get().map(|message| view! {
                            <span class="text-[11.5px] text-hazard-text">{message}</span>
                        })}
                    </div>
                    {move || {
                        let issues = issues();
                        if issues.is_empty() {
                            ().into_any()
                        } else {
                            view! {
                                <div class="rounded-[16px] border border-hazard-hair bg-hazard-glass px-3 py-2">
                                    <p class="mb-1 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-hazard-text">
                                        {format!("Invalid rows ({})", issues.len())}
                                    </p>
                                    <ul class="flex flex-col gap-1">
                                        {issues.into_iter().map(|issue| view! {
                                            <li class="font-mono text-[0.7rem] leading-relaxed text-dim">
                                                {format!("line {}: {} — {}", issue.line, issue.reason, issue.raw)}
                                            </li>
                                        }).collect_view()}
                                    </ul>
                                </div>
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="RESULT">
                <ZoneBody>
                    {move || {
                        let value = result.get();
                        if value.is_null() {
                            view! { <Empty message="Submit a CSV to see the screening result.".to_string() /> }.into_any()
                        } else {
                            batch_result_view(&value)
                        }
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

/// Render the batch response as a table. The API returns per-row values and
/// either `results` or `failures`; dumping raw JSON made operators scan a wall
/// of text to find the one rejected row.
pub fn batch_result_view(value: &Value) -> AnyView {
    let success = value
        .get("success_count")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let failed = value
        .get("failed_count")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let total = value.get("total").and_then(|v| v.as_i64()).unwrap_or(0);
    let message = value
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mut rows: Vec<Vec<String>> = Vec::new();
    if let Some(results) = value.get("results").and_then(|v| v.as_array()) {
        for item in results {
            rows.push(vec![
                "applied".to_string(),
                item.get("from_address")
                    .or_else(|| item.get("from"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("—")
                    .to_string(),
                item.get("to_address")
                    .or_else(|| item.get("to"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("—")
                    .to_string(),
                item.get("amount_eth")
                    .and_then(|v| v.as_f64())
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_else(|| "—".to_string()),
                item.get("tx_hash")
                    .and_then(|v| v.as_str())
                    .map(|v| format_address_dash(Some(v)))
                    .unwrap_or_else(|| "—".to_string()),
                "—".to_string(),
            ]);
        }
    }
    if let Some(failures) = value.get("failures").and_then(|v| v.as_array()) {
        for item in failures {
            rows.push(vec![
                item.get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("rejected")
                    .to_string(),
                item.get("from")
                    .and_then(|v| v.as_str())
                    .unwrap_or("—")
                    .to_string(),
                item.get("to")
                    .and_then(|v| v.as_str())
                    .unwrap_or("—")
                    .to_string(),
                item.get("amount_eth")
                    .and_then(|v| v.as_f64())
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_else(|| "—".to_string()),
                "—".to_string(),
                item.get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("rejected")
                    .to_string(),
            ]);
        }
    }

    view! {
        <div class="flex flex-col gap-3">
            <p class="text-[12.5px] leading-relaxed text-dim">
                {if message.is_empty() {
                    format!("{success} applied · {failed} rejected · {total} submitted")
                } else {
                    format!("{message} — {success} applied · {failed} rejected of {total}")
                }}
            </p>
            {if rows.is_empty() {
                view! { <Empty message="The API returned no per-row detail.".to_string() /> }.into_any()
            } else {
                simple_table(
                    vec!["Status", "From", "To", "Amount ETH", "Tx", "Error"],
                    rows,
                    true,
                )
            }}
        </div>
    }.into_any()
}

// ---------------------------------------------------------------------------
// 10 — Reporting summary
// ---------------------------------------------------------------------------

#[component]
pub fn ReportingSummaryPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {move || data.reporting_summary.get().map(|report| view! {
                    <Kpi label="Alerts" value=report.kpis.alerts_total.to_string() hint="30-day total" />
                    <Kpi label="Critical" value=report.kpis.critical_alerts.to_string() hint="30-day total" />
                    <Kpi label="Blocked" value=report.kpis.blocked_total.to_string() hint="30-day total" />
                    <Kpi label="Blocked value" value=format_eth_units(report.kpis.blocked_value_eth) hint="ETH" />
                })}
            </div>
            <Zone label="OPERATIONS">
                <ZoneBody class="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {move || data.reporting_summary.get().map(|report| view! {
                        <Kpi label="Active policy" value=report.kpis.policy_rules_active.to_string() hint="Rules enforced" />
                        <Kpi label="Audit events" value=format_compact(report.kpis.audit_events as f64) hint="Actions logged" />
                        <Kpi label="Notifications" value=report.kpis.notifications_sent.to_string() hint="Sent in period" />
                        <Kpi label="Notify failures" value=report.kpis.notifications_failed.to_string() hint="Delivery errors" />
                    })}
                </ZoneBody>
            </Zone>

            <Zone label="CONTROL EFFECTIVENESS">
                <ZoneBody class="grid grid-cols-2 gap-3 md:grid-cols-3">
                    {move || data.control_effectiveness.get().map(|control| view! {
                        // The backend divides blocks by *actionable* (HIGH/CRITICAL)
                        // alerts, so the result is a ratio, not a percentage: with a
                        // handful of alerts it prints 1500%. Render it as one.
                        <Kpi
                            label="Block ratio"
                            value=format!("{:.1}×", control.metrics.block_rate_pct / 100.0)
                            hint="Blocks per actionable alert"
                        />
                        <Kpi label="Precision proxy" value=format!("{:.1}%", control.metrics.fraud_precision_proxy_pct) hint="Fraud cases" />
                        <Kpi label="Decision coverage" value=control.metrics.decision_coverage.to_string() hint="Cases reviewed" />
                    })}
                </ZoneBody>
            </Zone>

            <Zone label="CASE OUTCOMES">
                <ZoneBody>
                    {move || {
                        let rows: Vec<Vec<String>> = data
                            .reporting_summary
                            .get()
                            .map(|report| {
                                let mut rows: Vec<Vec<String>> = report
                                    .cases
                                    .into_iter()
                                    .map(|(status, count)| {
                                        vec![status, count.as_i64().unwrap_or(0).to_string()]
                                    })
                                    .collect();
                                // Biggest bucket first: PENDING dwarfs the decided
                                // outcomes, so an unordered map reads as noise.
                                rows.sort_by_key(|row| {
                                    std::cmp::Reverse(
                                        row.get(1).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                                    )
                                });
                                rows
                            })
                            .unwrap_or_default();
                        simple_table(
                            vec!["Case status", "Count"],
                            rows,
                            data.settled.get(),
                        )
                    }}
                </ZoneBody>
            </Zone>

            <Zone label="AUDIT GAPS">
                <ZoneBody>
                    {move || {
                        let rows: Vec<Vec<String>> = data
                            .audit_gaps
                            .get()
                            .map(|gaps| {
                                gaps.missing_actions
                                    .into_iter()
                                    .map(|gap| {
                                        vec![
                                            gap.action_type,
                                            gap.owner_role,
                                            gap.reason,
                                            gap.recommended_next_step,
                                        ]
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        simple_table(
                            vec!["Action", "Owner", "Why it is missing", "Next step"],
                            rows,
                            data.settled.get(),
                        )
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 11 — Feature store
// ---------------------------------------------------------------------------

#[component]
pub fn FeatureStorePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="FEATURE STORE">
            <ZoneBody>
                {move || {
                    let rows: Vec<FeatureConfig> = data.feature_configs.get();
                    simple_table(
                        vec!["Feature", "Enabled", "Expression", "Updated"],
                        rows.into_iter().map(|item| vec![
                            item.feature_key, item.enabled.to_string(),
                            item.expression.unwrap_or_else(|| "—".to_string()),
                            format_date_time(item.updated_at.as_deref()),
                        ]).collect(),
                    data.settled.get())
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 12 — Model registry
// ---------------------------------------------------------------------------

#[component]
pub fn ModelRegistryPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="MODEL REGISTRY">
            <ZoneBody>
                {move || {
                    let rows: Vec<ModelRegistryItem> = data.model_registry.get();
                    simple_table(
                        vec!["Model", "Version", "Framework", "Active", "Promoted"],
                        rows.into_iter().map(|item| vec![
                            item.model_name, item.version, item.framework,
                            item.is_active.to_string(), format_date_time(item.promoted_at.as_deref()),
                        ]).collect(),
                    data.settled.get())
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 19 — Settings
// ---------------------------------------------------------------------------

/// Settings used to be a placeholder. It now reports the configuration the
/// service is *actually* running: active model, enforced policy, enabled
/// features, chain wiring and integrity posture, all read from the same poll as
/// the panels they summarise. Controls stay on their owning surface; this page
/// is the read-only snapshot an operator checks before trusting them.
#[component]
pub fn SettingsPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {move || {
                    let active_model = data.active_models.get();
                    // Name and version on separate lines: "Hybrid-ML-v2.0 v2.0.0"
                    // in one 22px KPI value wraps mid-name and reads as two models.
                    let model = active_model
                        .first()
                        .map(|item| item.model_name.clone())
                        .unwrap_or_else(|| "none".to_string());
                    let model_hint = active_model
                        .first()
                        .map(|item| item.version.clone())
                        .unwrap_or_else(|| "No model promoted".to_string());
                    let features = data.feature_configs.get();
                    let enabled = features.iter().filter(|item| item.enabled).count();
                    let policies = data.policy_rules.get();
                    let enforced = policies.iter().filter(|rule| rule.is_active).count();
                    let chain = data.ingestion_lag.get();
                    view! {
                        <Kpi label="Active model" value=model hint=model_hint />
                        <Kpi label="Features" value=format!("{enabled}/{}", features.len()) hint="Enabled / registered" />
                        <Kpi label="Policy rules" value=format!("{enforced}/{}", policies.len()) hint="Enforced / defined" />
                        <Kpi
                            label="Ingestion"
                            value=chain.as_ref().map(|report| report.verdict.clone()).unwrap_or_else(|| "—".to_string())
                            hint="Checkpoint vs chain head"
                        />
                    }
                }}
            </div>

            <Zone label="ACTIVE MODEL">
                <ZoneBody>
                    {move || {
                        let rows: Vec<ModelRegistryItem> = data.active_models.get();
                        simple_table(
                            vec!["Model", "Version", "Framework", "Artifact", "Promoted"],
                            rows.into_iter().map(|item| vec![
                                item.model_name, item.version, item.framework,
                                item.artifact_uri,
                                format_date_time(item.promoted_at.as_deref()),
                            ]).collect(),
                            data.settled.get(),
                        )
                    }}
                </ZoneBody>
            </Zone>

            <Zone label="ENFORCED POLICY">
                <ZoneBody>
                    {move || {
                        let rows: Vec<PolicyRule> = data
                            .policy_rules
                            .get()
                            .into_iter()
                            .filter(|rule| rule.is_active)
                            .collect();
                        simple_table(
                            vec!["Rule", "Min score", "Block blacklist", "Block suspended", "Priority"],
                            rows.into_iter().map(|rule| vec![
                                rule.rule_name,
                                format!("{:.0}", rule.min_risk_score),
                                rule.block_blacklisted.to_string(),
                                rule.block_suspended.to_string(),
                                rule.priority.to_string(),
                            ]).collect(),
                            data.settled.get(),
                        )
                    }}
                </ZoneBody>
            </Zone>

            <Zone label="RUNTIME">
                <ZoneBody class="flex flex-col gap-3">
                    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Kpi label="Chain" value="ethereum".to_string() hint="Indexed network" />
                        {move || data.ingestion_lag.get().map(|report| view! {
                            <Kpi
                                label="Lag"
                                value=report.lag_blocks.map(|blocks| format!("{blocks} blocks")).unwrap_or_else(|| "n/a".to_string())
                                hint=report.note.clone().unwrap_or_else(|| "Checkpoint cursor".to_string())
                            />
                            <Kpi
                                label="Indexed head"
                                value=report.indexed_head_block.map(|block| block.to_string()).unwrap_or_else(|| "—".to_string())
                                hint="Latest ingested block"
                            />
                        })}
                        {move || data.data_integrity.get().map(|report| view! {
                            <Kpi
                                label="Integrity"
                                value=if report.overall_ok { "OK".to_string() } else { "GAPS".to_string() }
                                hint=if report.missing_controls.is_empty() {
                                    "All controls met".to_string()
                                } else {
                                    format!("{} controls below min", report.missing_controls.len())
                                }
                            />
                        })}
                    </div>
                    <p class="text-[12px] leading-relaxed text-ghost">
                        "Model promotion, policy enforcement, feature flags and partner accounts live on their own panes; this snapshot follows the same poll so it cannot drift from them."
                    </p>
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 13 — Organizations
// ---------------------------------------------------------------------------

#[component]
pub fn OrganizationPanel() -> impl IntoView {
    let items = RwSignal::new(Vec::<Value>::new());
    let error = RwSignal::new(None::<String>);
    let settled = RwSignal::new(false);
    Effect::new(move |_| {
        spawn_local(async move {
            let value =
                api::fetch_json::<Value>("/api/ops/system/organizations", Value::Null).await;
            let rows = value
                .get("items")
                .and_then(|items| items.as_array())
                .cloned()
                .unwrap_or_default();
            // The empty state below already says this. Setting `error` too
            // printed the same sentence twice on the pane.
            if value.is_null() {
                error.set(Some("Organizations endpoint unavailable.".to_string()));
            }
            items.set(rows);
            settled.set(true);
        });
    });
    view! {
        <Zone label="ORGANIZATIONS">
            <ZoneBody class="flex flex-col gap-2">
                {move || error.get().map(|message| view! {
                    <p class="text-[12px] text-ghost">{message}</p>
                })}
                {move || {
                    let rows = items.get();
                    if rows.is_empty() {
                        empty_state("No partner organizations returned by the API.", settled.get())
                    } else {
                        view! {
                            <Table>
                                <TableHeader><TableRow>
                                    <TableHead>"Name"</TableHead><TableHead>"Type"</TableHead>
                                    <TableHead>"Status"</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {rows.into_iter().map(|row| {
                                        let name = row.get("name").and_then(|value| value.as_str()).unwrap_or("—").to_string();
                                        let kind = row.get("type").and_then(|value| value.as_str()).unwrap_or("—").to_string();
                                        let status = row.get("status").and_then(|value| value.as_str()).unwrap_or("—").to_string();
                                        view! {
                                            <TableRow>
                                                <TableCell><span class="text-[12px] text-phosphor">{name}</span></TableCell>
                                                <TableCell><span class="text-[11px] text-ghost">{kind}</span></TableCell>
                                                <TableCell><Badge variant="outline">{status}</Badge></TableCell>
                                            </TableRow>
                                        }
                                    }).collect_view()}
                                </TableBody>
                            </Table>
                        }.into_any()
                    }
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 14 — API access
// ---------------------------------------------------------------------------

/// Endpoint access trail. This used to pretty-print the raw JSON envelope; as a
/// tab under Diagnostics it has to read as a table like every other pane.
#[component]
pub fn ApiAccessPanel() -> impl IntoView {
    let stats = RwSignal::new(Value::Null);
    Effect::new(move |_| {
        spawn_local(async move {
            let value =
                api::fetch_json::<Value>("/api/admin/diagnostics/endpoint-stats", Value::Null)
                    .await;
            stats.set(value);
        });
    });

    // The API nests the payload under `data` and repeats it at the top level for
    // legacy clients; read whichever is present.
    let endpoints = move || -> Vec<(String, Value)> {
        let value = stats.get();
        let map = value
            .get("data")
            .and_then(|data| data.get("endpoints"))
            .or_else(|| value.get("endpoints"));
        map.and_then(|map| map.as_object())
            .map(|map| {
                let mut rows: Vec<(String, Value)> = map
                    .iter()
                    .map(|(path, stat)| (path.clone(), stat.clone()))
                    .collect();
                rows.sort_by(|a, b| a.0.cmp(&b.0));
                rows
            })
            .unwrap_or_default()
    };

    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {move || {
                    let rows = endpoints();
                    let calls: i64 = rows
                        .iter()
                        .map(|(_, stat)| stat.get("total_calls").and_then(|v| v.as_i64()).unwrap_or(0))
                        .sum();
                    let errors: i64 = rows
                        .iter()
                        .map(|(_, stat)| stat.get("error_count").and_then(|v| v.as_i64()).unwrap_or(0))
                        .sum();
                    view! {
                        <Kpi label="Endpoints" value=rows.len().to_string() hint="Observed this run" />
                        <Kpi label="Calls" value=format_compact(calls as f64) hint="Total requests" />
                        <Kpi label="Errors" value=format_compact(errors as f64) hint="Non-2xx responses" />
                        <Kpi
                            label="Last seen"
                            value=rows
                                .iter()
                                .filter_map(|(_, stat)| stat.get("last_called").and_then(|v| v.as_str()))
                                .max()
                                .map(|stamp| format_date_time(Some(stamp)))
                                .unwrap_or_else(|| "—".to_string())
                            hint="Most recent call"
                        />
                    }
                }}
            </div>
            <Zone label="ENDPOINT TRAFFIC">
                <ZoneBody>
                    {move || {
                        let rows = endpoints();
                        simple_table(
                            vec!["Endpoint", "Calls", "OK", "Errors", "Last status", "Last called"],
                            rows.into_iter()
                                .map(|(path, stat)| {
                                    vec![
                                        path,
                                        stat.get("total_calls").and_then(|v| v.as_i64()).unwrap_or(0).to_string(),
                                        stat.get("success_count").and_then(|v| v.as_i64()).unwrap_or(0).to_string(),
                                        stat.get("error_count").and_then(|v| v.as_i64()).unwrap_or(0).to_string(),
                                        stat.get("last_status_code").and_then(|v| v.as_i64())
                                            .map(|code| code.to_string())
                                            .unwrap_or_else(|| "—".to_string()),
                                        format_date_time(stat.get("last_called").and_then(|v| v.as_str())),
                                    ]
                                })
                                .collect(),
                            !stats.get().is_null(),
                        )
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 15 — Pipeline
// ---------------------------------------------------------------------------

#[component]
pub fn PipelinePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {move || data.pipeline_summary.get().map(|summary| view! {
                    <Kpi label="Points" value=summary.total_points.to_string() hint="Block samples" />
                    <Kpi label="Avg throughput" value=summary.avg_throughput_tps.map(|value| format!("{value:.1}")).unwrap_or_else(|| "—".to_string()) hint="TPS" />
                    <Kpi label="Avg ingest" value=summary.avg_ingestion_latency_ms.map(|value| format!("{value:.0}")).unwrap_or_else(|| "—".to_string()) hint="ms per block" />
                    <Kpi label="Avg decode" value=summary.avg_decode_latency_ms.map(|value| format!("{value:.0}")).unwrap_or_else(|| "—".to_string()) hint="ms per block" />
                })}
            </div>

            // Chain-follow lag is a separate measurement from processing latency:
            // one says how far behind the head the index is, the other how long a
            // block takes to become rows.
            <Zone label="INGESTION LAG">
                <ZoneBody class="flex flex-col gap-3">
                    <p class="text-[12.5px] leading-relaxed text-dim">
                        "Distance between the chain head and the newest indexed block. Processing latency below is a different number."
                    </p>
                    {move || {
                        let report = data.ingestion_lag.get();
                        let lag_variant = match report.as_ref() {
                            None => "outline",
                            Some(r) if !r.chain_reachable => "high",
                            Some(r) if r.verdict == "CAUGHT_UP" => "low",
                            Some(r) if r.verdict == "NOT_COMPARABLE" => "outline",
                            Some(_) => "medium",
                        };
                        let lag_label = match report.as_ref() {
                            None => "—".to_string(),
                            Some(r) if !r.chain_reachable => "RPC down".to_string(),
                            Some(r) if r.verdict == "NOT_COMPARABLE" => "not comparable".to_string(),
                            Some(r) => match r.lag_blocks {
                                Some(0) => "caught up".to_string(),
                                Some(blocks) => format!("{blocks} blocks behind"),
                                None => "not measured".to_string(),
                            },
                        };
                        view! {
                            <div class="flex flex-wrap items-center gap-2">
                                <Badge variant=lag_variant>{lag_label}</Badge>
                                {report.as_ref().and_then(|r| r.chain_error.clone()).map(|error| view! {
                                    <span class="font-mono text-[0.7rem] text-hazard-text">{error}</span>
                                })}
                            </div>
                            {report.as_ref().and_then(|r| r.note.clone()).map(|note| view! {
                                <p class="text-[12px] leading-relaxed text-ghost">{note}</p>
                            })}
                            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                                <Kpi
                                    label="Chain head"
                                    value=report.as_ref().and_then(|r| r.chain_head_block).map(|value| value.to_string()).unwrap_or_else(|| "—".to_string())
                                    hint="Blocks"
                                />
                                <Kpi
                                    label="Indexed head"
                                    value=report.as_ref().and_then(|r| r.indexed_head_block).map(|value| value.to_string()).unwrap_or_else(|| "—".to_string())
                                    hint="Blocks"
                                />
                                <Kpi
                                    label="Lag"
                                    value=report.as_ref().and_then(|r| r.lag_blocks).map(|value| value.to_string()).unwrap_or_else(|| "—".to_string())
                                    hint="Blocks"
                                />
                                <Kpi
                                    label="Lag time"
                                    value=report.as_ref().and_then(|r| r.lag_seconds).map(|value| format!("{value:.0}")).unwrap_or_else(|| "—".to_string())
                                    hint="Seconds"
                                />
                            </div>
                        }
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="PIPELINE METRICS">
                <ZoneBody>
                    {move || {
                        let rows: Vec<PipelineMetric> = data.pipeline_metrics.get();
                        simple_table(
                            vec!["Chain", "Block", "Kind", "Throughput", "Ingest ms", "Decode ms", "Inserted"],
                            rows.into_iter().map(|item| vec![
                                item.chain,
                                item.block_number.map(|value| value.to_string()).unwrap_or_else(|| "—".to_string()),
                                item.kind.unwrap_or_else(|| "ingestion".to_string()),
                                item.throughput_tps.map(|value| format!("{value:.1}")).unwrap_or_else(|| "—".to_string()),
                                item.ingestion_latency_ms.map(|value| format!("{value:.0}")).unwrap_or_else(|| "—".to_string()),
                                item.decode_latency_ms.map(|value| format!("{value:.0}")).unwrap_or_else(|| "—".to_string()),
                                format_date_time(item.inserted_at.as_deref()),
                            ]).collect(),
                        data.settled.get())
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 16 — Diagnostics logs
// ---------------------------------------------------------------------------

#[component]
pub fn DiagnosticsLogsPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="DIAGNOSTICS LOGS">
            <ZoneBody>
                {move || {
                    let rows: Vec<DiagnosticLog> = data.diagnostics_logs.get();
                    simple_table(
                        vec!["Time", "Type", "Message", "Status", "Endpoint"],
                        rows.into_iter().map(|item| vec![
                            item.timestamp, item.log_type, item.message,
                            item.status_code.map(|value| value.to_string()).unwrap_or_else(|| "—".to_string()),
                            item.endpoint.unwrap_or_else(|| "—".to_string()),
                        ]).collect(),
                    data.settled.get())
                }}
            </ZoneBody>
        </Zone>
    }
}

// ---------------------------------------------------------------------------
// 17 — SLO
// ---------------------------------------------------------------------------

#[component]
pub fn SloPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {move || data.slo_metrics.get().map(|slo| view! {
                    <Kpi label="Endpoints" value=slo.endpoint_health.total.to_string() hint="Registered" />
                    <Kpi label="Availability" value=format!("{:.1}%", slo.endpoint_health.availability_pct) hint="Healthy active" />
                    <Kpi label="Ingest p95" value=format!("{:.0}", slo.latency_slo.ingest_p95_ms) hint="ms" />
                    <Kpi label="Decode p95" value=format!("{:.0}", slo.latency_slo.decode_p95_ms) hint="ms" />
                })}
            </div>
            <Zone label="ENDPOINT HEALTH">
                <ZoneBody>
                    {move || data.node_endpoints.get().into_iter().map(|endpoint| {
                        let variant = if endpoint.health_status == "healthy" { "low" } else { "high" };
                        view! {
                            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-hair py-2 last:border-b-0">
                                <span class="font-mono text-[0.74rem] text-dim">{endpoint.provider_name.clone()}</span>
                                <span class="text-[11px] text-ghost">{endpoint.endpoint_url.clone()}</span>
                                <Badge variant=variant>{endpoint.health_status.clone()}</Badge>
                            </div>
                        }
                    }).collect_view()}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 18 — Data integrity
// ---------------------------------------------------------------------------

#[component]
pub fn DataIntegrityPanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {move || data.data_integrity.get().map(|report| {
                    let variant = if report.overall_ok { "low" } else { "critical" };
                    view! {
                        <Kpi label="Overall" value=if report.overall_ok { "OK".to_string() } else { "GAPS".to_string() } hint="Control readiness" />
                        <Kpi label="Checks" value=report.checks.len().to_string() hint="Integrity checks" />
                        <Kpi label="Missing" value=report.missing_controls.len().to_string() hint="Controls below minimum" />
                        <span class="hidden">{variant}</span>
                    }
                })}
            </div>
            <Zone label="INTEGRITY CHECKS">
                <ZoneBody>
                    {move || {
                        let checks = data.data_integrity.get().map(|report| report.checks).unwrap_or_default();
                        simple_table(
                            vec!["Key", "Required", "Actual", "OK", "Owner"],
                            checks.into_iter().map(|check| vec![
                                check.key, check.required_min.to_string(), check.actual.to_string(),
                                check.ok.to_string(), check.owner_role,
                            ]).collect(),
                        data.settled.get())
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 23 — Entity attribution & sanctions ingestion
// ---------------------------------------------------------------------------

/// Two capabilities the engine does **not** have. They are rendered as measured
/// gaps, not as features, so an operator can see coverage without mistaking a
/// fixture blacklist for sanctions screening.
#[component]
pub fn CoveragePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <div class="flex flex-col gap-4">
            <Zone label="ENTITY ATTRIBUTION">
                <ZoneBody class="flex flex-col gap-3">
                    {move || match data.coverage.get() {
                        None => {
                            if data.settled.get() {
                                empty_state("Attribution report unavailable.", true)
                            } else {
                                table_skeleton()
                            }
                        }
                        Some(coverage) => {
                            let report = coverage.entity_attribution;
                            let variant = if report.production_ready { "low" } else { "medium" };
                            view! {
                                <div class="flex flex-wrap items-center gap-2">
                                    <Badge variant=variant>
                                        {if report.production_ready { "licensed source" } else { "fixture labels only" }}
                                    </Badge>
                                    <span class="font-mono text-[0.7rem] text-ghost">{report.source.kind.clone()}</span>
                                </div>
                                <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                                    <Kpi label="Wallets" value=format_compact(report.total_wallets as f64) hint="Indexed" />
                                    <Kpi label="Labeled" value=format_compact(report.labeled_wallets as f64) hint="Has an entity" />
                                    <Kpi label="Unknown" value=format_compact(report.unknown_wallets as f64) hint="Unattributed" />
                                    <Kpi label="Coverage" value=format!("{:.1}%", report.coverage_pct) hint="Owner-known share" />
                                </div>
                                {report.source.note.map(|note| view! {
                                    <p class="text-[12px] leading-relaxed text-ghost">{note}</p>
                                })}
                                {(!report.by_entity_type.is_empty()).then(|| view! {
                                    <div class="flex flex-wrap gap-1.5">
                                        {report.by_entity_type.into_iter().map(|item| view! {
                                            <span class="rounded-full border border-frame bg-white px-2 py-1 font-mono text-[0.65rem] text-dim">
                                                {format!("{} · {}", item.entity_type, item.wallets)}
                                            </span>
                                        }).collect_view()}
                                    </div>
                                })}
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>

            <Zone label="SANCTIONS INGESTION">
                <ZoneBody class="flex flex-col gap-3">
                    {move || match data.coverage.get() {
                        None => ().into_any(),
                        Some(coverage) => {
                            let report = coverage.sanctions_ingestion;
                            let feed = report.feed.clone();
                            let variant = if feed.configured { "low" } else { "high" };
                            view! {
                                <div class="flex flex-wrap items-center gap-2">
                                    <Badge variant=variant>
                                        {if feed.configured { "feed configured" } else { "no feed" }}
                                    </Badge>
                                    {feed.note.map(|note| view! {
                                        <span class="text-[12px] leading-relaxed text-ghost">{note}</span>
                                    })}
                                </div>
                                <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                                    <Kpi label="Entries" value=format_compact(report.total_entries as f64) hint="Blacklist rows" />
                                    <Kpi label="Active" value=format_compact(report.active_entries as f64) hint="Currently matched" />
                                    <Kpi label="Fixture" value=format_compact(report.fixture_entries as f64) hint="Seed-written" />
                                    <Kpi
                                        label="Last sync"
                                        value=feed.last_sync_at.clone().unwrap_or_else(|| "never".to_string())
                                        hint="Feed pull"
                                    />
                                </div>
                                {if report.sources.is_empty() {
                                    empty_state("No blacklist entries stored.", data.settled.get())
                                } else {
                                    simple_table(
                                        vec!["Source", "Category", "Entries", "Latest", "Kind"],
                                        report.sources.into_iter().map(|item| vec![
                                            item.source,
                                            item.category,
                                            item.entries.to_string(),
                                            format_date_time(item.latest_reported_at.as_deref()),
                                            item.kind,
                                        ]).collect(),
                                        data.settled.get(),
                                    )
                                }}
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
}

// ---------------------------------------------------------------------------
// 21 — Wallet intelligence
// ---------------------------------------------------------------------------

#[component]
pub fn WalletIntelligencePanel() -> impl IntoView {
    let data = expect_context::<DashboardData>();
    view! {
        <Zone label="CLUSTERS / NETWORK">
            <ZoneBody class="flex flex-col gap-3">
                <p class="text-[12.5px] leading-relaxed text-dim">
                    "Graph-first connected components over recent transactions. Behaviour similarity is a secondary, explainable signal."
                </p>
                {move || {
                    let rows = data.clusters.get();
                    if rows.is_empty() {
                        empty_state("No graph clusters returned by the API.", data.settled.get())
                    } else {
                        view! {
                            <Table>
                                <TableHeader><TableRow>
                                    <TableHead>"Cluster"</TableHead><TableHead>"Size"</TableHead>
                                    <TableHead>"Max risk"</TableHead><TableHead>"Blacklisted"</TableHead>
                                    <TableHead>"Members"</TableHead><TableHead>"Value"</TableHead>
                                    <TableHead>"Open"</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {rows.into_iter().take(20).map(|cluster| {
                                        let variant = risk_variant(cluster.max_risk);
                                        let first = cluster.members.first().cloned().unwrap_or_default();
                                        let member_links = cluster.members.iter().take(3).map(|address| {
                                            let address = address.clone();
                                            let href = format!("/insights/wallet/{address}");
                                            view! {
                                                <a class="-mx-1 inline-block px-1 py-1 font-mono text-[0.68rem] text-hazard-text underline" href=href>
                                                    {format_address_dash(Some(&address))}
                                                </a>
                                            }
                                        }).collect_view();
                                        view! {
                                            <TableRow>
                                                <TableCell><span class="font-mono text-[0.68rem] text-dim">{cluster.id.chars().take(10).collect::<String>()}</span></TableCell>
                                                <TableCell><span class="font-mono text-[0.72rem] text-phosphor">{cluster.size}</span></TableCell>
                                                <TableCell><Badge variant=variant>{format!("{:.0}", cluster.max_risk)}</Badge></TableCell>
                                                <TableCell><span class="font-mono text-[0.7rem] text-dim">{cluster.blacklisted_count}</span></TableCell>
                                                <TableCell><div class="flex flex-wrap gap-1.5">{member_links}</div></TableCell>
                                                <TableCell><span class="font-mono text-[0.68rem] text-dim">{format_eth_units(cluster.total_value_eth)}</span></TableCell>
                                                <TableCell>
                                                    <a class="-mx-1 inline-block px-1 py-1 font-mono text-[0.68rem] text-hazard-text underline" href=format!("/insights/wallet/{first}")>"Graph"</a>
                                                </TableCell>
                                            </TableRow>
                                        }
                                    }).collect_view()}
                                </TableBody>
                            </Table>
                        }.into_any()
                    }
                }}
            </ZoneBody>
        </Zone>
    }
}
