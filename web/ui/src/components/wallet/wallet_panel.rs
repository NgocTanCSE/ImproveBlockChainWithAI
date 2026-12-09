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

//! Wallet risk panel — port of `wallet-panel.tsx` (signal breakdown).

use leptos::prelude::*;

use crate::api::WalletScanResult;
use crate::components::{
    badge::Badge,
    zone::{Zone, ZoneBody},
};

fn signal_row(
    label: String,
    detected: bool,
    confidence: f64,
    reasons: Vec<String>,
) -> impl IntoView {
    let detail = if reasons.is_empty() {
        "—".to_string()
    } else {
        reasons.join(" · ")
    };
    view! {
        <div class="flex items-start justify-between gap-4 border-b border-hair py-2 last:border-b-0">
            <div class="min-w-0">
                <p class="font-mono text-[0.72rem] uppercase tracking-[0.04em] text-phosphor">
                    {label}
                </p>
                <p class="mt-0.5 break-words text-[12.5px] leading-relaxed text-ghost">{detail}</p>
            </div>
            <Badge variant=if detected { "critical" } else { "outline" }>
                {if detected { format!("{:.0}%", confidence * 100.0) } else { "clear".to_string() }}
            </Badge>
        </div>
    }
}

#[component]
pub fn WalletPanel(result: WalletScanResult) -> impl IntoView {
    let breakdown = result
        .details
        .as_ref()
        .and_then(|details| details.breakdown.clone());
    let money = breakdown
        .as_ref()
        .map(|value| value.money_laundering.clone());
    let wash = breakdown.as_ref().map(|value| value.wash_trading.clone());
    let scam = breakdown.as_ref().map(|value| value.scam.clone());
    let ml = breakdown.as_ref().map(|value| value.ml_prediction.clone());

    view! {
        <Zone label="RISK BREAKDOWN">
            <ZoneBody class="flex flex-col">
                {match money {
                    Some(signal) => signal_row(
                        "Money laundering".to_string(),
                        signal.detected,
                        signal.confidence,
                        signal.reasons.clone(),
                    ).into_any(),
                    None => ().into_any(),
                }}
                {match wash {
                    Some(signal) => signal_row(
                        "Wash trading".to_string(),
                        signal.detected,
                        signal.confidence,
                        signal.reasons.clone(),
                    ).into_any(),
                    None => ().into_any(),
                }}
                {match scam {
                    Some(signal) => signal_row(
                        "Scam behaviour".to_string(),
                        signal.detected,
                        signal.confidence,
                        signal.reasons.clone(),
                    ).into_any(),
                    None => ().into_any(),
                }}
                {match ml {
                    Some(ml) => view! {
                        <div class="flex items-start justify-between gap-4 border-b border-hair py-2 last:border-b-0">
                            <div class="min-w-0">
                                <p class="font-mono text-[0.72rem] uppercase tracking-[0.04em] text-phosphor">
                                    "ML prediction"
                                </p>
                                <p class="mt-0.5 break-words text-[12.5px] leading-relaxed text-ghost">
                                    {ml.ml_reason.clone().unwrap_or_else(|| "No model reason".to_string())}
                                </p>
                            </div>
                            <Badge variant=if ml.ml_available { "secondary" } else { "outline" }>
                                {format!("{:.1}", ml.ml_score)}
                            </Badge>
                        </div>
                    }.into_any(),
                    None => ().into_any(),
                }}
            </ZoneBody>
        </Zone>
    }
}
