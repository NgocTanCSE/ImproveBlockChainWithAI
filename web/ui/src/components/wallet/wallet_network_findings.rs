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

//! Network findings — clusters, cycles, hubs, bridges and pass-through.

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::badge::Badge;
use crate::components::empty::Empty;
use crate::components::zone::{Zone, ZoneBody};
use crate::format::format_address;

fn metric(label: &str, value: impl std::fmt::Display) -> impl IntoView {
    view! {
        <div class="border border-frame bg-deck px-3 py-2">
            <p class="font-mono text-[0.74rem] uppercase tracking-[0.08em] text-ghost">{label.to_string()}</p>
            <p class="font-mono text-[15px] text-phosphor">{value.to_string()}</p>
        </div>
    }
}

#[component]
pub fn WalletNetworkFindings(network: WalletNetwork) -> impl IntoView {
    let stats = network.stats.clone();
    let analysis = network.analysis.clone();
    let empty = analysis.clusters.is_empty()
        && analysis.cycles.is_empty()
        && analysis.hubs.is_empty()
        && analysis.bridges.is_empty()
        && analysis.pass_through.is_empty();

    view! {
        <div class="flex flex-col gap-3">
            <div class="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-frame bg-frame md:grid-cols-4">
                {metric("Nodes", stats.nodes)}
                {metric("Edges", stats.edges)}
                {metric("Risky nodes", stats.risky_nodes)}
                {metric("Blacklisted", stats.blacklisted_nodes)}
            </div>

            {if empty {
                view! {
                    <Empty message="No network findings for this wallet.".to_string() />
                }.into_any()
            } else {
                view! {
                    <div class="grid gap-3 md:grid-cols-2">
                        <Zone label="CLUSTERS">
                            <ZoneBody class="flex flex-col gap-1">
                                {analysis.clusters.into_iter().map(|cluster| {
                                    let variant = if cluster.blacklisted_count > 0 { "critical" } else { "outline" };
                                    view! {
                                    <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                        <span class="font-mono text-[0.74rem] text-dim">
                                            {format!("Cluster #{}", cluster.id)}
                                        </span>
                                        <span class="font-mono text-[0.7rem] text-ghost">
                                            {format!("{} members · max {:.0}", cluster.size, cluster.max_risk)}
                                        </span>
                                        <Badge variant=variant>
                                            {format!("{} blacklisted", cluster.blacklisted_count)}
                                        </Badge>
                                    </div>
                                    }
                                }).collect_view()}
                            </ZoneBody>
                        </Zone>
                        <Zone label="CYCLES">
                            <ZoneBody class="flex flex-col gap-1">
                                {analysis.cycles.into_iter().map(|cycle| view! {
                                    <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                        <span class="font-mono text-[0.7rem] text-dim">
                                            {format!("{} hops", cycle.hop_count)}
                                        </span>
                                        <span class="font-mono text-[0.7rem] text-phosphor">
                                            {format!("{:.2} ETH", cycle.total_value_eth)}
                                        </span>
                                    </div>
                                }).collect_view()}
                            </ZoneBody>
                        </Zone>
                        <Zone label="HUBS">
                            <ZoneBody class="flex flex-col gap-1">
                                {analysis.hubs.into_iter().map(|hub| view! {
                                    <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                        <span class="font-mono text-[0.7rem] text-dim">
                                            {format!("{} in / {} out", hub.inbound_from, hub.outbound_to)}
                                        </span>
                                        <span class="font-mono text-[0.7rem] text-phosphor">{format!("{:.2} ETH", hub.total_value_eth)}</span>
                                    </div>
                                }).collect_view()}
                            </ZoneBody>
                        </Zone>
                        <Zone label="BRIDGES / PASS-THROUGH">
                            <ZoneBody class="flex flex-col gap-1">
                                {analysis.bridges.into_iter().map(|bridge| view! {
                                    <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                        <a class="-my-1.5 min-w-0 truncate py-1.5 font-mono text-[0.72rem] text-dim transition-colors hover:text-hazard-text"
                                           href=format!("/insights/wallet/{}", bridge.address)
                                           title=bridge.address.clone()>
                                            {format_address(Some(&bridge.address), 6)}
                                        </a>
                                        <span class="shrink-0 whitespace-nowrap font-mono text-[0.7rem] text-ghost">{format!("{} disconnects", bridge.disconnects)}</span>
                                    </div>
                                }).collect_view()}
                                {analysis.pass_through.into_iter().map(|pass| view! {
                                    <div class="flex items-center justify-between gap-2 border-b border-hair py-1.5 last:border-b-0">
                                        <a class="-my-1.5 min-w-0 truncate py-1.5 font-mono text-[0.72rem] text-dim transition-colors hover:text-hazard-text"
                                           href=format!("/insights/wallet/{}", pass.address)
                                           title=pass.address.clone()>
                                            {format_address(Some(&pass.address), 6)}
                                        </a>
                                        <span class="shrink-0 whitespace-nowrap font-mono text-[0.7rem] text-ghost">{format!("ratio {:.2}", pass.ratio)}</span>
                                    </div>
                                }).collect_view()}
                            </ZoneBody>
                        </Zone>
                    </div>
                }.into_any()
            }}
        </div>
    }
}
