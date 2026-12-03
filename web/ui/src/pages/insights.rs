//! `/insights/*` — R4 owns this file. Exact component names are router contract.

use leptos::prelude::*;

#[component]
pub fn WalletInsightPage() -> impl IntoView {
    view! { <main class="console-page">"Wallet insight (R4)"</main> }
}

#[component]
pub fn CaseInsightPage() -> impl IntoView {
    view! { <main class="console-page">"Case insight (R4)"</main> }
}

#[component]
pub fn PolicyInsightPage() -> impl IntoView {
    view! { <main class="console-page">"Policy insight (R4)"</main> }
}
