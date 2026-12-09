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

use leptos::html::Div;
use leptos::prelude::*;

use super::{cx, cx3, focus_first_focusable, IconX};

/// Sheet — side drawer. Port of `sheet.tsx` (self-contained context state,
/// controlled or not).
///
/// Behavior: overlay click closes, `Esc` closes, opening focuses the first
/// focusable element of the panel.

#[component]
pub fn Sheet(
    #[prop(optional)] open: Option<bool>,
    #[prop(optional)] on_open_change: Option<Callback<bool>>,
    children: Children,
) -> impl IntoView {
    let internal = create_rw_signal(open.unwrap_or(false));
    let _ = open.map(|o| {
        create_effect(move |_| {
            internal.set(o);
        })
    });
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
pub fn SheetTrigger(
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] rest_class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let sheet = expect_context::<RwSignal<bool>>();
    view! {
        <button
            type="button"
            class=rest_class.unwrap_or_default()
            on:click=move |ev: web_sys::MouseEvent| {
                sheet.set(true);
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            {children()}
        </button>
    }
}

#[component]
pub fn SheetClose(
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] rest_class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let sheet = expect_context::<RwSignal<bool>>();
    view! {
        <button
            type="button"
            class=rest_class.unwrap_or_default()
            on:click=move |ev: web_sys::MouseEvent| {
                sheet.set(false);
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            {children()}
        </button>
    }
}

#[component]
pub fn SheetContent(
    #[prop(optional)] side: Option<&'static str>,
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let sheet = expect_context::<RwSignal<bool>>();
    let side = side.unwrap_or("right");
    let node_ref = create_node_ref::<Div>();
    Effect::new(move |_| {
        if let Some(el) = node_ref.get() {
            focus_first_focusable(&el);
        }
    });
    let side_classes = match side {
        "left" => "inset-y-0 left-0 w-3/4 sm:max-w-lg border-r",
        "top" => "inset-x-0 top-0 h-auto border-b",
        "bottom" => "inset-x-0 bottom-0 h-auto border-t",
        _ => "inset-y-0 right-0 w-3/4 sm:max-w-lg border-l",
    };
    view! {
        <Show
            when=move || sheet.get()
            fallback=|| ().into_any()
        >
            <div
                class="fixed inset-0 z-50 bg-canvas/80"
                on:click=move |ev: web_sys::MouseEvent| {
                    if ev.target().is_some() && ev.target() == ev.current_target() {
                        sheet.set(false);
                    }
                }
            ></div>
            <div
                node_ref=node_ref
                tabindex="-1"
                class=cx3(
                    "fixed z-50 gap-3 border-frame bg-panel p-3",
                    Some(side_classes),
                    class.as_deref(),
                )
                on:keydown=move |ev: web_sys::KeyboardEvent| {
                    if ev.key() == "Escape" {
                        sheet.set(false);
                    }
                }
            >
                {children()}
                <button
                    type="button"
                    class="absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-ghost transition-colors hover:border-frame hover:text-hazard-text focus:outline-none"
                    on:click=move |_| sheet.set(false)
                >
                    <IconX />
                    <span class="sr-only">"Close"</span>
                </button>
            </div>
        </Show>
    }
}

#[component]
pub fn SheetHeader(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <div class=cx("flex flex-col space-y-2 text-center sm:text-left", class.as_deref())>
            {children()}
        </div>
    }
}

#[component]
pub fn SheetFooter(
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
pub fn SheetTitle(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <h2 class=cx("text-lg font-semibold text-phosphor", class.as_deref())>
            {children()}
        </h2>
    }
}

#[component]
pub fn SheetDescription(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <p class=cx("text-sm text-dim", class.as_deref())>
            {children()}
        </p>
    }
}
