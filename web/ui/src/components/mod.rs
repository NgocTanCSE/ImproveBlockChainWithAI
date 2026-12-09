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

//! UI primitives — ports of `frontend/src/components/ui/*.tsx` (17 modules
//! here + toast-context → lib/toast.rs). Leptos `view!` with `class=` strings;
//! `aria-*`/`role`/`tabindex` preserved. No heavy UI crates: web-sys events
//! only. Random ids come from `uuid` (never `Math.random`).

pub mod assistant;
pub mod badge;
pub mod button;
pub mod detail_dialog;
pub mod dialog;
pub mod dropdown_menu;
pub mod empty;
pub mod hazbar;
pub mod input;
pub mod label;
pub mod navigation;
pub mod panels;
pub mod readout;
pub mod select;
pub mod separator;
pub mod sheet;
pub mod shell;
pub mod table;
pub mod tabs;
pub mod test_workspace;
pub mod tooltip;
pub mod wallet;
pub mod zone;

use leptos::prelude::*;
use wasm_bindgen::JsCast;

/// `cx` — join a base class string with an optional extra class string.
pub(crate) fn cx(base: impl AsRef<str>, extra: Option<&str>) -> String {
    let mut out = base.as_ref().to_string();
    if let Some(extra) = extra {
        if !extra.is_empty() {
            out.push(' ');
            out.push_str(extra);
        }
    }
    out
}

/// `cx3` — join a base class string with two optional extra class strings.
pub(crate) fn cx3(base: impl AsRef<str>, first: Option<&str>, second: Option<&str>) -> String {
    let mut out = cx(base, first);
    if let Some(second) = second {
        if !second.is_empty() {
            out.push(' ');
            out.push_str(second);
        }
    }
    out
}

/// Focus the first focusable descendant of `element` (button, link, input,
/// select, textarea, positive tabindex); falls back to `element` itself.
/// Used by dialog/sheet/dropdown/select content on open.
pub(crate) fn focus_first_focusable(element: &web_sys::Element) {
    const SELECTOR: &str =
        "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";
    if let Ok(Some(candidate)) = element.query_selector(SELECTOR) {
        if let Some(html) = candidate.dyn_ref::<web_sys::HtmlElement>() {
            let _ = html.focus();
            return;
        }
    }
    if let Some(html) = element.dyn_ref::<web_sys::HtmlElement>() {
        let _ = html.focus();
    }
}

// ---------------------------------------------------------------------------
// Inline icons (Lucide geometry, phosphor stroke style). The TS ports import
// lucide-react; drawing the same 24x24 paths keeps the crate dependency-free.
// ---------------------------------------------------------------------------

#[component]
pub fn IconX(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-4 w-4".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <line x1="14" y1="14" x2="10" y2="10" />
            <line x1="10" y1="14" x2="14" y2="10" />
        </svg>
    }
}

#[component]
pub fn IconCheck(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-4 w-4".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <polyline points="20 6 9 17 4 12" />
        </svg>
    }
}

#[component]
pub fn IconCircle(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-2 w-2".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
        >
            <circle class="fill-current" cx="12" cy="12" r="8" />
        </svg>
    }
}

#[component]
pub fn IconChevronDown(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-4 w-4".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <line x1="12" y1="5" x2="12" y2="19" />
            <polyline points="19 12 12 19 5 12" />
        </svg>
    }
}

#[component]
pub fn IconChevronUp(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-4 w-4".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <line x1="12" y1="19" x2="12" y2="5" />
            <polyline points="5 12 12 5 19 12" />
        </svg>
    }
}

#[component]
pub fn IconChevronRight(#[prop(optional, into)] class: Option<String>) -> impl IntoView {
    view! {
        <svg
            class=class.unwrap_or_else(|| "h-4 w-4".to_string())
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <line x1="9" y1="18" x2="15" y2="12" />
            <line x1="15" y1="12" x2="9" y2="6" />
        </svg>
    }
}
