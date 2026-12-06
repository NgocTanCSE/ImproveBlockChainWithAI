//! `/reporting/dashboard` — live console shell. Panels rebuild after each poll
//! (`data.refresh`), so panel props can read the current signal values without
//! extra reactive plumbing.
//!
//! The page has no header bar: Live / chain / Refresh / assistant live in the
//! left sidebar, and the page title moves into the mobile top bar only.

use gloo_timers::callback::Interval;
use leptos::prelude::*;
use leptos_router::hooks::use_query_map;

use crate::components::assistant::{AssistantOpen, GlobalAssistantWidget};
use crate::components::navigation::Sidebar;
use crate::components::panels::{
    panel_info, render_panel, ExternalRoutePanel, PanelSkeleton, SettingsEmptyPanel,
};
use crate::dashboard_data::{DashboardData, LoadMode};
use crate::features::get_feature_by_id;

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
    let sidebar_collapsed = RwSignal::new(false);
    let mobile_nav = RwSignal::new(false);
    let assistant_open = RwSignal::new(false);
    provide_context(AssistantOpen(assistant_open));

    let data_poll = data.clone();
    Effect::new(move |_| {
        data_poll.load(LoadMode::Manual);
        let data_tick = data_poll.clone();
        Interval::new(2_000, move || data_tick.load(LoadMode::Auto)).forget();
    });

    let data_sidebar = data.clone();
    let data_error = data.clone();
    let data_panel = data.clone();
    let data_refresh = data.clone();
    let refreshing = data.is_loading;
    let on_refresh = Callback::new(move |_: ()| data_refresh.load(LoadMode::Manual));

    view! {
        <div class="console-page flex min-h-[100dvh] w-full bg-canvas font-sans text-phosphor">
            {move || mobile_nav.get().then(|| view! {
                <button
                    type="button"
                    class="app-overlay lg:hidden"
                    aria-label="Close navigation"
                    on:click=move |_| mobile_nav.set(false)
                ></button>
            })}
            {move || {
                data_sidebar.refresh.get();
                view! {
                    <Sidebar
                        active_feature=feature()
                        alert_count=data_sidebar.total_alert_count.get()
                        case_count=data_sidebar.total_case_count.get()
                        notification_count=data_sidebar.notification_events.get().len() as i64
                        collapsed=sidebar_collapsed
                        mobile_open=mobile_nav
                        refreshing=refreshing
                        on_refresh=on_refresh
                        assistant_open=assistant_open
                        lab_active=false
                    />
                }
            }}

            <div class="flex min-w-0 flex-1 flex-col">
                // Mobile-only top bar: navigation toggle and the page title. The
                // desktop header is gone; its controls now live in the sidebar.
                <div class="mobile-topbar lg:hidden">
                    <button
                        type="button"
                        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[15px] text-dim transition-colors hover:border-hazard-hair hover:bg-elev hover:text-phosphor"
                        aria-label="Open navigation"
                        on:click=move |_| mobile_nav.set(true)
                    >
                        "☰"
                    </button>
                    {move || {
                        let (title, _) = panel_info(feature());
                        view! {
                            <div class="min-w-0">
                                <p class="truncate font-mono text-[0.65rem] uppercase tracking-[0.12em] text-hazard-text">
                                    "Sentinel // console"
                                </p>
                                <p class="truncate text-[14px] font-bold text-phosphor">{title}</p>
                            </div>
                        }
                    }}
                </div>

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
                                <h1 class="console-title mt-1">{move || panel_info(feature()).0}</h1>
                                <p class="console-subtitle text-[12.5px]">{move || panel_info(feature()).1}</p>
                            </div>
                        </div>

                        {move || {
                            data_panel.refresh.get();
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
                                19 => view! { <SettingsEmptyPanel /> }.into_any(),
                                _ => {
                                    // Signals start empty, so "no rows" before the
                                    // first poll settles would be a lie. Skeleton instead.
                                    if !data_panel.core_settled.get() {
                                        view! { <PanelSkeleton /> }.into_any()
                                    } else {
                                        render_panel(id).unwrap_or_else(|| {
                                            view! { <SettingsEmptyPanel /> }.into_any()
                                        })
                                    }
                                },
                            }
                        }}
                    </div>
                </main>

                <GlobalAssistantWidget />
            </div>
        </div>
    }
}
