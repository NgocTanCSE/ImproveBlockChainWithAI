//! Sentinel console (Leptos CSR). Scaffold — pages land in P1/P2 (tasks/plan-fe-rust.md).

use leptos::prelude::*;

#[component]
pub fn App() -> impl IntoView {
    view! {
        <main class="console-page">
            <h1>"Blockchain AI Sentinel"</h1>
            <p>"Leptos scaffold — build in progress."</p>
        </main>
    }
}

#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn main() {
    console_error_panic_hook::set_once();
    mount_to_body(|| view! { <App/> });
}
