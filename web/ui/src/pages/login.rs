//! `/login` — port of `frontend/src/app/login/page.tsx`.

use leptos::prelude::*;
use leptos_router::hooks::{use_navigate, use_query_map};
use serde_json::json;

use crate::api;
use crate::auth_paths::safe_next_path;
use crate::components::button::Button;
use crate::components::input::Input;
use crate::components::label::Label;

/// Shield mark in the card header (lucide "shield" geometry).
#[component]
fn ShieldMark() -> impl IntoView {
    view! {
        <svg
            class="h-4 w-4 text-hazard-text"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
    }
}

#[component]
pub fn LoginPage() -> impl IntoView {
    let navigate = use_navigate();
    let query = use_query_map();
    let (username, set_username) = create_signal(String::new());
    let (password, set_password) = create_signal(String::new());
    let (is_submitting, set_is_submitting) = create_signal(false);
    let (error, set_error) = create_signal::<Option<String>>(None);

    let on_submit = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        if is_submitting.get() {
            return;
        }
        let user = username.get();
        let pass = password.get();
        let next_raw = query.with(|q| q.get("next")).unwrap_or_default();
        set_error.set(None);
        set_is_submitting.set(true);
        let navigate = navigate.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let init =
                match api::json_init("POST", Some(json!({ "username": user, "password": pass }))) {
                    Ok(init) => init,
                    Err(_) => {
                        set_error.set(Some(
                            "Unable to reach the authentication service. Try again.".to_string(),
                        ));
                        set_is_submitting.set(false);
                        return;
                    }
                };
            match api::fetch_api("/api/auth/login", init).await {
                Ok(res) if res.ok() => {
                    // The server sets the httpOnly cookie; the response body
                    // never carries the token (contract, enforced server-side).
                    let next = safe_next_path(Some(next_raw.as_str()));
                    navigate(&next, Default::default());
                }
                Ok(_) => {
                    set_error.set(Some("Invalid username or password.".to_string()));
                    set_is_submitting.set(false);
                }
                Err(_) => {
                    set_error.set(Some(
                        "Unable to reach the authentication service. Try again.".to_string(),
                    ));
                    set_is_submitting.set(false);
                }
            }
        });
    };

    view! {
        <main class="flex min-h-[100dvh] items-center justify-center bg-canvas px-4 py-10 font-sans text-phosphor">
            <div class="w-full max-w-md rounded-[30px] border border-frame bg-panel shadow-[0_30px_80px_-30px_rgba(17,17,20,0.35)]">
                <div class="flex items-center gap-3 border-b border-hair px-5 py-4">
                    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-hazard text-phosphor shadow-[0_10px_24px_-12px_rgba(255,74,28,0.9)]">
                        <ShieldMark />
                    </span>
                    <div class="min-w-0">
                        <h1 class="text-[15px] font-semibold leading-none text-phosphor">Sign in</h1>
                        <p class="mt-1 text-[11.5px] leading-none text-ghost">Sentinel risk operations</p>
                    </div>
                </div>

                <form on:submit=on_submit class="flex flex-col gap-4 px-5 py-6">
                    <div class="flex flex-col gap-1.5">
                        <Label for_id="username".to_string() class="text-[12px] text-dim">
                            Username or email
                        </Label>
                        <Input
                            id="username".to_string()
                            name="username".to_string()
                            r#type="text"
                            placeholder="".to_string()
                            value=username.get()
                            disabled=is_submitting.get()
                            required=true
                            on_change=Callback::new(move |v: String| set_username.set(v))
                        />
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <Label for_id="password".to_string() class="text-[12px] text-dim">
                            Password
                        </Label>
                        <Input
                            id="password".to_string()
                            name="password".to_string()
                            r#type="password"
                            placeholder="".to_string()
                            value=password.get()
                            disabled=is_submitting.get()
                            required=true
                            on_change=Callback::new(move |v: String| set_password.set(v))
                        />
                    </div>

                    <Show
                        when=move || error.get().is_some()
                        fallback=|| ().into_any()
                    >
                        {move || {
                            let message = error.get().unwrap_or_default();
                            view! {
                                <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard-text">
                                    {message}
                                </p>
                            }
                            .into_any()
                        }}
                    </Show>

                    <Button
                        r#type="submit"
                        variant="default"
                        disabled=is_submitting.get()
                        class="w-full justify-center"
                    >
                        {move || if is_submitting.get() { "Signing in…" } else { "Sign in" }}
                    </Button>
                </form>
            </div>
        </main>
    }
}
