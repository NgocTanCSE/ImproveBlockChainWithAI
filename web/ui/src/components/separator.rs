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

/// Mechanical separator — 1px `--frame` line, 0-radius.
/// `orientation`: "horizontal" (default) | "vertical"; `decorative`: maps to
/// `aria-hidden` when true.
#[component]
pub fn Separator(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] orientation: &'static str,
    #[prop(optional)] decorative: Option<bool>,
) -> impl IntoView {
    let orient_horizontal = orientation != "vertical";
    let classes = cx(
        if orient_horizontal {
            "shrink-0 bg-frame h-[1px] w-full"
        } else {
            "shrink-0 bg-frame h-full w-[1px]"
        },
        class.as_deref(),
    );
    view! {
        <div
            role="separator"
            attr:aria-orientation=if orient_horizontal { "horizontal" } else { "vertical" }
            attr:aria-hidden=if decorative.unwrap_or(true) { "true" } else { "false" }
            class=classes
        ></div>
    }
}
