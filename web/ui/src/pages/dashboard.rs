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

//! `/reporting/dashboard` — live console shell. Panels rebuild after each poll
//! (`data.refresh`), so panel props can read the current signal values without
//! extra reactive plumbing.
//!
//! The page has no header bar: Live / chain / Refresh / assistant live in the
//! left sidebar, and the page title moves into the mobile top bar only.

use gloo_timers::callback::Interval;
use leptos::prelude::*;
use leptos_router::hooks::use_query_map;

use crate::components::panels::{panel_header, ExternalRoutePanel, HostPanel, PanelSkeleton};
use crate::components::shell::ConsoleShell;
use crate::components::test_workspace::TestWorkspacePanel;
use crate::dashboard_data::{DashboardData, LoadMode};
use crate::features::{get_feature_by_id, resolve_route, workspace_for, WORKSPACE_TEST};

fn parse_feature(raw: Option<String>) -> i64 {
    raw.and_then(|value| value.parse::<i64>().ok())
        .filter(|value| *value >= 0 && get_feature_by_id(*value).is_some())
        .unwrap_or(0)
}

#[component]
pub fn DashboardPage() -> impl IntoView {
    let data = DashboardData::new("ethereum");
    provide_context(data.clone());
    let query = use_query_map();
    let feature = move || parse_feature(query.with(|params| params.get("feature")));
    // The shell (sidebar highlight, workspace pills, pinned Lab button)
    // re-derives from this signal: a plain `i64` prop does not propagate
    // query changes into component children, so the leaves read a signal.
    let feature_signal = RwSignal::new(feature());
    Effect::new(move |_| {
        feature_signal.set(feature());
    });
    let data_poll = data.clone();
    Effect::new(move |_| {
        // First paint loads everything.
        data_poll.load(LoadMode::Manual);
        // Overview (wallets/flow/alerts/blocked) ticks every 2s: it is the only
        // data that reads as "live". The admin panels, the cluster graph and the
        // report summaries ride along every 10th tick (20s), so a slow endpoint
        // cannot keep the page permanently in flight.
        //
        // One interval, not two: a separate 20s timer fires on the same tick as
        // the 2s one and the in-flight guard would silently drop it.
        let data_tick = data_poll.clone();
        let tick = std::rc::Rc::new(std::cell::Cell::new(0u32));
        Interval::new(2_000, move || {
            let count = tick.get().wrapping_add(1);
            tick.set(count);
            data_tick.load_with(LoadMode::Auto, count % 10 == 0)
        })
        .forget();
    });

    let data_error = data.clone();
    let data_panel = data.clone();

    view! {
        <ConsoleShell
            active_feature=feature_signal.read_only()
            title=panel_header(feature()).0
            subtitle=panel_header(feature()).1
        >
                {move || data_error.error.get().map(|message| view! {
                    <div class="mx-4 mt-4 border-l-2 border-hazard bg-hazard-glass px-4 py-3 text-[12.5px] text-hazard-text md:mx-8">
                        {format!("Live data error: {message}")}
                    </div>
                })}

                <main class="app-main min-w-0 flex-1 px-4 py-5 pb-24 md:px-8 md:py-6 md:pb-24">
                    <div class="panel-host mx-auto w-full max-w-[1440px]">
                        // Desktop page intro, replacing the removed sticky header.
                        <div class="mb-5 hidden min-w-0 flex-wrap items-end justify-between gap-3 lg:flex">
                            <div class="min-w-0">
                                <p class="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-hazard-text">
                                    "Sentinel // live console"
                                </p>
                                <h1 class="console-title mt-1">{move || panel_header(feature()).0}</h1>
                                <p class="console-subtitle text-[12.5px]">{move || panel_header(feature()).1}</p>
                            </div>
                        </div>

                        {move || {
                            // Every panel subscribes to the signals it renders, so
                            // reading `refresh` here would do nothing useful and
                            // would tear down the whole subtree on each poll
                            // (visible as a flash, and a refetch of panel-local
                            // effects such as Organizations).
                            let id = feature();

                            match id {
                                3 => view! {
                                    <ExternalRoutePanel
                                        route="/lab".to_string()
                                        label="Wallet / Lab".to_string()
                                    />
                                }.into_any(),
                                20 => view! {
                                    <ExternalRoutePanel
                                        route="/stress".to_string()
                                        label="Stress Console".to_string()
                                    />
                                }.into_any(),
                                _ => {
                                    // Signals start empty, so "no rows" before the
                                    // first poll settles would be a lie. Skeleton instead.
                                    if !data_panel.core_settled.get() {
                                        view! { <PanelSkeleton /> }.into_any()
                                    } else if workspace_for(id) == WORKSPACE_TEST {
                                        // The Test workspace is one page: the scan
                                        // console, scenario runner, batch ingest and
                                        // wallet fixture all in place. Rendering the
                                        // whole page here (rather than a lone pane)
                                        // keeps `?feature=22` and `?feature=9` from
                                        // hiding the actions the operator came for.
                                        view! { <TestWorkspacePanel /> }.into_any()
                                    } else {
                                        // Absorbed features (`?feature=6`) render
                                        // inside their host with the right tab.
                                        let (host, tab) = resolve_route(id);
                                        view! { <HostPanel host=host active_tab=tab /> }.into_any()
                                    }
                                },
                            }
                        }}
                    </div>
                </main>
        </ConsoleShell>
    }
}
