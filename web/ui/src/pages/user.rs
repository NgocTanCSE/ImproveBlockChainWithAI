//! `/user/*` — R4 owns this file. Exact component names are router contract.

use leptos::prelude::*;

#[component]
pub fn UserIndexPage() -> impl IntoView {
    view! { <main class="console-page">"User (R4)"</main> }
}

#[component]
pub fn UserDashboardPage() -> impl IntoView {
    view! { <main class="console-page">"User dashboard (R4)"</main> }
}

#[component]
pub fn UserExchangePage() -> impl IntoView {
    view! { <main class="console-page">"User exchange (R4)"</main> }
}

#[component]
pub fn UserTransactionsPage() -> impl IntoView {
    view! { <main class="console-page">"User transactions (R4)"</main> }
}

#[component]
pub fn UserHistoryPage() -> impl IntoView {
    view! { <main class="console-page">"User history (R4)"</main> }
}

#[component]
pub fn UserProfilePage() -> impl IntoView {
    view! { <main class="console-page">"User profile (R4)"</main> }
}

#[component]
pub fn UserApiPage() -> impl IntoView {
    view! { <main class="console-page">"User API (R4)"</main> }
}

#[component]
pub fn UserBatchPage() -> impl IntoView {
    view! { <main class="console-page">"User batch (R4)"</main> }
}

#[component]
pub fn UserWalletPage() -> impl IntoView {
    view! { <main class="console-page">"User wallet (R4)"</main> }
}
