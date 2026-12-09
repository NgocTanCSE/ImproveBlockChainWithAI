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

//! Neural verdict card — factors derived from the scan payload.

use leptos::prelude::*;

use crate::api::WalletScanResult;
use crate::components::badge::Badge;
use crate::components::wallet::wallet_analytics::{build_verdict_factors, recommended_action};

#[component]
pub fn WalletVerdict(result: WalletScanResult) -> impl IntoView {
    let factors = build_verdict_factors(&result);
    // Prefer the server's policy action: recomputing it here from the level
    // alone could disagree with what screening actually does (e.g. blacklist).
    let action = if result.recommended_action.trim().is_empty() {
        recommended_action(&result.headline_level, result.blacklisted)
            .as_str()
            .to_string()
    } else {
        result.recommended_action.trim().to_uppercase()
    };
    let insight = result.ai_insight.clone();
    let action_variant = if action.as_str() == "BLOCK_WALLET" {
        "critical"
    } else if action.as_str() == "ESCALATE" {
        "high"
    } else {
        "outline"
    };

    view! {
        <div class="flex flex-col gap-3 rounded-[22px] border border-frame bg-panel p-5 shadow-[0_18px_50px_-32px_rgba(17,17,20,0.35)] transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_26px_60px_-34px_rgba(17,17,20,0.4)]">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p class="font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ghost">"Neural verdict"</p>
                    <h2 class="mt-0.5 font-mono text-lg uppercase tracking-[0.04em] text-phosphor">
                        {result.headline_level.clone()}
                    </h2>
                </div>
                <Badge variant=action_variant>
                    {action.clone()}
                </Badge>
            </div>

            {insight.map(|text| view! {
                <p class="border-l-2 border-hair pl-3 text-[13px] leading-relaxed text-dim">{text}</p>
            })}

            <div class="flex flex-col">
                {factors.into_iter().map(|factor| {
                    let tone = if factor.impact >= 80 { "critical" } else if factor.impact >= 50 { "high" } else { "outline" };
                    view! {
                        <div class="flex items-start justify-between gap-3 border-b border-hair py-2.5 last:border-b-0">
                            <div class="min-w-0">
                                <p class="text-[13px] text-phosphor">{factor.label.clone()}</p>
                                {factor.detail.map(|detail| view! {
                                    <p class="mt-0.5 break-words text-[12px] leading-relaxed text-ghost">{detail}</p>
                                })}
                            </div>
                            <div class="flex shrink-0 items-center gap-2">
                                <span class="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ghost">
                                    {factor.source.as_str()}
                                </span>
                                <Badge variant=tone>{format!("{}", factor.impact)}</Badge>
                            </div>
                        </div>
                    }
                }).collect_view()}
            </div>
        </div>
    }
}
