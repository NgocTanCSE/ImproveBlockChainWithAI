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

pub const BADGE_BASE_CLASS: &str =
    "inline-flex items-center gap-1 px-1.5 py-0.5 font-mono font-semibold text-[11px] normal-case tracking-normal border shrink-0";

/// Variant → phosphor tag class map (ports `badgeVariants` from cva).
pub fn badge_variant_class(variant: &str) -> &'static str {
    match variant {
        "default" | "destructive" | "critical" => "tag-critical",
        "secondary" | "high" => "tag-high",
        "outline" => "tag-neutral",
        "medium" => "tag-medium",
        "low" | "safe" | "info" => "tag-safe",
        "live" => "tag-live",
        _ => "tag-neutral",
    }
}

/// Full badge class string for a variant (base + variant class).
pub fn badge_class(variant: &str, extra: Option<&str>) -> String {
    cx(
        &format!("{BADGE_BASE_CLASS} {}", badge_variant_class(variant)),
        extra,
    )
}

/// Phosphor tag — severity / status marker. Monochrome + hazard only.
#[component]
pub fn Badge(
    #[prop(optional)] variant: &'static str,
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional, into)] id: Option<String>,
    #[prop(optional, into)] title: Option<String>,
    children: Children,
) -> impl IntoView {
    let variant = if variant.is_empty() {
        "default"
    } else {
        variant
    };
    view! {
        <div id=id title=title class=badge_class(variant, class.as_deref())>
            {children()}
        </div>
    }
}
