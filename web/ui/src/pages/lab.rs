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

//! `/lab` — the Test workspace on its own pinned route.
//!
//! This page used to own the scenario runner, the report browser and the wallet
//! fixture form. They now live in `components::test_workspace`, which the
//! dashboard's Test tab renders too: one implementation, so a change to the
//! runner can never leave `/lab` and `?feature=22` showing different behaviour.
//! The route stays because the sidebar pins it and old links still point here.

use leptos::prelude::*;

use crate::components::shell::ConsoleShell;
use crate::components::test_workspace::TestWorkspacePanel;

#[component]
pub fn LabPage() -> impl IntoView {
    // Static for this route: the signal type keeps the shell's prop contract
    // uniform with the dashboard, where the feature id does change.
    let active_feature = RwSignal::new(3);
    view! {
        <ConsoleShell active_feature=active_feature.read_only() title="Test workspace" subtitle="Scan any wallet, seed a scenario, evaluate the engine and push a batch — all from one page." lab_active=true>
            <main class="app-main min-h-0 min-w-0 flex-1 p-3 pb-24 text-phosphor md:p-5 md:pb-24">
                <div class="mx-auto flex w-full max-w-[1280px] min-w-0 flex-col gap-4">
                    // The mobile top bar already names the page; the desktop
                    // header is the only place the kicker and H1 fit.
                    <header class="hidden flex-wrap items-end justify-between gap-3 lg:flex">
                        <div class="min-w-0">
                            <p class="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-hazard-text">
                                "Sentinel // test workspace"
                            </p>
                            <h1 class="console-title mt-1">"Test"</h1>
                            <p class="console-subtitle text-[12.5px]">
                                "Manual engine testing: scan, seed, evaluate, batch and wallet fixtures."
                            </p>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            <a class="btn-ghost btn-sm" href="/reporting/dashboard?feature=0">"Observe"</a>
                        </div>
                    </header>
                    <div class="flex justify-end lg:hidden">
                        <a class="btn-ghost btn-sm" href="/reporting/dashboard?feature=0">"Observe"</a>
                    </div>

                    <TestWorkspacePanel />
                </div>
            </main>
        </ConsoleShell>
    }
}
