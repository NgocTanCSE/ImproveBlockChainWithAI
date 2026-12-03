//! Counterparty mix — derived from `wallet_analytics::build_counterparty_mix`.

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::badge::Badge;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::wallet::wallet_analytics::build_counterparty_mix;

#[component]
pub fn WalletCounterpartyMix(network: WalletNetwork) -> impl IntoView {
    let mix = build_counterparty_mix(&network);
    let totals = mix.totals.clone();
    let exposure = mix.exposure.clone();
    let concentration = mix.concentration.clone();
    let composition = mix.composition.clone();

    view! {
        <div class="flex flex-col gap-4">
            <div class="grid grid-cols-2 gap-px border border-frame bg-frame md:grid-cols-4">
                <div class="bg-panel px-3 py-2">
                    <p class="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">"Inflow"</p>
                    <p class="font-mono text-[18px] text-phosphor">{format!("{:.4}", totals.in_eth)}</p>
                </div>
                <div class="bg-panel px-3 py-2">
                    <p class="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">"Outflow"</p>
                    <p class="font-mono text-[18px] text-phosphor">{format!("{:.4}", totals.out_eth)}</p>
                </div>
                <div class="bg-panel px-3 py-2">
                    <p class="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">"Counterparties"</p>
                    <p class="font-mono text-[18px] text-phosphor">{totals.counterparties}</p>
                </div>
                <div class="bg-panel px-3 py-2">
                    <p class="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">"Top-1 share"</p>
                    <p class="font-mono text-[18px] text-phosphor">{format!("{:.1}%", concentration.top1 * 100.0)}</p>
                </div>
            </div>

            <div class="flex flex-wrap gap-2 font-mono text-[0.6rem] uppercase tracking-[0.06em]">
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
                        <TableHead>"In"</TableHead>
                        <TableHead>"Out"</TableHead>
                        <TableHead>"Share"</TableHead>
                        <TableHead>"Risk"</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {mix.rows.into_iter().map(|row| {
                        let risk_variant = if row.risk_score >= 70.0 { "critical" } else if row.risk_score >= 50.0 { "high" } else { "outline" };
                        view! {
                            <TableRow>
                                <TableCell>
                                    <a class="font-mono text-[0.65rem] text-dim underline-offset-2 hover:text-phosphor hover:underline"
                                       href=format!("/insights/wallet/{}", row.address)>
                                        {row.label.clone().unwrap_or_else(|| row.address.clone())}
                                    </a>
                                </TableCell>
                                <TableCell><span class="text-[11px] text-ghost">{row.entity_type.clone()}</span></TableCell>
                                <TableCell><span class="font-mono text-[0.6rem] uppercase text-dim">{row.direction.as_str()}</span></TableCell>
                                <TableCell><span class="font-mono text-[0.65rem] text-phosphor">{format!("{:.4}", row.in_eth)}</span></TableCell>
                                <TableCell><span class="font-mono text-[0.65rem] text-phosphor">{format!("{:.4}", row.out_eth)}</span></TableCell>
                                <TableCell><span class="font-mono text-[0.65rem] text-dim">{format!("{:.1}%", row.share * 100.0)}</span></TableCell>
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
                    <span class="border border-frame bg-deck px-2 py-1 font-mono text-[0.58rem] uppercase tracking-[0.05em] text-ghost">
                        {item.entity_type}
                        <span class="ml-1 text-dim">{format!("{} / {:.2}", item.count, item.value_eth)}</span>
                    </span>
                }).collect_view()}
            </div>
        </div>
    }
}
