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

/// Form label — small sans, dim phosphor.
#[component]
pub fn Label(
    #[prop(optional, into)] for_id: Option<String>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <label for=for_id class=cx(
            "text-sm font-medium text-dim leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
            class.as_deref(),
        )>
            {children()}
        </label>
    }
}
