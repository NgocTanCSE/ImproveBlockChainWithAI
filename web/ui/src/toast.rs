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

//! Toast system — port of `frontend/src/lib/toast-context.tsx`.
//!
//! `ToastProvider` owns the toast list and `push`; ids come from
//! `uuid::Uuid::new_v4()` (never `Math.random`); toasts auto-dismiss after
//! 4s via `gloo-timers` (the TS copy used 3.2s — the task contract sets 4s).

use leptos::prelude::*;

/// Auto-dismiss delay in milliseconds.
pub const TOAST_AUTO_DISMISS_MS: u32 = 4_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToastTone {
    Success,
    Error,
    Info,
    Warning,
}

impl ToastTone {
    pub fn as_str(&self) -> &'static str {
        match self {
            ToastTone::Success => "success",
            ToastTone::Error => "error",
            ToastTone::Info => "info",
            ToastTone::Warning => "warning",
        }
    }
}

/// Per-tone border/background/text classes (from the TS template literal).
pub fn toast_tone_class(tone: ToastTone) -> &'static str {
    match tone {
        ToastTone::Success => "border-l-phosphor border-frame bg-deck text-phosphor",
        ToastTone::Error => "border-l-hazard border-hazard-hair bg-hazard-glass text-hazard-text",
        ToastTone::Info => "border-l-dim border-frame bg-deck text-dim",
        ToastTone::Warning => "border-l-hazard border-hazard-hair bg-deck text-hazard-text",
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToastItem {
    pub id: String,
    pub message: String,
    pub tone: ToastTone,
}

/// Toast id from `uuid::Uuid::new_v4()` — on wasm this uses the browser's
/// crypto RNG; on native targets it uses `getrandom`.
pub fn create_toast_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Clone)]
pub struct ToastContext {
    pub items: RwSignal<Vec<ToastItem>>,
    pub push: Callback<(String, ToastTone)>,
}

/// Provides `{ items, push }` to the subtree. Must wrap the app once.
#[component]
pub fn ToastProvider(children: Children) -> impl IntoView {
    let items = create_rw_signal(Vec::<ToastItem>::new());
    let set_items = items;
    let push = Callback::new(move |(message, tone): (String, ToastTone)| {
        let id = create_toast_id();
        set_items.update(|prev| {
            prev.push(ToastItem {
                id: id.clone(),
                message,
                tone,
            });
        });
        // Auto-dismiss. The `Timeout` guard cancels on drop, so it is
        // intentionally leaked with `forget()` — same lifecycle as
        // `window.setTimeout` in the TS copy.
        gloo_timers::callback::Timeout::new(TOAST_AUTO_DISMISS_MS, move || {
            set_items.update(|prev| prev.retain(|item| item.id != id));
        })
        .forget();
    });
    provide_context(ToastContext { items, push });
    view! {
        <div>
            {children()}
            <div class="pointer-events-none fixed right-4 top-4 z-[90] flex w-[min(92vw,380px)] flex-col gap-2">
                {
                    move || {
                        items.get().iter().map(|item| {
                            view! {
                                <div
                                    class=format!(
                                        "pointer-events-auto flex items-start gap-2 border-l-2 px-3 py-2 text-[12.5px] leading-relaxed {}",
                                        toast_tone_class(item.tone),
                                    )
                                >
                                    {item.message.clone()}
                                </div>
                            }
                            .into_any()
                        }).collect_view()
                    }
                }
            </div>
        </div>
    }
}

/// Inject the toast context. Panics when used outside `ToastProvider`
/// (mirrors the TS `useToast` throw).
pub fn use_toast() -> ToastContext {
    expect_context::<ToastContext>()
}
