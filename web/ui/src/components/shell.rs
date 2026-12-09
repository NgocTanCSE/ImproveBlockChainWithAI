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

//! Shared console chrome: sidebar, mobile top bar, assistant dock.
//!
//! The dashboard, Lab and Stress console are separate routes but the same
//! product surface. Each one used to repeat (or forget) the shell — Lab and
//! Stress rendered a bare `<main>`, so the pinned Lab button and the Live /
//! chain / Refresh controls disappeared the moment you opened them. The shell
//! lives here once and every route mounts it.

use leptos::prelude::*;

use super::assistant::{AssistantOpen, GlobalAssistantWidget};
use super::navigation::{Sidebar, WorkspaceTabs};
use crate::dashboard_data::{DashboardData, LoadMode};

#[component]
pub fn ConsoleShell(
    /// Feature id on screen, as a signal: the sidebar highlight, the workspace
    /// pills and the pinned Lab button all derive from it, and plain `i64`
    /// props do not propagate router query changes into the shell (the pills
    /// stayed on the old workspace after a 1-click switch). A signal read in
    /// the leaf components keeps them in sync with `?feature=<id>`.
    active_feature: ReadSignal<i64>,
    #[prop(into)] title: String,
    #[prop(into)] subtitle: String,
    /// True on the Lab route, where the pinned bottom button is the current page.
    #[prop(optional)]
    lab_active: bool,
    children: Children,
) -> impl IntoView {
    let sidebar_collapsed = RwSignal::new(false);
    let mobile_nav = RwSignal::new(false);
    let assistant_open = RwSignal::new(false);
    provide_context(AssistantOpen(assistant_open));

    // Lab and Stress do not poll the dashboard, so these are optional: the nav
    // renders with zero badges and the refresh control reloads whatever data
    // context exists (none on those routes, where it is a no-op).
    let data = use_context::<DashboardData>();
    let counts = data.clone();
    let refresher = data.clone();
    let refreshing = data
        .as_ref()
        .map(|data| data.is_loading)
        .unwrap_or_else(|| RwSignal::new(false));
    let on_refresh = Callback::new(move |_: ()| {
        if let Some(data) = refresher.clone() {
            data.load(LoadMode::Manual);
        }
    });

    view! {
        <div
            class="console-page flex min-h-[100dvh] w-full bg-canvas font-sans text-phosphor"
            // One source of truth for the rail width: the sidebar, the content
            // offset and the assistant panel all read this, so collapsing can
            // never leave the assistant floating in the middle of the page.
            style=move || format!("--sidebar-w: {}px", if sidebar_collapsed.get() { 78 } else { 264 })
        >
            {move || mobile_nav.get().then(|| view! {
                <button
                    type="button"
                    class="app-overlay lg:hidden"
                    aria-label="Close navigation"
                    on:click=move |_| mobile_nav.set(false)
                ></button>
            })}
            // No `refresh.get()` here: it is bumped at the end of every poll, so
            // reading it rebuilt the whole sidebar twice a second (losing hover
            // and focus). The props below already subscribe to their signals.
            <Sidebar
                active_feature=active_feature
                alert_count=counts.as_ref().map(|d| d.total_alert_count.get()).unwrap_or(0)
                case_count=counts.as_ref().map(|d| d.total_case_count.get()).unwrap_or(0)
                notification_count=counts
                    .as_ref()
                    .map(|d| d.notification_events.get().len() as i64)
                    .unwrap_or(0)
                collapsed=sidebar_collapsed
                mobile_open=mobile_nav
                refreshing=refreshing
                on_refresh=on_refresh
                assistant_open=assistant_open
                lab_active=lab_active
            />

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
                    <div class="min-w-0 flex-1">
                        <p class="truncate font-mono text-[0.65rem] uppercase tracking-[0.12em] text-hazard-text">
                            "Sentinel // console"
                        </p>
                        <p class="truncate text-[14px] font-bold text-phosphor">{title.clone()}</p>
                    </div>
                    // The workspace switch has to stay reachable on mobile too,
                    // where the sidebar is off-canvas.
                    <WorkspaceTabs active_feature=active_feature compact=true />
                </div>

                {children()}

                <GlobalAssistantWidget />
            </div>
        </div>
    }
}
