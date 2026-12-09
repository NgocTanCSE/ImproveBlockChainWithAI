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

/// EMPTY — framed empty state inside a zone.
#[component]
pub fn Empty(
    message: String,
    #[prop(optional)] action: Option<Children>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    view! {
        <div class=cx("flex flex-col items-center justify-center gap-3 py-10 text-center", class.as_deref())>
            <p class="max-w-sm text-[13px] leading-relaxed text-ghost">{message}</p>
            {match action {
                Some(action) => view! { <div>{action()}</div> }.into_any(),
                None => ().into_any(),
            }}
        </div>
    }
}
