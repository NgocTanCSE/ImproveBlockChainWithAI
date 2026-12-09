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

use super::{cx, cx3};

/// Tooltip — hover-revealed hint. Port of `tooltip.tsx` (Radix → leptos
/// context + mouse events).
///
/// Trigger opens on `mouseenter`, closes on `mouseleave`; the content carries
/// `role="tooltip"` and `data-state`. `side` chooses below/above placement
/// (offset classes only — no popper).

#[component]
pub fn TooltipProvider(children: Children) -> impl IntoView {
    view! { <div>{children()}</div> }
}

#[component]
pub fn Tooltip(children: Children) -> impl IntoView {
    let open = create_rw_signal(false);
    provide_context(open);
    view! { <div>{children()}</div> }
}

#[component]
pub fn TooltipTrigger(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] as_child: Option<bool>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    let trigger_class = cx(
        "inline-flex cursor-default select-none items-center",
        class.as_deref(),
    );
    let _ = as_child.unwrap_or(false);

    // No Slot in the port: render the child inline with hover wiring on a
    // wrapping span (children get no event cloning — same caveat as Button).
    view! {
        <span
            class=trigger_class
            on:mouseenter=move |_| open.set(true)
            on:mouseleave=move |_| open.set(false)
        >
            {children()}
        </span>
    }
}

#[component]
pub fn TooltipContent(
    #[prop(optional)] side: Option<&'static str>,
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    let side = side.unwrap_or("bottom");
    let offset_class = if side == "top" {
        "bottom-full"
    } else {
        "top-full"
    };
    view! {
        <Show
            when=move || open.get()
            fallback=|| ().into_any()
        >
            <span
                role="tooltip"
                attr:data-state=move || if open.get() { "open" } else { "closed" }
                class=cx3(
                    "z-50 overflow-hidden rounded-none border border-frame bg-panel px-2.5 py-1.5 font-mono text-[0.62rem] uppercase tracking-[0.05em] text-phosphor",
                    Some(offset_class),
                    class.as_deref(),
                )
            >
                {children()}
            </span>
        </Show>
    }
}
