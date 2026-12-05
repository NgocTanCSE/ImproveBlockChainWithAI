//! Dashboard sidebar — grouped feature navigation, counts, collapse and logout.

use leptos::prelude::*;
use wasm_bindgen_futures::spawn_local;

use crate::api;
use crate::features::{
    feature_group_label, get_feature_by_id, is_external_route, CORE_FEATURE_IDS,
    FEATURE_GROUP_ORDER,
};

fn href_for(feature_id: i64) -> String {
    match get_feature_by_id(feature_id).and_then(|feature| feature.href) {
        Some(href) => href.to_string(),
        None => format!("/reporting/dashboard?feature={feature_id}"),
    }
}

#[component]
pub fn Sidebar(
    active_feature: i64,
    alert_count: i64,
    case_count: i64,
    notification_count: i64,
    collapsed: RwSignal<bool>,
    mobile_open: RwSignal<bool>,
) -> impl IntoView {
    let logout = Callback::new(move |_: web_sys::MouseEvent| {
        spawn_local(async move {
            if let Ok(init) = api::json_init("POST", None) {
                let _ = api::fetch_api("/api/auth/logout", init).await;
            }
            if let Some(window) = web_sys::window() {
                let _ = window.location().set_href("/login");
            }
        });
    });

    view! {
        <aside
            class=move || {
                let base = "app-sidebar z-50 flex h-[100dvh] shrink-0 flex-col border-r border-frame bg-white/90 backdrop-blur-xl";
                if mobile_open.get() { format!("{base} is-open") } else { base.to_string() }
            }
            style=move || format!("width: {}px", if collapsed.get() { 78 } else { 264 })
        >
            <div class="flex h-20 items-center justify-between gap-2 border-b border-hair px-4">
                <a href="/reporting/dashboard" class="flex min-w-0 items-center gap-3">
                    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-hazard text-[15px] font-black text-phosphor shadow-[0_10px_24px_-12px_rgba(255,74,28,0.9)]">
                        "S"
                    </span>
                    {move || (!collapsed.get()).then(|| view! {
                        <span class="min-w-0">
                            <span class="block truncate text-[16px] font-black tracking-[-0.03em] text-phosphor">"Sentinel"</span>
                            <span class="block truncate font-mono text-[0.55rem] uppercase tracking-[0.12em] text-ghost">"Risk operations"</span>
                        </span>
                    })}
                </a>
                <div class="flex items-center gap-1">
                    <button
                        type="button"
                        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[12px] text-ghost transition-colors hover:text-hazard-text lg:hidden"
                        title="Close navigation"
                        on:click=move |_| mobile_open.set(false)
                    >
                        "×"
                    </button>
                    <button
                        type="button"
                        class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[12px] text-ghost transition-colors hover:text-hazard-text lg:flex"
                        title="Collapse sidebar"
                        on:click=move |_| collapsed.update(|value| *value = !*value)
                    >
                        {move || if collapsed.get() { "»" } else { "«" }}
                    </button>
                </div>
            </div>

            <nav class="min-h-0 flex-1 overflow-y-auto px-3 py-5">
                {FEATURE_GROUP_ORDER.iter().map(|group| {
                    let items: Vec<_> = CORE_FEATURE_IDS
                        .iter()
                        .filter_map(|id| get_feature_by_id(*id))
                        .filter(|feature| feature.group == *group)
                        .collect();
                    if items.is_empty() {
                        return ().into_any();
                    }
                    view! {
                        <div class="mb-6 last:mb-0">
                            {move || (!collapsed.get()).then(|| view! {
                                <p class="mb-2 px-3 font-mono text-[0.55rem] uppercase tracking-[0.12em] text-ghost">
                                    {feature_group_label(group)}
                                </p>
                            })}
                            <div class="flex flex-col gap-1">
                                {items.into_iter().map(|feature| {
                                    let active = feature.id == active_feature;
                                    let external = is_external_route(feature);
                                    let badge = match feature.id {
                                        4 if alert_count > 0 => Some(alert_count.to_string()),
                                        5 if case_count > 0 => Some(case_count.to_string()),
                                        6 if notification_count > 0 => Some(notification_count.to_string()),
                                        _ => None,
                                    };
                                    view! {
                                        <a
                                            href=href_for(feature.id)
                                            on:click=move |_| mobile_open.set(false)
                                            class=if active {
                                                "group flex items-center gap-2.5 rounded-full bg-hazard px-3 py-2 text-[12.5px] font-semibold text-phosphor shadow-[0_10px_22px_-14px_rgba(255,74,28,0.9)]"
                                            } else {
                                                "group flex items-center gap-2.5 rounded-full px-3 py-2 text-[12.5px] font-medium text-dim transition-all hover:translate-x-1 hover:bg-[rgba(255,74,28,0.06)] hover:text-phosphor"
                                            }
                                        >
                                            <span class=if active { "h-1.5 w-1.5 rounded-full bg-white" } else { "h-1.5 w-1.5 rounded-full bg-[rgba(17,17,20,0.18)]" }></span>
                                            {move || (!collapsed.get()).then(|| view! {
                                                <span class="truncate">{feature.label}</span>
                                                {external.then(|| view! { <span class="ml-auto text-[0.6rem]">"↗"</span> })}
                                                {badge.clone().map(|count| view! {
                                                    <span class="ml-auto rounded-full bg-[rgba(17,17,20,0.08)] px-1.5 py-0.5 font-mono text-[0.55rem] text-phosphor">
                                                        {count}
                                                    </span>
                                                })}
                                            })}
                                        </a>
                                    }
                                }).collect_view()}
                            </div>
                        </div>
                    }.into_any()
                }).collect_view()}
            </nav>

            <div class="border-t border-hair px-4 py-3">
                {move || (!collapsed.get()).then(|| view! {
                    <div class="mb-2">
                        <p class="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-ghost">"Session // Admin"</p>
                        <p class="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-dim">"Authenticated"</p>
                    </div>
                })}
                <button
                    type="button"
                    class="w-full rounded-full border border-frame bg-white px-3 py-2 font-mono text-[0.58rem] uppercase tracking-[0.08em] text-dim transition-colors hover:border-hazard-hair hover:text-hazard-text"
                    on:click=move |ev| logout.run(ev)
                >
                    {move || if collapsed.get() { "↩" } else { "Log out" }}
                </button>
            </div>
        </aside>
    }
}
