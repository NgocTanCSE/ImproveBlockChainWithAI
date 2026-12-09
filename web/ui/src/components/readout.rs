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

/// READOUT — massive mono numeral. The macro-typography of telemetry.
#[component]
pub fn Readout(
    value: String,
    #[prop(optional, into)] unit: Option<String>,
    #[prop(optional)] tone: &'static str,
    #[prop(optional)] mono: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    let tone = if tone.is_empty() { "default" } else { tone };
    let color = if tone == "hazard" {
        "text-hazard-text"
    } else if tone == "dim" {
        "text-dim"
    } else {
        "text-phosphor"
    };
    let font = if mono.unwrap_or(true) {
        "font-mono"
    } else {
        "font-sans font-black"
    };
    let unit_color = if tone == "hazard" {
        "text-hazard-muted"
    } else {
        "text-ghost"
    };
    view! {
        <div class=cx("flex items-baseline gap-1", class.as_deref())>
            <span class=format!(
                "readout {font} {color} leading-none",
            )>
                {value}
            </span>
            {match unit {
                Some(unit) => view! {
                    <span class=format!("text-[0.65rem] font-mono uppercase tracking-wider {unit_color}")>
                        {unit}
                    </span>
                }.into_any(),
                None => ().into_any(),
            }}
        </div>
    }
}
