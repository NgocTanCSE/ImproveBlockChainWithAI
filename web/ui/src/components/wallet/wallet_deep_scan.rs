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

//! Deep-scan findings — cycles, risk indicators, trace-back sources.

use leptos::prelude::*;

use crate::api::WalletDeepScan;
use crate::components::badge::Badge;
use crate::components::empty::Empty;
use crate::components::zone::{Zone, ZoneBody};

#[component]
pub fn WalletDeepScan(details: Option<WalletDeepScan>) -> impl IntoView {
    let Some(scan) = details else {
        return view! {
            <Empty message="No deep scan has been recorded for this wallet.".to_string() />
        }
        .into_any();
    };

    let cycles = scan.cycles.clone().unwrap_or_default();
    let indicators: Vec<(String, bool)> = scan
        .risk_indicators
        .as_ref()
        .map(|map| {
            map.iter()
                .map(|(key, value)| {
                    let truthy = match value {
                        serde_json::Value::Bool(value) => *value,
                        serde_json::Value::Null => false,
                        serde_json::Value::Number(value) => value.as_f64().unwrap_or(0.0) != 0.0,
                        serde_json::Value::String(value) => !value.is_empty(),
                        serde_json::Value::Array(value) => !value.is_empty(),
                        serde_json::Value::Object(value) => !value.is_empty(),
                    };
                    (key.clone(), truthy)
                })
                .collect()
        })
        .unwrap_or_default();
    let sources = scan
        .trace_back
        .as_ref()
        .and_then(|trace| trace.primary_sources.clone())
        .unwrap_or_default();
    let summary = scan.summary.clone();
    let cycle_count = cycles.len();
    let indicator_count = indicators.iter().filter(|(_, on)| *on).count();
    let cycle_variant = if scan.cycle_detected.unwrap_or(false) {
        "critical"
    } else {
        "outline"
    };

    view! {
        <div class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center gap-2">
                <Badge variant=cycle_variant>
                    {if scan.cycle_detected.unwrap_or(false) { "cycle detected" } else { "no cycle" }}
                </Badge>
                <Badge variant="outline">{format!("{} cycles", cycle_count)}</Badge>
                <Badge variant="outline">{format!("{} indicators", indicator_count)}</Badge>
            </div>

            {summary.map(|text| view! {
                <p class="border-l-2 border-hair pl-3 text-[12.5px] leading-relaxed text-dim">{text}</p>
            })}

            <div class="grid gap-3 md:grid-cols-2">
                <Zone label="CYCLES">
                    <ZoneBody class="flex flex-col gap-1">
                        {if cycles.is_empty() {
                            view! { <p class="text-[12px] text-ghost">"No return cycles."</p> }.into_any()
                        } else {
                            cycles.clone().into_iter().map(|cycle| view! {
                                <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                    <span class="font-mono text-[0.72rem] text-dim">
                                        {cycle.counterparty.clone().unwrap_or_else(|| "unknown".to_string())}
                                    </span>
                                    <span class="font-mono text-[0.7rem] text-ghost">
                                        {format!("{:.0}s", cycle.time_diff_seconds.unwrap_or(0.0))}
                                    </span>
                                </div>
                            }).collect_view().into_any()
                        }}
                    </ZoneBody>
                </Zone>
                <Zone label="RISK INDICATORS">
                    <ZoneBody class="flex flex-col gap-1">
                        {if indicators.is_empty() {
                            view! { <p class="text-[12px] text-ghost">"No indicators."</p> }.into_any()
                        } else {
                            indicators.clone().into_iter().map(|(key, on)| {
                                let if_on = if on { "critical" } else { "outline" };
                                view! {
                                <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                    <span class="font-mono text-[0.72rem] text-dim">{key.replace('_', " ")}</span>
                                    <Badge variant=if_on>
                                        {if on { "on" } else { "off" }}
                                    </Badge>
                                </div>
                                }
                            }).collect_view().into_any()
                        }}
                    </ZoneBody>
                </Zone>
            </div>

            <Zone label="TRACE BACK">
                <ZoneBody class="flex flex-col gap-1">
                    {if sources.is_empty() {
                        view! { <p class="text-[12px] text-ghost">"No traced sources."</p> }.into_any()
                    } else {
                        sources.clone().into_iter().map(|(address, value)| view! {
                            <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                <span class="break-all font-mono text-[0.7rem] text-dim">{address}</span>
                                <span class="font-mono text-[0.7rem] text-phosphor">{format!("{value:.4} ETH")}</span>
                            </div>
                        }).collect_view().into_any()
                    }}
                </ZoneBody>
            </Zone>
        </div>
    }
    .into_any()
}
