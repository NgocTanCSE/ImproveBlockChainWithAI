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
use wasm_bindgen::JsCast;

use super::cx;

fn input_event_value(ev: &web_sys::Event) -> String {
    ev.target()
        .and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok())
        .map(|input| input.value())
        .unwrap_or_default()
}

/// Terminal input — mono, 0-radius, hazard focus ring.
#[component]
pub fn Input(
    #[prop(optional, into)] id: Option<String>,
    #[prop(optional, into)] name: Option<String>,
    #[prop(optional)] r#type: &'static str,
    #[prop(optional, into)] value: Option<String>,
    #[prop(optional, into)] placeholder: Option<String>,
    #[prop(optional)] disabled: Option<bool>,
    #[prop(optional)] readonly: Option<bool>,
    #[prop(optional)] required: Option<bool>,
    #[prop(optional)] autofocus: Option<bool>,
    #[prop(optional, into)] on_change: Option<Callback<String>>,
    #[prop(optional, into)] on_click: Option<Callback<web_sys::MouseEvent>>,
    #[prop(optional, into)] on_keydown: Option<Callback<web_sys::KeyboardEvent>>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    let input_type = if r#type.is_empty() { "text" } else { r#type };
    view! {
        <input
            id=id
            type=input_type
            name=name
            prop:value=move || value.clone().unwrap_or_default()
            placeholder=placeholder
            disabled=disabled.unwrap_or(false)
            readonly=readonly.unwrap_or(false)
            required=required.unwrap_or(false)
            autofocus=autofocus.unwrap_or(false)
            on:input=move |ev: web_sys::Event| {
                if let Some(cb) = &on_change {
                    cb.run(input_event_value(&ev));
                }
            }
            on:click=move |ev: web_sys::MouseEvent| {
                if let Some(cb) = &on_click {
                    cb.run(ev);
                }
            }
            on:keydown=move |ev: web_sys::KeyboardEvent| {
                if let Some(cb) = &on_keydown {
                    cb.run(ev);
                }
            }
            class=cx(
                "terminal-input w-full disabled:opacity-35 disabled:cursor-not-allowed",
                class.as_deref(),
            )
        />
    }
}
