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

/// Tabs — single-select tab strip. State lives in a `RwSignal<String>` shared
/// through context (Radix-style); `value`/`on_value_change` give controlled
/// use, `default_value` the uncontrolled start.
#[component]
pub fn Tabs(
    #[prop(optional, into)] default_value: Option<String>,
    #[prop(optional, into)] value: Option<String>,
    #[prop(optional)] on_value_change: Option<Callback<String>>,
    children: Children,
) -> impl IntoView {
    let internal = create_rw_signal(default_value.unwrap_or_default());
    // Controlled ← prop.
    let _ = value.map(|v| {
        create_effect(move |_| {
            internal.set(v.clone());
        })
    });
    // Controlled → parent.
    let _ = on_value_change.map(|cb| {
        let mut prev = internal.get_untracked();
        create_effect(move |_| {
            let current = internal.get();
            if current != prev {
                prev = current.clone();
                cb.run(current);
            }
        });
    });
    provide_context(internal);
    view! { <div>{children()}</div> }
}

#[component]
pub fn TabsList(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <div
            role="tablist"
            class=cx(
                "inline-flex h-auto items-center justify-start gap-px rounded-none border border-frame bg-deck p-0 text-dim",
                class.as_deref(),
            )
        >
            {children()}
        </div>
    }
}

#[component]
pub fn TabsTrigger(
    value: String,
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] disabled: Option<bool>,
    children: Children,
) -> impl IntoView {
    let active = expect_context::<RwSignal<String>>();
    let value_for_active = value.clone();
    let is_active = move || active.get() == value_for_active;
    let aria_active = is_active.clone();
    let state_active = is_active.clone();
    let trigger_classes = move || {
        cx3(
            "inline-flex items-center justify-center whitespace-nowrap rounded-none border-b-2 border-transparent px-3 py-1.5 font-mono text-[0.74rem] uppercase tracking-[0.06em] text-ghost transition-colors hover:text-phosphor focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
            is_active().then_some("border-hazard bg-elev text-hazard-text"),
            class.as_deref(),
        )
    };
    view! {
        <button
            role="tab"
            attr:aria-selected=move || if aria_active() { "true" } else { "false" }
            attr:data-state=move || if state_active() { "active" } else { "inactive" }
            disabled=disabled.unwrap_or(false)
            on:click=move |_| {
                active.set(value.clone());
            }
            class=trigger_classes
        >
            {children()}
        </button>
    }
}

#[component]
pub fn TabsContent(
    value: String,
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let active = expect_context::<RwSignal<String>>();
    let is_active = move || active.get() == value;
    view! {
        <Show
            when=move || is_active()
            fallback=|| ().into_any()
        >
            <div
                role="tabpanel"
                class=cx("mt-2 focus-visible:outline-none", class.as_deref())
            >
                {children()}
            </div>
        </Show>
    }
}
