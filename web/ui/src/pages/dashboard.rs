//! `/reporting/dashboard` — live console shell. Panels rebuild after each poll
//! (`data.refresh`), so panel props can read the current signal values without
//! extra reactive plumbing.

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
    let data_header = data.clone();
    let data_error = data.clone();
    let data_panel = data.clone();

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
                    />
                }
            }}

            <div class="flex min-w-0 flex-1 flex-col">
                {move || {
                    data_header.refresh.get();
                    let id = feature();
                    let (title, subtitle) = panel_info(id);
                    let data_click = data_header.clone();
                    view! {
                        <header class="sticky top-0 z-30 border-b border-hair bg-canvas/80 px-4 py-4 backdrop-blur-xl md:px-8">
                            <div class="mx-auto flex w-full max-w-[1440px] flex-wrap items-start justify-between gap-4">
                                <div class="flex min-w-0 items-start gap-3">
                                    <button
                                        type="button"
                                        class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[15px] text-dim transition-colors hover:border-hazard-hair hover:bg-elev hover:text-phosphor lg:hidden"
                                        aria-label="Open navigation"
                                        on:click=move |_| mobile_nav.set(true)
                                    >
                                        "☰"
                                    </button>
                                    <div class="min-w-0">
                                    <p class="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-hazard-text">
                                        "Sentinel // live console"
                                    </p>
                                    <h1 class="console-title mt-1">{title}</h1>
                                    <p class="console-subtitle text-[12.5px]">{subtitle}</p>
                                    </div>
                                </div>
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="console-chip">
                                        <span class="console-dot"></span>
                                        "Live"
                                    </span>
                                    <span class="rounded-full border border-frame bg-white px-3 py-1.5 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-dim">
                                        "ethereum"
                                    </span>
                                    <button
                                        type="button"
                                        class="flex h-9 w-9 items-center justify-center rounded-full bg-hazard text-[15px] font-black text-phosphor shadow-[0_10px_24px_-12px_rgba(255,74,28,0.85)] transition-all hover:-translate-y-0.5 hover:bg-hazard-dim lg:hidden"
                                        aria-label="Toggle assistant"
                                        on:click=move |_| assistant_open.update(|value| *value = !*value)
                                    >
                                        {move || if assistant_open.get() { "×" } else { "✦" }}
                                    </button>
                                    <button
                                        type="button"
                                        class="rounded-full border border-frame bg-white px-3 py-1.5 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-dim transition-all hover:-translate-y-0.5 hover:text-phosphor disabled:opacity-40"
                                        disabled=move || data_click.is_loading.get()
                                        on:click=move |_| data_click.load(LoadMode::Manual)
                                    >
                                        {move || if data_click.is_loading.get() { "Refreshing…" } else { "Refresh" }}
                                    </button>
                                </div>
                            </div>
                        </header>
                    }
                }}

                {move || data_error.error.get().map(|message| view! {
                    <div class="mx-4 mt-4 border-l-2 border-hazard bg-hazard-glass px-4 py-3 text-[12.5px] text-hazard-text md:mx-8">
                        {format!("Live data error: {message}")}
                    </div>
                })}

                <main class="app-main min-w-0 flex-1 px-4 py-5 pb-24 md:px-8 md:py-6 md:pb-24">
                    <div class="panel-host mx-auto w-full max-w-[1440px]">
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
