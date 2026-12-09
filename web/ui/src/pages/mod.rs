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

//! Route pages. The router in `lib.rs` owns the path list; each page module
//! owns its view. Wave 2 fills these in:
//!   - R3: reporting dashboard (+ panels)
//!   - R4: insights/*, stress (+ wallet components)

pub mod dashboard;
pub mod insights;
pub mod lab;
pub mod stress;

use leptos::prelude::*;

#[component]
pub fn NotFound() -> impl IntoView {
    view! {
        <main class="console-page grid min-h-screen place-items-center">
            <div class="zone p-6 text-center">
                <p class="zone-label">"[ 404 ]"</p>
                <h1 class="mt-2 font-mono text-lg uppercase tracking-[0.06em] text-phosphor">
                    "Route not found"
                </h1>
                <a class="mt-4 inline-block text-hazard-text underline" href="/reporting/dashboard">
                    "Return to dashboard"
                </a>
            </div>
        </main>
    }
}
