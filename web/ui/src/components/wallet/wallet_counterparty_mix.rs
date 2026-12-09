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

//! Counterparty mix — derived from `wallet_analytics::build_counterparty_mix`.

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::badge::Badge;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::wallet::wallet_analytics::build_counterparty_mix;
use crate::components::zone::{Zone, ZoneBody};
use crate::format::format_address;

#[component]
pub fn WalletCounterpartyMix(network: WalletNetwork) -> impl IntoView {
    let mix = build_counterparty_mix(&network);
    let totals = mix.totals.clone();
    let exposure = mix.exposure.clone();
    let concentration = mix.concentration.clone();
    let composition = mix.composition.clone();

    view! {
        <Zone label="COUNTERPARTY MIX">
            <ZoneBody class="flex flex-col gap-4">
                <div class="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-frame bg-frame md:grid-cols-4">
                    <div class="bg-panel px-4 py-3">
                        <p class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Inflow"</p>
                        <p class="mt-1 font-mono text-[19px] text-phosphor">{format!("{:.4}", totals.in_eth)}</p>
                    </div>
                    <div class="bg-panel px-4 py-3">
                        <p class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Outflow"</p>
                        <p class="mt-1 font-mono text-[19px] text-phosphor">{format!("{:.4}", totals.out_eth)}</p>
                    </div>
                    <div class="bg-panel px-4 py-3">
                        <p class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Counterparties"</p>
                        <p class="mt-1 font-mono text-[19px] text-phosphor">{totals.counterparties}</p>
                    </div>
                    <div class="bg-panel px-4 py-3">
                        <p class="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ghost">"Top-1 share"</p>
                        <p class="mt-1 font-mono text-[19px] text-phosphor">{format!("{:.1}%", concentration.top1 * 100.0)}</p>
                    </div>
                </div>

                <div class="flex flex-wrap gap-2 font-mono text-[0.68rem] uppercase tracking-[0.06em]">
                    <Badge variant="critical">{format!("{} risky ({} ETH)", exposure.risky_count, exposure.risky_value_eth)}</Badge>
                    <Badge variant="outline">{format!("{} blacklisted", exposure.blacklist_count)}</Badge>
                    <Badge variant="outline">{format!("{} invalid", exposure.invalid_count)}</Badge>
                    <Badge variant="outline">{format!("{} sinks", exposure.sink_count)}</Badge>
                    <Badge variant="outline">{format!("HHI {:.3}", concentration.hhi)}</Badge>
                </div>

                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>"Counterparty"</TableHead>
                            <TableHead>"Type"</TableHead>
                            <TableHead>"Direction"</TableHead>
                            <TableHead class="txt-right">"In"</TableHead>
                            <TableHead class="txt-right">"Out"</TableHead>
                            <TableHead class="txt-right">"Share"</TableHead>
                            <TableHead>"Risk"</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {mix.rows.into_iter().map(|row| {
                            let risk_variant = if row.risk_score >= 70.0 { "critical" } else if row.risk_score >= 50.0 { "high" } else { "outline" };
                            let display = row.label.clone().unwrap_or_else(|| format_address(Some(&row.address), 6));
                            view! {
                                <TableRow>
                                    <TableCell>
                                        <a class="whitespace-nowrap font-mono text-[0.72rem] text-dim underline-offset-2 hover:text-phosphor hover:underline"
                                           href=format!("/insights/wallet/{}", row.address)
                                           title=row.address.clone()>
                                            {display}
                                        </a>
                                    </TableCell>
                                    <TableCell><span class="whitespace-nowrap text-[12px] text-ghost">{row.entity_type.clone()}</span></TableCell>
                                    <TableCell><span class="whitespace-nowrap font-mono text-[0.68rem] uppercase text-dim">{row.direction.as_str()}</span></TableCell>
                                    <TableCell class="txt-right"><span class="whitespace-nowrap font-mono text-[0.72rem] text-phosphor">{format!("{:.4}", row.in_eth)}</span></TableCell>
                                    <TableCell class="txt-right"><span class="whitespace-nowrap font-mono text-[0.72rem] text-phosphor">{format!("{:.4}", row.out_eth)}</span></TableCell>
                                    <TableCell class="txt-right"><span class="whitespace-nowrap font-mono text-[0.72rem] text-dim">{format!("{:.1}%", row.share * 100.0)}</span></TableCell>
                                    <TableCell>
                                        <Badge variant=risk_variant>
                                            {format!("{:.0}", row.risk_score)}
                                        </Badge>
                                    </TableCell>
                                </TableRow>
                            }
                        }).collect_view()}
                    </TableBody>
                </Table>

                <div class="flex flex-wrap gap-2">
                    {composition.into_iter().map(|item| view! {
                        <span class="rounded-full border border-frame bg-deck px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.05em] text-ghost">
                            {item.entity_type}
                            <span class="ml-1 text-dim">{format!("{} / {:.2}", item.count, item.value_eth)}</span>
                        </span>
                    }).collect_view()}
                </div>
            </ZoneBody>
        </Zone>
    }
}
