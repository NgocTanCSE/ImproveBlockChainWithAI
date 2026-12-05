//! Sentinel console (Leptos CSR). Routes are locked here; pages own their views.

use leptos::prelude::*;
use leptos_router::components::{Redirect, Route, Router, Routes};
use leptos_router::path;

pub mod api;
pub mod auth_paths;
pub mod components;
pub mod dashboard_data;
pub mod features;
pub mod format;
pub mod pages;
pub mod toast;

#[component]
pub fn App() -> impl IntoView {
    view! {
        <Router>
            <Routes fallback=|| view! { <pages::NotFound/> }>
                <Route path=path!("/") view=|| view! { <Redirect path="/reporting/dashboard"/> } />
                <Route path=path!("/login") view=pages::login::LoginPage />
                <Route path=path!("/reporting/dashboard") view=pages::dashboard::DashboardPage />
                <Route path=path!("/lab") view=pages::lab::LabPage />
                <Route path=path!("/user") view=pages::user::UserIndexPage />
                <Route path=path!("/user/dashboard") view=pages::user::UserDashboardPage />
                <Route path=path!("/user/exchange") view=pages::user::UserExchangePage />
                <Route path=path!("/user/transactions") view=pages::user::UserTransactionsPage />
                <Route path=path!("/user/history") view=pages::user::UserHistoryPage />
                <Route path=path!("/user/profile") view=pages::user::UserProfilePage />
                <Route path=path!("/user/api") view=pages::user::UserApiPage />
                <Route path=path!("/user/batch") view=pages::user::UserBatchPage />
                <Route path=path!("/user/wallet") view=pages::user::UserWalletPage />
                <Route path=path!("/insights/wallet/:address") view=pages::insights::WalletInsightPage />
                <Route path=path!("/insights/case/:txHash") view=pages::insights::CaseInsightPage />
                <Route path=path!("/insights/policy/:policyId") view=pages::insights::PolicyInsightPage />
                <Route path=path!("/stress") view=pages::stress::StressPage />
            </Routes>
        </Router>
    }
}

#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn main() {
    console_error_panic_hook::set_once();
    mount_to_body(|| view! { <toast::ToastProvider><App/></toast::ToastProvider> });
}
