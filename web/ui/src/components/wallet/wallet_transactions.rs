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

//! Wallet transaction table.

use leptos::prelude::*;

use crate::api::{WalletTransaction, WalletTransactionDirection};
use crate::components::badge::Badge;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::zone::{Zone, ZoneBody};
use crate::format::{format_address, format_date_time};

#[component]
pub fn WalletTransactions(
    transactions: Vec<WalletTransaction>,
    #[prop(optional)] limit: Option<usize>,
) -> impl IntoView {
    let limit = limit.unwrap_or(usize::MAX);
    let rows: Vec<WalletTransaction> = transactions.into_iter().take(limit).collect();
    view! {
        <Zone label="TRANSACTIONS">
            <ZoneBody class="p-0">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>"Direction"</TableHead>
                            <TableHead>"Counterparty"</TableHead>
                            <TableHead class="txt-right">"Value"</TableHead>
                            <TableHead>"Risk"</TableHead>
                            <TableHead class="hidden sm:table-cell">"Block"</TableHead>
                            <TableHead>"Time"</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.into_iter().map(|tx| {
                            let sent = matches!(&tx.direction, WalletTransactionDirection::Sent);
                            let direction_class = if sent { "text-hazard-text" } else { "text-phosphor" };
                            let risk_variant = if tx.counterparty_risk >= 70.0 { "critical" } else if tx.counterparty_risk >= 50.0 { "high" } else { "outline" };
                            let display = tx.counterparty_label.clone().unwrap_or_else(|| format_address(Some(&tx.counterparty), 6));
                            view! {
                                <TableRow>
                                    <TableCell>
                                        <span class=format!("whitespace-nowrap font-mono text-[0.72rem] uppercase {direction_class}")>
                                            {if sent { "sent" } else { "received" }}
                                        </span>
                                    </TableCell>
                                    <TableCell>
                                        <a class="whitespace-nowrap font-mono text-[0.74rem] text-dim underline-offset-2 hover:text-phosphor hover:underline"
                                           href=format!("/insights/wallet/{}", tx.counterparty)
                                           title=tx.counterparty.clone()>
                                            {display}
                                        </a>
                                    </TableCell>
                                    <TableCell class="txt-right">
                                        <span class="whitespace-nowrap font-mono text-[0.74rem] text-phosphor">{format!("{:.4}", tx.value_eth)}</span>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant=risk_variant>
                                            {format!("{:.0}", tx.counterparty_risk)}
                                        </Badge>
                                    </TableCell>
                                    <TableCell class="hidden sm:table-cell">
                                        <span class="whitespace-nowrap font-mono text-[0.72rem] text-ghost">{tx.block_number}</span>
                                    </TableCell>
                                    <TableCell>
                                        <span class="whitespace-nowrap font-mono text-[0.72rem] text-ghost">
                                            {format_date_time(tx.timestamp.as_deref())}
                                        </span>
                                    </TableCell>
                                </TableRow>
                            }
                        }).collect_view()}
                    </TableBody>
                </Table>
            </ZoneBody>
        </Zone>
    }
}
