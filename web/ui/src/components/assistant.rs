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

//! Dashboard assistant, docked beside the sidebar. Sends the transcript to the backend helper and
//! renders only the real response; there is no prefilled assistant message.

use leptos::prelude::*;
use wasm_bindgen_futures::spawn_local;

use crate::api;

/// Shared open state so the sidebar can toggle the assistant panel.
#[derive(Clone, Copy)]
pub struct AssistantOpen(pub RwSignal<bool>);

#[component]
pub fn GlobalAssistantWidget() -> impl IntoView {
    let fallback = RwSignal::new(false);
    let open = use_context::<AssistantOpen>()
        .map(|context| context.0)
        .unwrap_or(fallback);
    let input = RwSignal::new(String::new());
    let busy = RwSignal::new(false);
    let messages = RwSignal::new(Vec::<(String, String)>::new());

    let send = Callback::new(move |_: web_sys::MouseEvent| {
        let message = input.get_untracked().trim().to_string();
        if message.is_empty() || busy.get_untracked() {
            return;
        }
        input.set(String::new());
        busy.set(true);
        messages.update(|items| items.push(("user".to_string(), message.clone())));
        spawn_local(async move {
            let history: Vec<(String, String)> = messages
                .get_untracked()
                .into_iter()
                .map(|(role, content)| (role, content))
                .collect();
            let response = api::ask_dashboard_assistant(
                &message,
                "operator",
                None,
                Some(history),
                "dashboard",
                None,
            )
            .await;
            messages.update(|items| {
                items.push(("assistant".to_string(), response.answer));
            });
            busy.set(false);
        });
    });

    view! {
        <Show
            when=move || open.get()
            fallback=|| ().into_any()
        >
            // Slides in over the sidebar from the left edge; full-width on mobile.
            <section class="assistant-layer fixed left-0 top-0 flex h-[100dvh] w-[min(92vw,380px)] flex-col overflow-hidden border-r border-frame bg-white shadow-[0_30px_80px_-28px_rgba(17,17,20,0.45)] max-sm:w-screen max-sm:border-r-0">
                <div class="flex items-center justify-between border-b border-hair px-4 py-3">
                    <div>
                        <p class="text-[13px] font-bold text-phosphor">"Sentinel assistant"</p>
                        <p class="font-mono text-[0.65rem] uppercase tracking-[0.1em] text-ghost">
                            "Live API context"
                        </p>
                    </div>
                    <button
                        type="button"
                        class="h-7 w-7 rounded-full border border-frame text-[12px] text-ghost hover:text-hazard-text"
                        aria-label="Close assistant"
                        on:click=move |_| open.set(false)
                    >
                        "×"
                    </button>
                </div>

                <div class="flex min-h-[160px] flex-1 flex-col gap-2 overflow-y-auto px-4 py-3">
                    <Show
                        when=move || !messages.get().is_empty()
                        fallback=|| view! {
                            <p class="text-[12px] leading-relaxed text-ghost">
                                "Ask about the current dashboard data. Answers come from the backend assistant."
                            </p>
                        }.into_any()
                    >
                        {move || messages.get().into_iter().map(|(role, text)| {
                            let user = role == "user";
                            view! {
                                <div class=if user {
                                    "ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-hazard px-3 py-2 text-[12px] leading-relaxed text-phosphor"
                                } else {
                                    "mr-auto max-w-[90%] rounded-2xl rounded-bl-md bg-elev px-3 py-2 text-[12px] leading-relaxed text-dim"
                                }>
                                    {text}
                                </div>
                            }
                        }).collect_view()}
                    </Show>
                </div>

                <div class="flex items-center gap-2 border-t border-hair p-3">
                    <input
                        class="terminal-input flex-1"
                        placeholder="Ask the console…"
                        prop:value=move || input.get()
                        on:input=move |ev: web_sys::Event| {
                            if let Some(target) = ev.target().and_then(target_cast) {
                                input.set(target);
                            }
                        }
                    />
                    <button
                        type="button"
                        class="rounded-full bg-hazard px-3 py-2 text-[11px] font-semibold text-phosphor disabled:opacity-40"
                        disabled=move || busy.get()
                        on:click=move |ev| send.run(ev)
                    >
                        {move || if busy.get() { "…" } else { "Send" }}
                    </button>
                </div>
            </section>
        </Show>
    }
}

fn target_cast(target: web_sys::EventTarget) -> Option<String> {
    use wasm_bindgen::JsCast;
    target
        .dyn_into::<web_sys::HtmlInputElement>()
        .ok()
        .map(|input| input.value())
}
