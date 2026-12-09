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

/// ZONE — the ONLY container primitive in Sentinel.
/// A 1px-framed compartment with an ASCII label tab, 0-radius,
/// no shadow, no elevation.
///
/// `header` replaces the whole label bar. `framed` keeps the `[ LABEL ]`
/// framing (nested zones drop it).
#[component]
pub fn Zone(
    #[prop(optional, into)] label: Option<String>,
    #[prop(optional)] meta: Option<Children>,
    #[prop(optional)] header: Option<Children>,
    #[prop(optional)] framed: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let framed = framed.unwrap_or(true);
    view! {
        <div
            class=cx("zone rounded-none", class.as_deref())
            attr:data-framed=if framed { "true" } else { "false" }
        >
            {match header {
                Some(header) => view! { <div class="zone-head">{header()}</div> }.into_any(),
                None => match label {
                    Some(label) => view! {
                        <div class="zone-head">
                            <span class="zone-label">
                                {label}
                                {match meta {
                                    Some(meta) => view! { <span class="opacity-70">{meta()}</span> }.into_any(),
                                    None => ().into_any(),
                                }}
                            </span>
                        </div>
                    }
                    .into_any(),
                    None => ().into_any(),
                },
            }}
            {children()}
        </div>
    }
}

#[component]
pub fn ZoneBody(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <div class=cx("zone-body min-h-0", class.as_deref())>{children()}</div>
    }
}

/// ZoneGrid — one divided strip (KPI ribbon, metrics).
#[component]
pub fn ZoneGrid(
    #[prop(optional)] cols: Option<i64>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let cols_class = match cols {
        Some(2) => "grid-cols-2",
        Some(3) => "grid-cols-1 sm:grid-cols-3",
        Some(4) => "grid-cols-2 md:grid-cols-4",
        Some(5) => "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5",
        _ => "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
    };
    view! {
        <div class=cx(format!("kpi-strip {cols_class}"), class.as_deref())>{children()}</div>
    }
}

/// ZoneCell — one tile inside a ZoneGrid. `span` > 1 spans columns.
#[component]
pub fn ZoneCell(
    #[prop(optional)] span: Option<i64>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    let span_class = match span {
        Some(span) if span != 1 => format!("col-span-{span}"),
        _ => String::new(),
    };
    view! {
        <div class=cx("min-h-0 min-w-0", (!span_class.is_empty()).then_some(span_class.as_str()))>{children()}</div>
    }
}
