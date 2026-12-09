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
use std::rc::Rc;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use super::{cx, cx3, focus_first_focusable, IconCheck, IconChevronDown, IconChevronUp};

/// Select — single-value picker. Port of `select.tsx` (Radix → leptos context +
/// web-sys events).
///
/// Root holds `value` + `on_change` + the open signal in one context.
/// Trigger carries `aria-haspopup="listbox"` + `aria-expanded`; `Esc` and
/// outside click close; selecting an item fires `on_change` and closes.

#[derive(Clone)]
pub struct SelectContext {
    pub value: RwSignal<String>,
    pub on_change: Callback<String>,
    pub open: RwSignal<bool>,
}

#[component]
pub fn Select(
    #[prop(optional, into)] value: Option<String>,
    #[prop(optional)] on_change: Option<Callback<String>>,
    #[prop(optional, into)] default_value: Option<String>,
    children: Children,
) -> impl IntoView {
    let internal = create_rw_signal(value.clone().or(default_value).unwrap_or_default());
    let _ = value.map(|v| {
        create_effect(move |_| {
            internal.set(v.clone());
        })
    });
    let on_change = on_change.unwrap_or_else(|| Callback::new(|_| {}));
    let open = create_rw_signal(false);
    provide_context(SelectContext {
        value: internal,
        on_change,
        open,
    });
    view! {
        <span class="relative inline-block">
            {children()}
        </span>
    }
}

#[component]
pub fn SelectGroup(children: Children) -> impl IntoView {
    view! { <div>{children()}</div> }
}

/// Current value placeholder/content inside the trigger.
#[component]
pub fn SelectValue(
    #[prop(optional, into)] placeholder: Option<String>,
    #[prop(optional, into)] class: Option<String>,
    children: Option<ChildrenFn>,
) -> impl IntoView {
    let ctx = expect_context::<SelectContext>();
    let value = ctx.value;
    let text = move || {
        if value.get().is_empty() {
            placeholder.clone().unwrap_or_default()
        } else {
            value.get()
        }
    };
    view! {
        <span class=cx("[&>span]:line-clamp-1", class.as_deref())>
            {match children {
                Some(children) => children().into_any(),
                None => view! { <span>{text()}</span> }.into_any(),
            }}
        </span>
    }
}

#[component]
pub fn SelectTrigger(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] disabled: Option<bool>,
    children: Children,
) -> impl IntoView {
    let ctx = expect_context::<SelectContext>();
    let disabled = disabled.unwrap_or(false);
    view! {
        <button
            type="button"
            role="combobox"
            aria-haspopup="listbox"
            attr:aria-expanded=move || if ctx.open.get() { "true" } else { "false" }
            disabled=disabled
            on:click=move |_| {
                if !disabled {
                    ctx.open.update(|o| *o = !*o);
                }
            }
            class=cx(
                "flex h-9 w-full items-center justify-between rounded-none border border-frame bg-deck px-2.5 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.04em] text-phosphor focus:border-hazard focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 transition-colors",
                class.as_deref(),
            )
        >
            {children()}
            <IconChevronDown class="h-4 w-4 opacity-50" />
        </button>
    }
}

#[component]
pub fn SelectScrollUpButton(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
) -> impl IntoView {
    view! {
        <button
            type="button"
            class=cx("flex cursor-default items-center justify-center py-1", class.as_deref())
            on:click=move |ev: web_sys::MouseEvent| {
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            <IconChevronUp />
        </button>
    }
}

#[component]
pub fn SelectScrollDownButton(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
) -> impl IntoView {
    view! {
        <button
            type="button"
            class=cx("flex cursor-default items-center justify-center py-1", class.as_deref())
            on:click=move |ev: web_sys::MouseEvent| {
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
        >
            <IconChevronDown />
        </button>
    }
}

#[component]
pub fn SelectContent(
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let ctx = expect_context::<SelectContext>();
    let node_ref = create_node_ref::<Div>();
    Effect::new(move |_| {
        let Some(el) = node_ref.get() else { return };
        focus_first_focusable(&el);
        let el_rc: Rc<web_sys::Element> = Rc::new(el.into());
        let el_for_close = Rc::clone(&el_rc);
        let on_doc_click = Closure::wrap(Box::new(move |ev: web_sys::MouseEvent| {
            let hits = ev
                .target()
                .and_then(|t| t.dyn_into::<web_sys::Node>().ok())
                .map(|node| el_for_close.contains(Some(&node)))
                .unwrap_or(false);
            if !hits {
                ctx.open.set(false);
            }
        }) as Box<dyn FnMut(web_sys::MouseEvent)>);
        if let Some(doc) = el_rc.owner_document() {
            let _ = doc
                .add_event_listener_with_callback("click", on_doc_click.as_ref().unchecked_ref());
            on_doc_click.forget();
        }
    });
    view! {
        <Show
            when=move || ctx.open.get()
            fallback=|| ().into_any()
        >
            <div
                node_ref=node_ref
                role="listbox"
                class=cx(
                    "relative z-[100] max-h-96 min-w-[8rem] overflow-hidden rounded-none border border-frame bg-panel font-mono text-[0.7rem] text-phosphor",
                    class.as_deref(),
                )
                on:keydown=move |ev: web_sys::KeyboardEvent| {
                    if ev.key() == "Escape" {
                        ctx.open.set(false);
                    }
                }
            >
                <SelectScrollUpButton />
                <div class="w-full min-w-[var(--radix-select-trigger-width)] p-1">
                    {children()}
                </div>
                <SelectScrollDownButton />
            </div>
        </Show>
    }
}

#[component]
pub fn SelectLabel(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <span role="none" class=cx("py-1.5 pl-8 pr-2 text-sm font-semibold", class.as_deref())>
            {children()}
        </span>
    }
}

#[component]
pub fn SelectItem(
    value: String,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let ctx = expect_context::<SelectContext>();
    let disabled = disabled.unwrap_or(false);
    let item_value = value.clone();
    let selected_value = value.clone();
    let is_selected = move || ctx.value.get() == selected_value;
    let marker_selected = is_selected.clone();
    view! {
        <div
            role="option"
            attr:aria-selected=move || if is_selected() { "true" } else { "false" }
            attr:data-disabled=if disabled { "true" } else { "false" }
            class=cx3(
                "relative flex w-full cursor-default select-none items-center rounded-none py-1.5 pl-7 pr-2 text-[0.68rem] uppercase tracking-[0.04em] outline-none focus:bg-elev focus:text-phosphor data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                is_selected().then_some("bg-elev text-phosphor"),
                class.as_deref(),
            )
            on:click=move |_| {
                if disabled {
                    return;
                }
                ctx.value.set(item_value.clone());
                ctx.on_change.run(item_value.clone());
                ctx.open.set(false);
            }
        >
            <span class="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <span class=move || if marker_selected() { "inline-flex" } else { "hidden" }>
                    <IconCheck class="h-4 w-4 text-phosphor" />
                </span>
            </span>
            {children()}
        </div>
    }
}

#[component]
pub fn SelectSeparator(
    #[prop(optional, into)] class: Option<String>,
    children: Option<Children>,
) -> impl IntoView {
    view! {
        <div role="none" class=cx("-mx-1 my-1 h-px bg-elev", class.as_deref())>
            {match children {
                Some(children) => view! { {children()} }.into_any(),
                None => ().into_any(),
            }}
        </div>
    }
}
