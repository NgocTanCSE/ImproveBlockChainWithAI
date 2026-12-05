//! Wallet transaction table.

use leptos::prelude::*;

use crate::api::{WalletTransaction, WalletTransactionDirection};
use crate::components::badge::Badge;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::format::format_date_time;

#[component]
pub fn WalletTransactions(
    transactions: Vec<WalletTransaction>,
    #[prop(optional)] limit: Option<usize>,
) -> impl IntoView {
    let limit = limit.unwrap_or(usize::MAX);
    let rows: Vec<WalletTransaction> = transactions.into_iter().take(limit).collect();
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>"Direction"</TableHead>
                    <TableHead>"Counterparty"</TableHead>
                    <TableHead>"Value"</TableHead>
                    <TableHead>"Risk"</TableHead>
                    <TableHead>"Block"</TableHead>
                    <TableHead>"Time"</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.into_iter().map(|tx| {
                    let sent = matches!(&tx.direction, WalletTransactionDirection::Sent);
                    let direction_class = if sent { "text-hazard-text" } else { "text-phosphor" };
                    let risk_variant = if tx.counterparty_risk >= 70.0 { "critical" } else if tx.counterparty_risk >= 50.0 { "high" } else { "outline" };
                    view! {
                        <TableRow>
                            <TableCell>
                                <span class=format!("font-mono text-[0.62rem] uppercase {direction_class}")>
                                    {if sent { "sent" } else { "received" }}
                                </span>
                            </TableCell>
                            <TableCell>
                                <a class="font-mono text-[0.65rem] text-dim underline-offset-2 hover:text-phosphor hover:underline"
                                   href=format!("/insights/wallet/{}", tx.counterparty)>
                                    {tx.counterparty_label.clone().unwrap_or_else(|| tx.counterparty.clone())}
                                </a>
                            </TableCell>
                            <TableCell>
                                <span class="font-mono text-[0.68rem] text-phosphor">{format!("{:.4}", tx.value_eth)}</span>
                            </TableCell>
                            <TableCell>
                                <Badge variant=risk_variant>
                                    {format!("{:.0}", tx.counterparty_risk)}
                                </Badge>
                            </TableCell>
                            <TableCell>
                                <span class="font-mono text-[0.62rem] text-ghost">{tx.block_number}</span>
                            </TableCell>
                            <TableCell>
                                <span class="font-mono text-[0.62rem] text-ghost">
                                    {format_date_time(tx.timestamp.as_deref())}
                                </span>
                            </TableCell>
                        </TableRow>
                    }
                }).collect_view()}
            </TableBody>
        </Table>
    }
}
