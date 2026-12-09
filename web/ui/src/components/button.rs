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

use super::cx;

pub const BUTTON_BASE_CLASS: &str = "inline-flex items-center justify-center gap-2 whitespace-nowrap font-sans font-semibold normal-case tracking-normal transition-all active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-hazard/40 disabled:pointer-events-none disabled:opacity-35 [&_svg]:pointer-events-none [&_svg]:shrink-0";

/// Variant → class map (ports `buttonVariants` from cva).
pub fn button_variant_class(variant: &str) -> &'static str {
    match variant {
        "default" => "btn-primary border border-hazard-dim",
        "destructive" => "btn-hazard border border-hazard-hair",
        "outline" => "btn-ghost border border-frame hover:border-frame/60",
        "secondary" => "btn-ghost border border-frame/60",
        "ghost" => "btn-ghost border border-transparent",
        "link" => "text-hazard-text underline-offset-4 hover:underline bg-transparent border border-transparent",
        "neon" => "btn-ghost border border-frame text-dim hover:text-phosphor",
        "neon-red" => "btn-ghost border border-frame text-hazard-text hover:bg-hazard-glass",
        "neon-green" => "btn-ghost border border-frame text-dim hover:text-phosphor",
        _ => "btn-primary border border-hazard-dim",
    }
}

/// Size → class map.
pub fn button_size_class(size: &str) -> &'static str {
    match size {
        "sm" => "btn-sm",
        "lg" => "btn-lg",
        "icon" => "btn-md aspect-square",
        _ => "btn-md",
    }
}

/// Full button class string for a variant + size.
pub fn button_class(variant: &str, size: &str, extra: Option<&str>) -> String {
    cx(
        &format!(
            "{BUTTON_BASE_CLASS} {} {}",
            button_variant_class(variant),
            button_size_class(size)
        ),
        extra,
    )
}

pub type ButtonType = &'static str;

/// Mechanical button — 0 radius, uppercase mono, tactile press.
///
/// `as_child` renders a `<span>` with the same classes instead of a `<button>`
/// (the TS `Slot` clones event props onto the child; the Leptos port keeps
/// the classes only — callers that need event forwarding should compose
/// around `Button` directly).
#[component]
pub fn Button(
    #[prop(optional)] variant: &'static str,
    #[prop(optional)] size: &'static str,
    #[prop(optional)] as_child: Option<bool>,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional)] r#type: ButtonType,
    #[prop(optional, into)] id: Option<String>,
    #[prop(optional, into)] name: Option<String>,
    #[prop(optional, into)] value: Option<String>,
    #[prop(optional, into)] title: Option<String>,
    #[prop(optional, into)] aria_label: Option<String>,
    #[prop(optional, into)] aria_expanded: Option<bool>,
    #[prop(optional, into)] aria_haspopup: Option<&'static str>,
    #[prop(optional, into)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let variant = if variant.is_empty() {
        "default"
    } else {
        variant
    };
    let size = if size.is_empty() { "default" } else { size };
    let classes = button_class(variant, size, class.as_deref());
    let disabled = disabled.unwrap_or(false);
    let button_type = if r#type.is_empty() { "button" } else { r#type };
    if as_child.unwrap_or(false) {
        view! {
            <span
                id=id
                title=title
                attr:aria-label=aria_label
                class=classes
            >
                {children()}
            </span>
        }
        .into_any()
    } else {
        view! {
            <button
                id=id
                type=button_type
                name=name
                value=value
                title=title
                disabled=disabled
                attr:aria-label=aria_label
                attr:aria-expanded=if aria_expanded.unwrap_or(false) { "true" } else { "false" }
                attr:aria-haspopup=aria_haspopup.unwrap_or("")
                on:click=move |ev: web_sys::MouseEvent| {
                    if let Some(cb) = &on_click {
                        cb.run(ev);
                    }
                }
                class=classes
            >
                {children()}
            </button>
        }
        .into_any()
    }
}
