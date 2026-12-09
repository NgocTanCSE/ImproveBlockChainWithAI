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

//! Wallet identity header — port of `wallet-identity.tsx`.

use leptos::prelude::*;

use crate::api::WalletScanResult;
use crate::components::badge::Badge;
use crate::format::format_address;

#[component]
pub fn WalletIdentity(
    result: WalletScanResult,
    #[prop(optional, into)] chain: Option<String>,
    #[prop(optional, into)] label: Option<String>,
) -> impl IntoView {
    let chain = chain.unwrap_or_else(|| "ethereum".to_string());
    let level = result.headline_level.clone();
    let variant = match level.as_str() {
        "CRITICAL" => "critical",
        "HIGH" => "high",
        "MEDIUM" => "medium",
        _ => "low",
    };
    let retained = result.score_retained;
    let assessment_level = if result.assessment_level.is_empty() {
        result.risk_level.clone()
    } else {
        result.assessment_level.clone()
    };
    let assessment_variant = match assessment_level.as_str() {
        "CRITICAL" => "critical",
        "HIGH" => "high",
        "MEDIUM" => "medium",
        _ => "low",
    };
    let score_source = if result.score_source.is_empty() {
        "standing intelligence".to_string()
    } else {
        result.score_source.clone()
    };
    view! {
        <div class="flex flex-wrap items-start justify-between gap-4 rounded-[22px] border border-frame bg-panel px-5 py-4 shadow-[0_18px_50px_-32px_rgba(17,17,20,0.35)] transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_26px_60px_-34px_rgba(17,17,20,0.4)]">
            <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                    <h1 class="font-mono text-[17px] font-semibold tracking-[0.01em] text-phosphor">
                        {label.unwrap_or_else(|| format_address(Some(&result.address), 6))}
                    </h1>
                    <Badge variant=variant>{level.clone()}</Badge>
                    <Badge variant="outline">{chain}</Badge>
                    {if result.blacklisted {
                        view! { <Badge variant="critical">"BLACKLISTED"</Badge> }.into_any()
                    } else {
                        ().into_any()
                    }}
                </div>
                <p class="mt-1.5 break-all font-mono text-[0.72rem] leading-relaxed text-ghost">{result.address.clone()}</p>
                <p class="mt-1.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-dim">
                    {format!(
                        "{} tx · {} features · {} signals",
                        result.transaction_count,
                        result.feature_count,
                        result.detection_count
                    )}
                </p>
            </div>
            <div class="text-right">
                <p class="font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ghost">"Screening risk"</p>
                <p class="mt-1 font-mono text-[36px] leading-none text-hazard-text">
                    {format!("{:.1}", result.headline_score)}
                    <span class="text-[0.85rem] text-ghost">"%"</span>
                </p>
                {if retained {
                    view! {
                        <p class="mt-1.5 flex items-center justify-end gap-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ghost">
                            <span>
                                {format!(
                                    "this scan {:.1}%",
                                    result.assessment_score,
                                )}
                            </span>
                            <Badge variant=assessment_variant>{assessment_level.clone()}</Badge>
                        </p>
                        <p class="mt-1 font-mono text-[0.66rem] text-ghost">
                            {format!("higher standing score kept ({score_source})")}
                        </p>
                    }.into_any()
                } else {
                    view! {
                        <p class="mt-1.5 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ghost">
                            {format!(
                                "stored {:.1} · confidence {:.0}%",
                                result.stored_risk_score,
                                result.confidence * 100.0
                            )}
                        </p>
                    }.into_any()
                }}
            </div>
        </div>
    }
}
