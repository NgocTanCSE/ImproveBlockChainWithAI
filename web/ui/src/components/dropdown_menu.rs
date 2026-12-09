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

use super::{cx, cx3, focus_first_focusable, IconCheck, IconChevronRight, IconCircle};

/// Dropdown menu — click toggles, `Esc` closes, outside click closes, trigger
/// carries `aria-haspopup="menu"` + `aria-expanded`. Port of
/// `dropdown-menu.tsx` (Radix → leptos context + web-sys events).
///
/// NOTE: no portal — the root wraps children in `relative inline-block` and
/// the content is absolutely positioned beneath the trigger.

#[component]
pub fn DropdownMenu(children: Children) -> impl IntoView {
    let open = create_rw_signal(false);
    provide_context(open);
    view! {
        <span class="relative inline-block">
            {children()}
        </span>
    }
}

#[component]
pub fn DropdownMenuTrigger(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    view! {
        <button
            type="button"
            aria-haspopup="menu"
            aria-expanded=move || if open.get() { "true" } else { "false" }
            on:click=move |ev: web_sys::MouseEvent| {
                open.update(|o| *o = !*o);
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
            class=class.unwrap_or_default()
        >
            {children()}
        </button>
    }
}

#[component]
pub fn DropdownMenuContent(
    #[prop(optional)] align: Option<&'static str>,
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let open = expect_context::<RwSignal<bool>>();
    let node_ref = create_node_ref::<Div>();
    Effect::new(move |_| {
        let Some(el) = node_ref.get() else { return };
        focus_first_focusable(&el);
        // Close on outside pointer-down/click.
        let el_rc: Rc<web_sys::Element> = Rc::new(el.into());
        let el_for_close = Rc::clone(&el_rc);
        let on_doc_click = Closure::wrap(Box::new(move |ev: web_sys::MouseEvent| {
            let hits_menu = ev
                .target()
                .and_then(|t| t.dyn_into::<web_sys::Node>().ok())
                .map(|node| el_for_close.contains(Some(&node)))
                .unwrap_or(false);
            if !hits_menu {
                open.set(false);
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
            when=move || open.get()
            fallback=|| ().into_any()
        >
            <div
                node_ref=node_ref
                role="menu"
                class=cx(
                    "z-50 min-w-[8rem] overflow-hidden rounded-none border border-frame bg-panel p-1 text-phosphor",
                    class.as_deref(),
                )
                on:keydown=move |ev: web_sys::KeyboardEvent| {
                    if ev.key() == "Escape" {
                        open.set(false);
                    }
                }
            >
                {children()}
            </div>
        </Show>
    }
}

#[component]
pub fn DropdownMenuItem(
    #[prop(optional)] inset: Option<bool>,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let menu_open = expect_context::<RwSignal<bool>>();
    let disabled = disabled.unwrap_or(false);
    view! {
        <button
            type="button"
            role="menuitem"
            attr:data-disabled=if disabled { "true" } else { "false" }
            class=cx(
                "relative flex cursor-default select-none items-center rounded-none px-2 py-1.5 font-mono text-[0.68rem] uppercase tracking-[0.04em] outline-none transition-colors focus:bg-elev focus:text-hazard-text data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                class.as_deref(),
            )
            disabled=disabled
            on:click=move |ev: web_sys::MouseEvent| {
                menu_open.set(false);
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
pub fn DropdownMenuCheckboxItem(
    #[prop(optional)] checked: Option<bool>,
    #[prop(optional)] inset: Option<bool>,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional)] on_checked_change: Option<Callback<bool>>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let menu_open = expect_context::<RwSignal<bool>>();
    let checked = create_rw_signal(checked.unwrap_or(false));
    let disabled = disabled.unwrap_or(false);
    view! {
        <button
            type="button"
            role="menuitemcheckbox"
            attr:aria-checked=move || if checked.get() { "true" } else { "false" }
            attr:data-disabled=if disabled { "true" } else { "false" }
            class=cx3(
                "relative flex cursor-default select-none items-center rounded-none py-1.5 pl-8 pr-2 font-mono text-[0.68rem] uppercase tracking-[0.04em] outline-none transition-colors focus:bg-elev focus:text-hazard-text data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                inset.unwrap_or(false).then_some("pl-12"),
                class.as_deref(),
            )
            disabled=disabled
            on:click=move |_| {
                if disabled {
                    return;
                }
                checked.update(|c| *c = !*c);
                if let Some(cb) = &on_checked_change {
                    cb.run(checked.get());
                }
                menu_open.set(false);
            }
        >
            <span class="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <span class=move || if checked.get() { "inline-flex" } else { "hidden" }>
                    <IconCheck class="h-4 w-4" />
                </span>
            </span>
            {children()}
        </button>
    }
}

#[component]
pub fn DropdownMenuRadioItem(
    #[prop(optional)] checked: Option<bool>,
    #[prop(optional)] inset: Option<bool>,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional)] on_checked_change: Option<Callback<bool>>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let menu_open = expect_context::<RwSignal<bool>>();
    let checked = create_rw_signal(checked.unwrap_or(false));
    let disabled = disabled.unwrap_or(false);
    view! {
        <button
            type="button"
            role="menuitemradio"
            attr:aria-checked=move || if checked.get() { "true" } else { "false" }
            attr:data-disabled=if disabled { "true" } else { "false" }
            class=cx3(
                "relative flex cursor-default select-none items-center rounded-none py-1.5 pl-8 pr-2 font-mono text-[0.68rem] uppercase tracking-[0.04em] outline-none transition-colors focus:bg-elev focus:text-hazard-text data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                inset.unwrap_or(false).then_some("pl-12"),
                class.as_deref(),
            )
            disabled=disabled
            on:click=move |_| {
                if disabled {
                    return;
                }
                checked.set(true);
                if let Some(cb) = &on_checked_change {
                    cb.run(true);
                }
                menu_open.set(false);
            }
        >
            <span class="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <span class=move || if checked.get() { "inline-flex" } else { "hidden" }>
                    <IconCircle />
                </span>
            </span>
            {children()}
        </button>
    }
}

#[component]
pub fn DropdownMenuLabel(
    #[prop(optional)] inset: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <span
            role="none"
            class=cx3(
                "px-2 py-1.5 text-sm font-semibold",
                inset.unwrap_or(false).then_some("pl-8"),
                class.as_deref(),
            )
        >
            {children()}
        </span>
    }
}

#[component]
pub fn DropdownMenuSeparator(
    #[prop(optional, into)] class: Option<String>,
    children: Option<Children>,
) -> impl IntoView {
    view! {
        <li
            role="none"
            class=cx("-mx-1 my-1 h-px bg-muted", class.as_deref())
        >
            {match children {
                Some(children) => view! { {children()} }.into_any(),
                None => ().into_any(),
            }}
        </li>
    }
}

#[component]
pub fn DropdownMenuShortcut(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <span class=cx("ml-auto text-xs tracking-widest opacity-60", class.as_deref())>
            {children()}
        </span>
    }
}

#[component]
pub fn DropdownMenuGroup(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <ul class=cx("py-1", class.as_deref()) role="group">
            {children()}
        </ul>
    }
}

// ---------------------------------------------------------------------------
// Sub-menu (nested dropdown)
// ---------------------------------------------------------------------------

#[component]
pub fn DropdownMenuSub(children: Children) -> impl IntoView {
    let open = create_rw_signal(false);
    provide_context(open);
    view! { <span class="relative inline-block">{children()}</span> }
}

#[component]
pub fn DropdownMenuSubTrigger(
    #[prop(optional)] inset: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let sub_open = expect_context::<RwSignal<bool>>();
    view! {
        <button
            type="button"
            role="menuitem"
            attr:data-state=move || if sub_open.get() { "open" } else { "closed" }
            class=cx3(
                "flex cursor-default select-none items-center rounded-none px-2 py-1.5 font-mono text-[0.68rem] uppercase tracking-[0.04em] outline-none focus:bg-elev focus:text-phosphor data-[state=open]:bg-elev",
                inset.unwrap_or(false).then_some("pl-8"),
                class.as_deref(),
            )
            on:click=move |_| {
                sub_open.update(|o| *o = !*o);
            }
        >
            {children()}
            <IconChevronRight class="ml-auto h-4 w-4" />
        </button>
    }
}

#[component]
pub fn DropdownMenuSubContent(
    #[prop(optional, into)] class: Option<String>,
    children: ChildrenFn,
) -> impl IntoView {
    let sub_open = expect_context::<RwSignal<bool>>();
    view! {
        <Show
            when=move || sub_open.get()
            fallback=|| ().into_any()
        >
            <div
                role="menu"
                class=cx(
                    "z-50 min-w-[8rem] overflow-hidden rounded-none border border-frame bg-panel p-1 text-phosphor absolute left-full top-0",
                    class.as_deref(),
                )
            >
                {children()}
            </div>
        </Show>
    }
}

#[component]
pub fn DropdownMenuRadioGroup(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <ul role="radiogroup" class=cx("py-1", class.as_deref())>
            {children()}
        </ul>
    }
}
