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

//! Sentinel console (Leptos CSR). Routes are locked here; pages own their views.

use leptos::prelude::*;
use leptos_router::components::{Redirect, Route, Router, Routes};
use leptos_router::path;

pub mod api;
pub mod components;
pub mod csv;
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
                <Route path=path!("/reporting/dashboard") view=pages::dashboard::DashboardPage />
                <Route path=path!("/lab") view=pages::lab::LabPage />
                // The trade surface is gone: it only ever existed for manual
                // verification, which now lives in the Test workspace. Old
                // bookmarks land on Scan instead of a 404. `*rest` is the
                // leptos_router 0.7 wildcard (`:rest..` only exists in 0.8);
                // it covers every nested path, not one segment.
                <Route
                    path=path!("/user")
                    view=|| view! { <Redirect path="/reporting/dashboard?feature=22"/> }
                />
                <Route
                    path=path!("/user/*rest")
                    view=|| view! { <Redirect path="/reporting/dashboard?feature=22"/> }
                />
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
