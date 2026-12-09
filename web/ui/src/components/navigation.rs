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

//! Dashboard sidebar — grouped feature navigation, live controls, assistant and
//! the Lab entry pinned to the bottom. Every panel stays reachable; the console
//! header was removed so its controls live here.

use leptos::prelude::*;

use crate::features::{
    feature_group_label, features_for_workspace, get_feature_by_id, get_features_by_group,
    is_external_route, is_pinned_route, root_feature_id, workspace_for, workspace_landing,
    FEATURE_GROUP_ORDER, WORKSPACES, WORKSPACE_TEST,
};

/// One-click workspace switch. Links, not buttons: the URL stays the source of
/// truth, so the active tab is derived from `?feature=<id>` and a deep link to
/// any panel still lands on the right workspace.
#[component]
pub fn WorkspaceTabs(
    /// Feature id on screen; its workspace is the active tab. A signal, so the
    /// pills re-derive the active workspace when `?feature=<id>` changes.
    active_feature: ReadSignal<i64>,
    /// Tighter padding for the mobile top bar, where horizontal room is scarce.
    #[prop(optional)]
    compact: bool,
    /// Whether room exists for full labels. The collapsed 78px rail does not,
    /// so it falls back to the same two-letter code the nav rows use.
    #[prop(optional, into)]
    labels: Option<Signal<bool>>,
) -> impl IntoView {
    let active_workspace = move || workspace_for(active_feature.get());
    let show_labels = move || labels.map(|signal| signal.get()).unwrap_or(true);
    view! {
        // Stacked in the collapsed rail: two side-by-side pills cannot fit in
        // 78px, and clipping one would make the other tab unreachable.
        <nav
            aria-label="Workspace"
            class=move || {
                let base = "flex items-center gap-1 rounded-full border border-frame bg-white p-0.5";
                if labels.is_some() && !show_labels() {
                    format!("{base} flex-col")
                } else {
                    base.to_string()
                }
            }
        >
            {WORKSPACES.iter().map(|(workspace, label)| {
                let active = move || *workspace == active_workspace();
                // Landing ids rather than "the workspace's first registry row":
                // Test must open on Scan, not the Lab; Observe on Overview.
                let landing = workspace_landing(if *workspace == WORKSPACE_TEST { 22 } else { 0 });
                let base = if compact {
                    "rounded-full px-2.5 py-1 font-mono text-[0.62rem] uppercase tracking-[0.06em] transition-colors"
                } else {
                    "rounded-full px-3 py-1.5 font-mono text-[0.68rem] uppercase tracking-[0.06em] transition-colors"
                };
                view! {
                    <a
                        href=format!("/reporting/dashboard?feature={landing}")
                        class=move || {
                            if active() {
                                format!("{base} bg-hazard font-semibold text-phosphor shadow-[0_10px_22px_-14px_rgba(255,74,28,0.9)]")
                            } else {
                                format!("{base} font-medium text-dim hover:bg-[rgba(255,74,28,0.06)] hover:text-phosphor")
                            }
                        }
                        title=*label
                        aria-current=move || if active() { "page" } else { "false" }
                    >
                        {move || if compact || show_labels() {
                            label.to_string()
                        } else {
                            rail_code(label)
                        }}
                    </a>
                }
            }).collect_view()}
        </nav>
    }
}

fn href_for(feature_id: i64) -> String {
    match get_feature_by_id(feature_id).and_then(|feature| feature.href) {
        Some(href) => href.to_string(),
        None => format!("/reporting/dashboard?feature={feature_id}"),
    }
}

/// Rail label for a collapsed sidebar. A single letter collides constantly
/// ("Scan" / "Settings" / "Stress Console"), so multi-word labels take their
/// initials and single-word labels take their first three letters.
fn rail_code(label: &str) -> String {
    let words: Vec<&str> = label
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    if words.len() >= 2 {
        words
            .iter()
            .take(2)
            .filter_map(|word| word.chars().next())
            .collect::<String>()
            .to_uppercase()
    } else {
        label.chars().take(3).collect::<String>().to_uppercase()
    }
}

#[component]
pub fn Sidebar(
    /// Feature id to highlight, as a signal so the rows and the workspace
    /// pills track `?feature=<id>` (plain `i64` props do not propagate).
    active_feature: ReadSignal<i64>,
    alert_count: i64,
    case_count: i64,
    notification_count: i64,
    collapsed: RwSignal<bool>,
    mobile_open: RwSignal<bool>,
    refreshing: RwSignal<bool>,
    on_refresh: Callback<()>,
    assistant_open: RwSignal<bool>,
    lab_active: bool,
) -> impl IntoView {
    // Mobile always shows the expanded labels; collapsing is desktop-only.
    let show_labels = move || !collapsed.get() || mobile_open.get();

    view! {
        <aside
            class=move || {
                let base = "app-sidebar z-50 flex h-[100dvh] shrink-0 flex-col border-r border-frame bg-white/90 backdrop-blur-xl";
                if mobile_open.get() { format!("{base} is-open") } else { base.to_string() }
            }
            style="width: var(--sidebar-w, 264px)"
            data-collapsed=move || if collapsed.get() { "true" } else { "false" }
        >
            <div class=move || {
                // Collapsed, the logo and the expand toggle no longer fit side by
                // side in a 78px rail (40 + 32 > 78 - padding), so they stack.
                let base = "relative z-10 flex shrink-0 border-b border-hair bg-white";
                if show_labels() {
                    format!("{base} h-20 items-center justify-between gap-2 px-4")
                } else {
                    format!("{base} flex-col items-center gap-2 px-3 py-3")
                }
            }>
                <a href="/reporting/dashboard" class="flex min-w-0 items-center gap-3">
                    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-hazard text-[15px] font-black text-phosphor shadow-[0_10px_24px_-12px_rgba(255,74,28,0.9)]">
                        "S"
                    </span>
                    {move || show_labels().then(|| view! {
                        <span class="min-w-0">
                            <span class="block truncate text-[16px] font-black tracking-[-0.03em] text-phosphor">"Sentinel"</span>
                            <span class="block truncate font-mono text-[0.65rem] uppercase tracking-[0.12em] text-ghost">"Risk operations"</span>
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
                        class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[12px] text-ghost transition-colors hover:border-hazard-hair hover:text-hazard-text lg:flex"
                        title="Collapse sidebar"
                        on:click=move |_| collapsed.update(|value| *value = !*value)
                    >
                        {move || if collapsed.get() { "»" } else { "«" }}
                    </button>
                </div>
            </div>

            <div class="relative z-10 shrink-0 border-b border-hair px-3 py-3">
                <WorkspaceTabs active_feature=active_feature labels=Signal::derive(show_labels) />
            </div>

            <div class="relative min-h-0 flex-1">
            <nav class="sidebar-nav h-full min-h-0 overflow-y-auto px-3 py-4">
                {move || {
                    // Only top-level surfaces get a row: absorbed features render
                    // as tabs inside their host. On top of that the list is
                    // scoped to the active workspace so Observe never advertises
                    // the manual-test tools and vice versa. The whole list
                    // re-derives when the feature changes: the workspace switch
                    // and every row link land here.
                    let workspace = workspace_for(active_feature.get());
                    let in_workspace = features_for_workspace(workspace);
                    FEATURE_GROUP_ORDER.iter().map(|group| {
                        let items: Vec<_> = get_features_by_group(group)
                            .into_iter()
                            .filter(|feature| {
                                !is_pinned_route(feature.id)
                                    && in_workspace
                                        .iter()
                                        .any(|candidate| candidate.id == feature.id)
                            })
                            .collect();
                        if items.is_empty() {
                            return ().into_any();
                        }
                        view! {
                            <div class=move || {
                                // Collapsed, group headings are gone; the block gaps that
                                // separated them only add dead space to the rail.
                                if show_labels() { "mb-4 last:mb-0" } else { "mb-1.5 last:mb-0" }
                            }>
                                {move || show_labels().then(|| view! {
                                    <p class="mb-1.5 px-3 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-ghost">
                                        {feature_group_label(group)}
                                    </p>
                                })}
                                <div class="flex flex-col gap-0.5">
                                    {items.into_iter().map(|feature| {
                                        // Absorbed routes still highlight their host:
                                        // `?feature=6` keeps "Alert Queue" selected.
                                        let active = feature.id == root_feature_id(active_feature.get());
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
                                            title=feature.label
                                            class=if active {
                                                "group flex items-center gap-2.5 rounded-full bg-hazard px-3 py-1.5 text-[12.5px] font-semibold text-phosphor shadow-[0_10px_22px_-14px_rgba(255,74,28,0.9)]"
                                            } else {
                                                "group flex items-center gap-2.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-dim transition-all hover:translate-x-1 hover:bg-[rgba(255,74,28,0.06)] hover:text-phosphor"
                                            }
                                        >
                                            {move || if show_labels() {
                                                view! {
                                                    <span class=if active { "h-1.5 w-1.5 shrink-0 rounded-full bg-white" } else { "h-1.5 w-1.5 shrink-0 rounded-full bg-[rgba(17,17,20,0.18)]" }></span>
                                                    <span class="truncate">{feature.label}</span>
                                                    {external.then(|| view! { <span class="ml-auto text-[0.7rem]">"↗"</span> })}
                                                    {badge.clone().map(|count| view! {
                                                        <span class="ml-auto rounded-full bg-[rgba(17,17,20,0.08)] px-1.5 py-0.5 font-mono text-[0.65rem] text-phosphor">
                                                            {count}
                                                        </span>
                                                    })}
                                                }.into_any()
                                            } else {
                                                // A 78px rail has no room for labels; a short
                                                // code plus the title tooltip identifies the item,
                                                // unlike a bare bullet.
                                                view! {
                                                    <span class=if active {
                                                        "mx-auto font-mono text-[0.62rem] font-bold tracking-[0.02em] text-white"
                                                    } else {
                                                        "mx-auto font-mono text-[0.62rem] font-semibold tracking-[0.02em] text-dim"
                                                    }>
                                                        {rail_code(feature.label)}
                                                    </span>
                                                }.into_any()
                                            }}
                                        </a>
                                    }
                                }).collect_view()}
                            </div>
                        </div>
                    }.into_any()
                }).collect_view()}
                }
            </nav>
            <div class="sidebar-nav-fade" aria-hidden="true"></div>
            </div>

            <div class="relative z-10 flex flex-col gap-2 border-t border-hair bg-white px-3 py-3">
                // Live status, chain and refresh, moved out of the removed header.
                <div class=move || {
                    if show_labels() {
                        "flex items-center gap-2"
                    } else {
                        "flex flex-col items-center gap-2"
                    }
                }>
                    <span class="console-chip" title="Live polling">
                        <span class="console-dot"></span>
                        {move || show_labels().then(|| view! { "Live" })}
                    </span>
                    <span
                        class="rounded-full border border-frame bg-white px-2.5 py-1 font-mono text-[0.62rem] uppercase tracking-[0.08em] text-dim"
                        title="Chain: ethereum"
                    >
                        {move || if show_labels() { "ethereum".to_string() } else { "eth".to_string() }}
                    </span>
                    <button
                        type="button"
                        class="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[12px] text-dim transition-all hover:-translate-y-0.5 hover:border-hazard-hair hover:text-phosphor disabled:opacity-40"
                        disabled=move || refreshing.get()
                        aria-label="Refresh dashboard data"
                        title=move || if refreshing.get() { "Refreshing…" } else { "Refresh" }
                        on:click=move |_| on_refresh.run(())
                    >
                        {move || if refreshing.get() { "…" } else { "⟳" }}
                    </button>
                </div>

                // The Lab is a manual test tool, so its pinned shortcut only
                // exists in the Test workspace; one button in a two-column grid
                // would leave a half-width gap, so the grid collapses.
                <div class=move || {
                    if workspace_for(active_feature.get()) == WORKSPACE_TEST {
                        "sidebar-actions grid grid-cols-2 gap-2"
                    } else {
                        "sidebar-actions grid grid-cols-1 gap-2"
                    }
                }>
                    <button
                        type="button"
                        class=move || {
                            let base = "flex w-full items-center justify-center gap-1.5 rounded-full border px-2 py-2 font-mono text-[0.66rem] uppercase tracking-[0.06em] transition-all hover:-translate-y-0.5";
                            if assistant_open.get() {
                                format!("{base} border-hazard bg-hazard text-phosphor")
                            } else {
                                format!("{base} border-frame bg-white text-dim hover:border-hazard-hair hover:text-hazard-text")
                            }
                        }
                        title="Sentinel assistant"
                        on:click=move |_| assistant_open.update(|value| *value = !*value)
                    >
                        <span class="text-[0.8rem] leading-none">{move || if assistant_open.get() { "×" } else { "✦" }}</span>
                        {move || show_labels().then(|| view! { "Chat" })}
                    </button>

                    {move || (workspace_for(active_feature.get()) == WORKSPACE_TEST).then(|| view! {
                        <a
                            href="/lab"
                            // A dark primary button by default so it reads as its own
                            // action, orange while you are on it — the same "active =
                            // accent" rule the nav rows follow. It used to be the other
                            // way round, so /lab was the one page whose own button
                            // looked inactive while every other row did not.
                            class=if lab_active {
                                "flex w-full items-center justify-center gap-1.5 rounded-full bg-hazard px-2 py-2 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.06em] text-phosphor shadow-[0_10px_22px_-14px_rgba(255,74,28,0.9)] transition-all hover:-translate-y-0.5 hover:bg-hazard-dim"
                            } else {
                                "flex w-full items-center justify-center gap-1.5 rounded-full bg-phosphor px-2 py-2 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.06em] text-white transition-all hover:-translate-y-0.5 hover:bg-dim"
                            }
                            title="Lab: seed scenarios, run eval and load tests"
                        >
                            <span class="text-[0.8rem] leading-none">"⌗"</span>
                            {move || show_labels().then(|| view! { "Lab" })}
                        </a>
                    })}
                </div>
            </div>
        </aside>
    }
}
