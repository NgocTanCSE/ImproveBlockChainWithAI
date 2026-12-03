//! Neural verdict card — factors derived from the scan payload.

use leptos::prelude::*;

use crate::api::WalletScanResult;
use crate::components::badge::Badge;
use crate::components::wallet::wallet_analytics::{build_verdict_factors, recommended_action};

#[component]
pub fn WalletVerdict(result: WalletScanResult) -> impl IntoView {
    let factors = build_verdict_factors(&result);
    let action = recommended_action(&result.headline_level, result.blacklisted);
    let insight = result.ai_insight.clone();
    let action_variant = if action.as_str() == "BLOCK_WALLET" {
        "critical"
    } else if action.as_str() == "ESCALATE" {
        "high"
    } else {
        "outline"
    };

    view! {
        <div class="flex flex-col gap-3 border border-frame bg-panel p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p class="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ghost">"Neural verdict"</p>
                    <h2 class="mt-0.5 font-mono text-lg uppercase tracking-[0.04em] text-phosphor">
                        {result.headline_level.clone()}
                    </h2>
                </div>
                <Badge variant=action_variant>
                    {action.as_str()}
                </Badge>
            </div>

            {insight.map(|text| view! {
                <p class="border-l-2 border-hair pl-3 text-[12.5px] leading-relaxed text-dim">{text}</p>
            })}

            <div class="flex flex-col">
                {factors.into_iter().map(|factor| {
                    let tone = if factor.impact >= 80 { "critical" } else if factor.impact >= 50 { "high" } else { "outline" };
                    view! {
                        <div class="flex items-start justify-between gap-3 border-b border-hair py-2 last:border-b-0">
                            <div class="min-w-0">
                                <p class="text-[12.5px] text-phosphor">{factor.label.clone()}</p>
                                {factor.detail.map(|detail| view! {
                                    <p class="mt-0.5 break-words text-[11px] leading-relaxed text-ghost">{detail}</p>
                                })}
                            </div>
                            <div class="flex shrink-0 items-center gap-2">
                                <span class="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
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
