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

/// Razor data table — 1px hairline grid, sentence-case headers.
/// The outer wrapper gives the scroll frame; `Table` itself renders the
/// `<table>` with `data-table` styling.

#[component]
pub fn Table(#[prop(optional, into)] class: Option<String>, children: Children) -> impl IntoView {
    view! {
        <div class="data-table-frame w-full min-w-0 max-w-full">
            <div class="data-table-wrap relative w-full min-w-0 max-w-full overflow-x-auto">
                <table class=cx("data-table", class.as_deref())>
                    {children()}
                </table>
            </div>
        </div>
    }
}

#[component]
pub fn TableHeader(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <thead class=cx("[&_tr]:border-b", class.as_deref())>{children()}</thead>
    }
}

#[component]
pub fn TableBody(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <tbody class=cx("[&_tr:last-child]:border-0", class.as_deref())>{children()}</tbody>
    }
}

#[component]
pub fn TableFooter(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <tfoot class=cx(
            "border-t border-frame bg-elev font-sans text-[12px] font-medium text-dim [&>tr]:last:border-b-0",
            class.as_deref(),
        )>
            {children()}
        </tfoot>
    }
}

#[component]
pub fn TableRow(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <tr class=cx("border-b border-hair transition-colors hover:bg-elev/40", class.as_deref())>
            {children()}
        </tr>
    }
}

#[component]
pub fn TableHead(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <th class=cx(
            "px-3 py-2 text-left font-sans text-[12px] font-medium tracking-normal text-ghost whitespace-nowrap [&:has([role=checkbox])]:pr-0",
            class.as_deref(),
        )>
            {children()}
        </th>
    }
}

#[component]
pub fn TableCell(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <td class=cx("px-2.5 py-1.5 align-middle [&:has([role=checkbox])]:pr-0", class.as_deref())>
            {children()}
        </td>
    }
}

#[component]
pub fn TableCaption(
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <caption class=cx("mt-3 text-left font-sans text-[12px] text-ghost", class.as_deref())>
            {children()}
        </caption>
    }
}
