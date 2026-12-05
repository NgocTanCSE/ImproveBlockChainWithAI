//! Route pages. The router in `lib.rs` owns the path list; each page module
//! owns its view. Wave 2 fills these in:
//!   - R3: login + reporting dashboard (+ panels)
//!   - R4: user/*, insights/*, stress (+ wallet components)

pub mod dashboard;
pub mod insights;
pub mod lab;
pub mod login;
pub mod stress;
pub mod user;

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
