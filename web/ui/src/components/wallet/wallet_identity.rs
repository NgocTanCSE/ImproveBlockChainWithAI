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
    view! {
        <div class="flex flex-wrap items-start justify-between gap-4 border border-frame bg-panel px-4 py-3">
            <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                    <h1 class="font-mono text-[15px] font-semibold tracking-[0.02em] text-phosphor">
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
                <p class="mt-1 break-all font-mono text-[0.62rem] text-ghost">{result.address.clone()}</p>
                <p class="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-dim">
                    {format!(
                        "{} tx · {} features · {} signals",
                        result.transaction_count,
                        result.feature_count,
                        result.detection_count
                    )}
                </p>
            </div>
            <div class="text-right">
                <p class="font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ghost">"Headline risk"</p>
                <p class="font-mono text-[32px] leading-none text-hazard-text">
                    {format!("{:.1}", result.headline_score)}
                    <span class="text-[0.8rem] text-ghost">"%"</span>
                </p>
                <p class="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                    {format!(
                        "stored {:.1} · confidence {:.0}%",
                        result.stored_risk_score,
                        result.confidence * 100.0
                    )}
                </p>
            </div>
        </div>
    }
}
