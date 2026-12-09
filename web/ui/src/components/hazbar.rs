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

/// HAZBAR — horizontal hazard fill for risk / progress / SLO burn.
#[component]
pub fn Hazbar(
    value: f64,
    #[prop(optional)] max: Option<f64>,
    #[prop(optional, into)] label: Option<String>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    let max = max.unwrap_or(100.0);
    let pct = (value / max * 100.0).clamp(0.0, 100.0);
    let pct_text = format!("{:.0}%", pct);
    view! {
        <div class=cx("space-y-1", class.as_deref())>
            {match label {
                Some(label) => view! {
                    <div class="flex items-center justify-between">
                        <span class="font-mono text-[0.625rem] uppercase tracking-[0.06em] text-ghost">
                            {label}
                        </span>
                        <span class="font-mono text-[0.625rem] text-dim">{pct_text}</span>
                    </div>
                }
                .into_any(),
                None => ().into_any(),
            }}
            <div class="h-1 bg-hair overflow-hidden">
                <div class="h-full bg-hazard" style=format!("width: {pct}%")></div>
            </div>
        </div>
    }
}
