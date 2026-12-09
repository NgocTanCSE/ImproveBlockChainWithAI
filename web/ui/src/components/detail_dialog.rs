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
use super::dialog::{Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle};

/// DetailDialog — inline content popup. Keeps the user on the current screen
/// instead of navigating to a route. Monochrome / hazard only, 0-radius, no
/// shadow.
///
/// Controlled: `open` + `on_close` (fires only when the dialog requests to
/// close — overlay click, X, or Esc).
#[component]
pub fn DetailDialog(
    open: bool,
    on_close: Callback<()>,
    title: ChildrenFn,
    #[prop(optional)] subtitle: Option<ChildrenFn>,
    children: ChildrenFn,
) -> impl IntoView {
    view! {
        <Dialog
            open=open
            on_open_change=Callback::new(move |next: bool| {
                if !next {
                    on_close.run(());
                }
            })
        >
            <DialogContent class="wallet-dialog max-w-2xl border-hair bg-panel p-5 text-phosphor">
                <div class="flex flex-col space-y-1.5 text-center sm:text-left">
                    <h2 class="font-sans text-[16px] font-semibold normal-case tracking-normal text-phosphor">
                        {title()}
                    </h2>
                    {match subtitle.clone() {
                        Some(subtitle) => view! {
                            <p class="font-mono text-[11.5px] normal-case tracking-normal text-ghost">
                                {subtitle()}
                            </p>
                        }
                        .into_any(),
                        None => ().into_any(),
                    }}
                </div>
                <div class="max-h-[60vh] overflow-y-auto text-[13px] text-dim">
                    {children()}
                </div>
            </DialogContent>
        </Dialog>
    }
}

/// DetailRow — label/value pair inside a DetailDialog body.
#[component]
pub fn DetailRow(
    label: Children,
    value: Children,
    #[prop(optional)] hazard: Option<bool>,
) -> impl IntoView {
    let hazard = hazard.unwrap_or(false);
    view! {
        <div class="flex items-start justify-between gap-4 border-b border-hair py-1.5 last:border-b-0">
            <span class="shrink-0 uppercase tracking-[0.06em] text-ghost">
                {label()}
            </span>
            <span class=if hazard { "text-right text-hazard-text break-all" } else { "text-right text-phosphor break-all" }>
                {value()}
            </span>
        </div>
    }
}
