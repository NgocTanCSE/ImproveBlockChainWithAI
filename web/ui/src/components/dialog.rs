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

use leptos::prelude::*;

use leptos::html::Div;

use super::{cx, focus_first_focusable, IconX};

/// Dialog — modal popup. Port of `dialog.tsx` (Radix primitives → leptos
/// context + web-sys events).
///
/// Behavior: overlay click closes, `Esc` closes, opening focuses the first
/// focusable element of the content. `open`/`on_open_change` give controlled
/// use; otherwise the dialog owns its state.
///
/// NOTE: Radix renders through a portal; this port renders inline where the
/// `DialogContent` is placed. Content is `position: fixed`, so visuals are
/// identical.

#[component]
pub fn Dialog(
    #[prop(optional)] open: Option<bool>,
    #[prop(optional)] on_open_change: Option<Callback<bool>>,
    children: Children,
) -> impl IntoView {
    let internal = create_rw_signal(open.unwrap_or(false));
    // Controlled ← prop.
    let _ = open.map(|o| {
        create_effect(move |_| {
            internal.set(o);
        })
    });
    // Internal → parent (only on actual change, mirroring onOpenChange).
    let _ = on_open_change.map(|cb| {
        let mut prev = internal.get_untracked();
        create_effect(move |_| {
            let current = internal.get();
            if current != prev {
                prev = current;
                cb.run(current);
            }
        });
    });
    provide_context(internal);
    view! { <div>{children()}</div> }
}

#[component]
pub fn DialogTrigger(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    view! {
        <button
            type="button"
            class=class.unwrap_or_default()
            aria-haspopup="dialog"
            aria-expanded=move || if open.get() { "true" } else { "false" }
            on:click=move |ev: web_sys::MouseEvent| {
                open.set(true);
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            {children()}
        </button>
    }
}

/// Standalone overlay — used by `DialogContent`; exported for custom layouts.
#[component]
pub fn DialogOverlay(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    view! {
        <div
            class=cx("fixed inset-0 z-50 bg-canvas/80", class.as_deref())
            on:click=move |ev: web_sys::MouseEvent| {
                // Only the overlay itself dismisses (clicks inside the content
                // never reach here, but stay explicit).
                let hits_overlay = ev.target().is_some() && ev.target() == ev.current_target();
                if hits_overlay {
                    open.set(false);
                }
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        ></div>
    }
}

#[component]
pub fn DialogContent(
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    let node_ref = create_node_ref::<Div>();
    let is_open = move || open.get();
    // Focus the first focusable element each time the content opens.
    Effect::new(move |_| {
        if let Some(el) = node_ref.get() {
            focus_first_focusable(&el);
        }
    });
    view! {
        <Show
            when=is_open
            fallback=|| ().into_any()
        >
            <DialogOverlay />
            <div
                node_ref=node_ref
                tabindex="-1"
                class=cx(
                    "fixed left-[50%] top-[50%] z-[60] grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 rounded-none border border-frame bg-panel p-4 md:p-5",
                    class.as_deref(),
                )
                on:keydown=move |ev: web_sys::KeyboardEvent| {
                    if ev.key() == "Escape" {
                        open.set(false);
                    }
                }
                on:click=move |ev: web_sys::MouseEvent| {
                    ev.stop_propagation();
                }
            >
                {children()}
                <button
                    type="button"
                    class="absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-ghost transition-colors hover:border-frame hover:text-hazard-text focus:outline-none disabled:pointer-events-none"
                    on:click=move |_| open.set(false)
                >
                    <IconX />
                    <span class="sr-only">"Close"</span>
                </button>
                <div data-fallback-focus tabindex="-1"></div>
            </div>
        </Show>
    }
}

#[component]
pub fn DialogHeader(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <div class=cx("flex flex-col space-y-1.5 text-center sm:text-left", class.as_deref())>
            {children()}
        </div>
    }
}

#[component]
pub fn DialogFooter(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <div class=cx("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", class.as_deref())>
            {children()}
        </div>
    }
}

#[component]
pub fn DialogTitle(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <h2
            class=cx(
                "font-mono text-[0.9rem] font-bold uppercase tracking-[0.04em] text-phosphor",
                class.as_deref(),
            )
            role="dialog-title"
        >
            {children()}
        </h2>
    }
}

#[component]
pub fn DialogDescription(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <p class=cx("font-mono text-[0.68rem] leading-relaxed text-dim", class.as_deref())>
            {children()}
        </p>
    }
}

/// Explicit close button (X) — exported for footer actions.
#[component]
pub fn DialogClose(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] aria_label: Option<String>,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    let label = aria_label.unwrap_or_else(|| "Close".to_string());
    view! {
        <button
            type="button"
            class=cx(
                "inline-flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-ghost transition-colors hover:border-frame hover:text-hazard-text focus:outline-none disabled:pointer-events-none",
                class.as_deref(),
            )
            aria-label=label
            on:click=move |ev: web_sys::MouseEvent| {
                open.set(false);
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            <IconX />
        </button>
    }
}
