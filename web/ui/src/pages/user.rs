//! `/user/*` — wallet user surface. The router contract requires every
//! component below to keep its name.

use leptos::prelude::*;
use leptos_router::components::Redirect;
use leptos_router::hooks::use_location;
use serde_json::json;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;

use crate::api::{
    self, BlockedTransfer, TransferResponse, TransferStatus, UserHistory, UserTransaction,
    UserWarning, WalletBalance, WalletTransaction, WalletTransactionDirection,
};
use crate::components::badge::Badge;
use crate::components::button::Button;
use crate::components::empty::Empty;
use crate::components::input::Input;
use crate::components::table::{Table, TableBody, TableCell, TableHead, TableHeader, TableRow};
use crate::components::wallet::fixture::{fixture_user, FIXTURE_WALLET_ADDRESS};
use crate::components::zone::{Zone, ZoneBody, ZoneCell, ZoneGrid};
use crate::format::{format_address, format_date_time};
use crate::toast::ToastTone;

const USER_NAV: [(&str, &str); 8] = [
    ("/user/dashboard", "Cockpit"),
    ("/user/exchange", "Exchange"),
    ("/user/transactions", "Transactions"),
    ("/user/history", "History"),
    ("/user/wallet", "Wallet"),
    ("/user/batch", "Batch Ingest"),
    ("/user/api", "API Access"),
    ("/user/profile", "Profile"),
];

fn error_box(message: String) -> impl IntoView {
    view! {
        <p role="alert" class="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard-text">
            {message}
        </p>
    }
}

#[component]
pub fn UserShell(children: Children) -> impl IntoView {
    let location = use_location();
    let path = move || location.pathname.get();
    let mobile_nav = RwSignal::new(false);
    view! {
        <div class="min-h-[100dvh] bg-canvas font-sans text-phosphor">
            <div class="flex h-[100dvh] min-w-0">
                {move || mobile_nav.get().then(|| view! {
                    <button
                        type="button"
                        class="app-overlay lg:hidden"
                        aria-label="Close navigation"
                        on:click=move |_| mobile_nav.set(false)
                    ></button>
                })}
                <aside class=move || {
                    let base = "app-sidebar z-50 flex h-[100dvh] w-[var(--sidebar-w)] shrink-0 flex-col border-r border-frame bg-panel";
                    if mobile_nav.get() { format!("{base} is-open") } else { base.to_string() }
                }>
                    <div class="flex items-center gap-2.5 border-b border-frame px-3 py-3">
                        <div class="flex h-7 w-7 items-center justify-center border border-hazard-hair bg-hazard-glass">
                            <span class="font-mono text-[0.7rem] text-hazard-text">"S"</span>
                        </div>
                        <div class="min-w-0 flex-1">
                            <p class="truncate font-mono text-[0.7rem] font-bold uppercase tracking-[0.08em] text-phosphor">
                                "Sentinel Wallet"
                            </p>
                            <p class="font-mono text-[0.74rem] uppercase tracking-[0.1em] text-ghost">
                                "User Operations"
                            </p>
                        </div>
                        <button
                            type="button"
                            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-frame bg-white text-[12px] text-ghost transition-colors hover:border-hazard-hair hover:bg-elev hover:text-phosphor lg:hidden"
                            aria-label="Close navigation"
                            on:click=move |_| mobile_nav.set(false)
                        >
                            "×"
                        </button>
                    </div>

                    <nav class="flex flex-1 flex-col gap-px overflow-y-auto py-2">
                        {USER_NAV.into_iter().map(|(href, label)| {
                            let active = move || path() == href;
                            view! {
                                <a
                                    href=href
                                    on:click=move |_| mobile_nav.set(false)
                                    class=move || {
                                        let base = "flex items-center gap-2.5 border-l-2 px-3 py-2 font-mono text-[0.75rem] uppercase tracking-[0.06em] transition-colors";
                                        if active() {
                                            format!("{base} border-hazard bg-elev text-phosphor")
                                        } else {
                                            format!("{base} border-transparent text-dim hover:border-frame hover:bg-elev/50 hover:text-phosphor")
                                        }
                                    }
                                >
                                    <span class="text-[0.74rem] tabular-nums text-ghost">
                                        {format!("{:02}", USER_NAV.iter().position(|(item, _)| *item == href).unwrap_or(0))}
                                    </span>
                                    <span class="truncate">{label}</span>
                                </a>
                            }
                        }).collect_view()}
                    </nav>

                    <div class="border-t border-frame px-3 py-2.5 font-mono text-[0.74rem] uppercase leading-relaxed tracking-[0.08em] text-ghost">
                        <p>"Operator // Session"</p>
                        <p class="text-dim">"Wallet operations"</p>
                    </div>
                </aside>

                <main class="app-main min-w-0 flex-1 overflow-y-auto bg-canvas p-3 pb-24 md:p-4 md:pb-24">
                    <div class="mobile-topbar lg:hidden">
                        <button
                            type="button"
                            class="flex h-9 w-9 items-center justify-center rounded-full border border-frame bg-white text-[15px] text-dim transition-colors hover:border-hazard-hair hover:bg-elev hover:text-phosphor"
                            aria-label="Open navigation"
                            on:click=move |_| mobile_nav.set(true)
                        >
                            "☰"
                        </button>
                        <span class="font-mono text-[0.7rem] font-bold uppercase tracking-[0.1em] text-phosphor">
                            "Sentinel Wallet"
                        </span>
                    </div>
                    <div class="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4">
                        {children()}
                    </div>
                </main>
            </div>
        </div>
    }
}

fn title_block(title: &'static str, subtitle: &'static str, badge: &'static str) -> impl IntoView {
    view! {
        <div class="flex flex-wrap items-end justify-between gap-3 rounded-[22px] border border-frame bg-panel px-5 py-4 shadow-[0_18px_50px_-32px_rgba(17,17,20,0.35)] transition-all duration-300 hover:-translate-y-0.5 hover:border-hazard-hair hover:shadow-[0_26px_60px_-34px_rgba(17,17,20,0.4)]">
            <div>
                <h1 class="text-phosphor">{title}</h1>
                <p class="mt-1 font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ghost">
                    {subtitle}
                </p>
            </div>
            <Badge variant=badge>{if badge == "live" { "Live" } else { "Active" }}</Badge>
        </div>
    }
}

#[component]
pub fn UserIndexPage() -> impl IntoView {
    view! { <Redirect path="/user/dashboard" /> }
}

#[component]
pub fn UserDashboardPage() -> impl IntoView {
    let history = RwSignal::new(None::<UserHistory>);
    let balance = RwSignal::new(None::<WalletBalance>);
    let error = RwSignal::new(None::<String>);

    Effect::new(move |_| {
        spawn_local(async move {
            match api::fetch_user_history(FIXTURE_WALLET_ADDRESS).await {
                Ok(value) => history.set(Some(value)),
                Err(message) => error.set(Some(message)),
            }
            match api::fetch_wallet_balance(FIXTURE_WALLET_ADDRESS).await {
                Ok(value) => balance.set(Some(value)),
                Err(message) => error.set(Some(message)),
            }
        });
    });

    let summary = move || history.get().and_then(|value| value.summary);
    let recent = move || {
        history
            .get()
            .map(|value| {
                value
                    .successful_transactions
                    .into_iter()
                    .take(8)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    };

    view! {
        <UserShell>
            {title_block("Cockpit", "Wallet posture, flows and recent activity", "live")}
            {move || error.get().map(error_box)}
            <ZoneGrid cols=4>
                <ZoneCell>
                    <div class="flex flex-col">
                        <p class="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ghost">"Balance"</p>
                        <p class="mt-1 font-mono text-[22px] text-phosphor">
                            {move || balance.get().map(|value| format!("{:.4} ETH", value.balance_eth)).unwrap_or_else(|| "—".to_string())}
                        </p>
                    </div>
                </ZoneCell>
                <ZoneCell>
                    <div class="flex flex-col">
                        <p class="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ghost">"Transactions"</p>
                        <p class="mt-1 font-mono text-[22px] text-phosphor">
                            {move || summary().map(|value| value.total_transactions.to_string()).unwrap_or_else(|| "—".to_string())}
                        </p>
                    </div>
                </ZoneCell>
                <ZoneCell>
                    <div class="flex flex-col">
                        <p class="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ghost">"Blocked"</p>
                        <p class="mt-1 font-mono text-[22px] text-hazard-text">
                            {move || summary().map(|value| value.total_blocked.to_string()).unwrap_or_else(|| "—".to_string())}
                        </p>
                    </div>
                </ZoneCell>
                <ZoneCell>
                    <div class="flex flex-col">
                        <p class="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ghost">"Warnings"</p>
                        <p class="mt-1 font-mono text-[22px] text-dim">
                            {move || summary().map(|value| value.total_warnings.to_string()).unwrap_or_else(|| "—".to_string())}
                        </p>
                    </div>
                </ZoneCell>
            </ZoneGrid>

            <Zone label="RECENT ACTIVITY">
                <ZoneBody>
                    {move || {
                        let rows = recent();
                        if rows.is_empty() {
                            view! { <Empty message="No transaction history for this wallet.".to_string() /> }.into_any()
                        } else {
                            view! {
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>"Tx"</TableHead>
                                            <TableHead>"From"</TableHead>
                                            <TableHead>"To"</TableHead>
                                            <TableHead>"Value"</TableHead>
                                            <TableHead>"Time"</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {rows.into_iter().map(|tx| view! {
                                            <TableRow>
                                                <TableCell><span class="font-mono text-[0.7rem] text-dim">{format_address(Some(&tx.tx_hash), 8)}</span></TableCell>
                                                <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_address(Some(&tx.from_address), 6)}</span></TableCell>
                                                <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_address(Some(&tx.to_address), 6)}</span></TableCell>
                                                <TableCell><span class="font-mono text-[0.74rem] text-phosphor">{format!("{:.4}", tx.value_eth.unwrap_or(0.0))}</span></TableCell>
                                                <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_date_time(tx.timestamp.as_deref())}</span></TableCell>
                                            </TableRow>
                                        }).collect_view()}
                                    </TableBody>
                                </Table>
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
        </UserShell>
    }
}

#[component]
pub fn UserExchangePage() -> impl IntoView {
    let to = RwSignal::new(String::new());
    let amount = RwSignal::new(String::new());
    let result = RwSignal::new(None::<TransferResponse>);
    let balance = RwSignal::new(None::<WalletBalance>);
    let busy = RwSignal::new(false);
    let error = RwSignal::new(None::<String>);

    Effect::new(move |_| {
        spawn_local(async move {
            if let Ok(value) = api::fetch_wallet_balance(FIXTURE_WALLET_ADDRESS).await {
                balance.set(Some(value));
            }
        });
    });

    let submit = {
        let to = to;
        let amount = amount;
        let result = result;
        let busy = busy;
        let error = error;
        move |confirm: bool| {
            if busy.get_untracked() {
                return;
            }
            let to_value = to.get_untracked().trim().to_string();
            let amount_value = amount.get_untracked().trim().parse::<f64>().unwrap_or(0.0);
            if to_value.is_empty() || amount_value <= 0.0 {
                error.set(Some(
                    "Enter a destination address and a positive amount.".to_string(),
                ));
                return;
            }
            error.set(None);
            busy.set(true);
            spawn_local(async move {
                match api::send_protected_transfer(
                    FIXTURE_WALLET_ADDRESS,
                    &to_value,
                    amount_value,
                    confirm,
                    "ethereum",
                    "ETH",
                )
                .await
                {
                    Ok(response) => result.set(Some(response)),
                    Err(message) => error.set(Some(message)),
                }
                busy.set(false);
            });
        }
    };

    let submit_first = submit.clone();
    let submit_confirm = submit.clone();

    view! {
        <UserShell>
            {title_block("Exchange", "Protected transfer with receiver screening", "outline")}
            {move || error.get().map(error_box)}

            <Zone label="PROTECTED TRANSFER">
                <ZoneBody class="flex flex-col gap-3">
                    <div class="grid gap-3 md:grid-cols-2">
                        <div class="flex flex-col gap-1.5">
                            <label class="font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ghost" for="to">"Destination address"</label>
                            <Input id="to" placeholder="0x…" value=to.get() on_change=Callback::new(move |value| to.set(value)) />
                        </div>
                        <div class="flex flex-col gap-1.5">
                            <label class="font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ghost" for="amount">"Amount (ETH)"</label>
                            <Input id="amount" r#type="number" placeholder="0.0" value=amount.get() on_change=Callback::new(move |value| amount.set(value)) />
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                        <Button disabled=busy.get() on_click=Callback::new(move |_| submit_first(false))>
                            {move || if busy.get() { "Sending…" } else { "Send protected transfer" }}
                        </Button>
                        <span class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">
                            {move || balance.get().map(|value| format!("balance {:.4} ETH", value.balance_eth)).unwrap_or_default()}
                        </span>
                    </div>
                    <p class="text-[12.5px] leading-relaxed text-ghost">
                        "Screening happens on the backend. A warning requires explicit confirmation; a block is final."
                    </p>
                </ZoneBody>
            </Zone>

            {move || result.get().map(|response| {
                let status = match response.status {
                    TransferStatus::Success => "success",
                    TransferStatus::Warning => "warning",
                    TransferStatus::Blocked => "blocked",
                };
                let variant = match response.status {
                    TransferStatus::Success => "low",
                    TransferStatus::Warning => "high",
                    TransferStatus::Blocked => "critical",
                };
                let confirm = submit_confirm.clone();
                view! {
                    <Zone label="RESULT">
                        <ZoneBody class="flex flex-col gap-2">
                            <div class="flex flex-wrap items-center gap-2">
                                <Badge variant=variant>{status}</Badge>
                                {response.receiver_risk.map(|risk| view! {
                                    <Badge variant="outline">{format!("receiver risk {:.0}", risk)}</Badge>
                                })}
                            </div>
                            <p class="text-[12.5px] text-phosphor">{response.message.clone()}</p>
                            {response.tx_hash.clone().map(|hash| view! {
                                <p class="break-all font-mono text-[0.72rem] text-dim">{format!("tx {hash}")}</p>
                            })}
                            {if matches!(response.status, TransferStatus::Warning) {
                                let confirm = confirm.clone();
                                view! {
                                    <Button variant="destructive" size="sm" on_click=Callback::new(move |_| confirm(true))>
                                        "Confirm despite warning"
                                    </Button>
                                }.into_any()
                            } else {
                                ().into_any()
                            }}
                        </ZoneBody>
                    </Zone>
                }
            })}
        </UserShell>
    }
}

fn user_tx_table(
    transactions: Vec<UserTransaction>,
    wallet_address: &'static str,
) -> impl IntoView {
    if transactions.is_empty() {
        return view! { <Empty message="No successful transfers.".to_string() /> }.into_any();
    }
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>"Tx"</TableHead>
                    <TableHead>"Direction"</TableHead>
                    <TableHead>"Counterparty"</TableHead>
                    <TableHead>"Value"</TableHead>
                    <TableHead>"Time"</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {transactions.into_iter().map(|tx| {
                    let incoming = tx.to_address.eq_ignore_ascii_case(wallet_address);
                    let counterparty = if incoming { tx.from_address.clone() } else { tx.to_address.clone() };
                    view! {
                        <TableRow>
                            <TableCell><span class="font-mono text-[0.7rem] text-dim">{format_address(Some(&tx.tx_hash), 8)}</span></TableCell>
                            <TableCell>
                                <span class=if incoming { "font-mono text-[0.7rem] uppercase text-phosphor" } else { "font-mono text-[0.7rem] uppercase text-hazard-text" }>
                                    {if incoming { "received" } else { "sent" }}
                                </span>
                            </TableCell>
                            <TableCell><span class="break-all font-mono text-[0.7rem] text-dim">{format_address(Some(&counterparty), 6)}</span></TableCell>
                            <TableCell><span class="font-mono text-[0.74rem] text-phosphor">{format!("{:.4}", tx.value_eth.unwrap_or(0.0))}</span></TableCell>
                            <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_date_time(tx.timestamp.as_deref())}</span></TableCell>
                        </TableRow>
                    }
                }).collect_view()}
            </TableBody>
        </Table>
    }.into_any()
}

fn blocked_table(rows: Vec<BlockedTransfer>) -> impl IntoView {
    if rows.is_empty() {
        return view! { <Empty message="No blocked transfers.".to_string() /> }.into_any();
    }
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>"Sender"</TableHead>
                    <TableHead>"Receiver"</TableHead>
                    <TableHead>"Amount"</TableHead>
                    <TableHead>"Risk"</TableHead>
                    <TableHead>"Reason"</TableHead>
                    <TableHead>"Time"</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.into_iter().map(|item| view! {
                    <TableRow>
                        <TableCell><span class="font-mono text-[0.7rem] text-dim">{format_address(Some(&item.sender_address), 6)}</span></TableCell>
                        <TableCell><span class="font-mono text-[0.7rem] text-dim">{format_address(Some(&item.receiver_address), 6)}</span></TableCell>
                        <TableCell><span class="font-mono text-[0.74rem] text-phosphor">{format!("{:.4}", item.amount_eth)}</span></TableCell>
                        <TableCell><Badge variant="critical">{format!("{:.0}", item.risk_score)}</Badge></TableCell>
                        <TableCell><span class="text-[12px] text-ghost">{item.block_reason.clone()}</span></TableCell>
                        <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_date_time(Some(&item.blocked_at))}</span></TableCell>
                    </TableRow>
                }).collect_view()}
            </TableBody>
        </Table>
    }.into_any()
}

fn warning_table(rows: Vec<UserWarning>) -> impl IntoView {
    if rows.is_empty() {
        return view! { <Empty message="No warnings recorded.".to_string() /> }.into_any();
    }
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>"Type"</TableHead>
                    <TableHead>"Target"</TableHead>
                    <TableHead>"Risk"</TableHead>
                    <TableHead>"Action"</TableHead>
                    <TableHead>"Time"</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.into_iter().map(|item| view! {
                    <TableRow>
                        <TableCell><span class="font-mono text-[0.7rem] uppercase text-dim">{item.warning_type.clone()}</span></TableCell>
                        <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_address(Some(&item.target_address), 6)}</span></TableCell>
                        <TableCell><Badge variant="high">{format!("{:.0}", item.risk_score)}</Badge></TableCell>
                        <TableCell><span class="font-mono text-[0.7rem] uppercase text-ghost">{item.user_action.clone()}</span></TableCell>
                        <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_date_time(Some(&item.created_at))}</span></TableCell>
                    </TableRow>
                }).collect_view()}
            </TableBody>
        </Table>
    }.into_any()
}

#[component]
pub fn UserTransactionsPage() -> impl IntoView {
    let transactions = RwSignal::new(Vec::<WalletTransaction>::new());
    let search = RwSignal::new(String::new());
    let direction = RwSignal::new("all".to_string());
    let loading = RwSignal::new(true);

    Effect::new(move |_| {
        spawn_local(async move {
            match api::fetch_wallet_transaction_history(FIXTURE_WALLET_ADDRESS, 100).await {
                Ok(value) => transactions.set(value),
                Err(_) => transactions.set(Vec::new()),
            }
            loading.set(false);
        });
    });

    let filtered = move || {
        let query = search.get().trim().to_lowercase();
        let direction = direction.get();
        transactions
            .get()
            .into_iter()
            .filter(|tx| {
                let matches_query = query.is_empty()
                    || tx.counterparty.to_lowercase().contains(&query)
                    || tx.tx_hash.to_lowercase().contains(&query);
                let matches_direction = direction == "all"
                    || (direction == "sent"
                        && matches!(&tx.direction, WalletTransactionDirection::Sent))
                    || (direction == "received"
                        && matches!(&tx.direction, WalletTransactionDirection::Received));
                matches_query && matches_direction
            })
            .collect::<Vec<_>>()
    };

    view! {
        <UserShell>
            {title_block("Transactions", "Wallet transfers with risk flags", "live")}
            <Zone label="FILTER">
                <ZoneBody class="flex flex-wrap items-end gap-2">
                    <Input placeholder="Search hash or counterparty" value=search.get() on_change=Callback::new(move |value| search.set(value)) class="min-w-[220px] flex-1" />
                    <div class="flex gap-1">
                        {["all", "sent", "received"].into_iter().map(|value| {
                            let active = move || direction.get() == value;
                            view! {
                                <button
                                    type="button"
                                    class=move || if active() { "rounded-full border border-hazard bg-elev px-3 py-1.5 font-mono text-[0.7rem] uppercase text-hazard-text transition-all hover:-translate-y-0.5" } else { "rounded-full border border-frame bg-white px-3 py-1.5 font-mono text-[0.7rem] uppercase text-dim transition-all hover:-translate-y-0.5 hover:border-hazard-hair hover:text-phosphor" }
                                    on:click=move |_| direction.set(value.to_string())
                                >
                                    {value}
                                </button>
                            }
                        }).collect_view()}
                    </div>
                    <span class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">
                        {move || format!("{} shown", filtered().len())}
                    </span>
                </ZoneBody>
            </Zone>
            <Zone label="TRANSACTIONS">
                <ZoneBody>
                    {move || {
                        if loading.get() {
                            view! { <p class="text-[12px] text-ghost">"Loading transactions…"</p> }.into_any()
                        } else {
                            let rows = filtered();
                            if rows.is_empty() {
                                view! { <Empty message="No matching transactions.".to_string() /> }.into_any()
                            } else {
                                view! { <WalletTransactionsView rows=rows /> }.into_any()
                            }
                        }
                    }}
                </ZoneBody>
            </Zone>
        </UserShell>
    }
}

#[component]
fn WalletTransactionsView(rows: Vec<WalletTransaction>) -> impl IntoView {
    let rows = rows
        .into_iter()
        .map(|tx| {
            let sent = matches!(&tx.direction, WalletTransactionDirection::Sent);
            let risk_variant = if tx.counterparty_risk >= 70.0 { "critical" } else { "outline" };
            view! {
                <TableRow>
                    <TableCell><span class="font-mono text-[0.7rem] text-dim">{format_address(Some(&tx.tx_hash), 8)}</span></TableCell>
                    <TableCell>
                        <span class=if sent { "font-mono text-[0.7rem] uppercase text-hazard-text" } else { "font-mono text-[0.7rem] uppercase text-phosphor" }>
                            {if sent { "sent" } else { "received" }}
                        </span>
                    </TableCell>
                    <TableCell><span class="break-all font-mono text-[0.7rem] text-dim">{tx.counterparty_label.clone().unwrap_or_else(|| tx.counterparty.clone())}</span></TableCell>
                    <TableCell><span class="font-mono text-[0.74rem] text-phosphor">{format!("{:.4}", tx.value_eth)}</span></TableCell>
                    <TableCell><Badge variant=risk_variant>{format!("{:.0}", tx.counterparty_risk)}</Badge></TableCell>
                    <TableCell><span class="font-mono text-[0.7rem] text-ghost">{format_date_time(tx.timestamp.as_deref())}</span></TableCell>
                </TableRow>
            }
        })
        .collect_view();
    view! {
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>"Tx"</TableHead>
                    <TableHead>"Direction"</TableHead>
                    <TableHead>"Counterparty"</TableHead>
                    <TableHead>"Value"</TableHead>
                    <TableHead>"Risk"</TableHead>
                    <TableHead>"Time"</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>{rows}</TableBody>
        </Table>
    }
}

#[component]
pub fn UserHistoryPage() -> impl IntoView {
    let address = RwSignal::new(String::new());
    let input = RwSignal::new(String::new());
    let history = RwSignal::new(None::<UserHistory>);
    let balance = RwSignal::new(None::<WalletBalance>);
    let error = RwSignal::new(None::<String>);
    let tab = RwSignal::new("transactions".to_string());

    let load = {
        let address = address;
        let history = history;
        let balance = balance;
        let error = error;
        move || {
            let value = address.get_untracked();
            if value.is_empty() {
                return;
            }
            error.set(None);
            spawn_local(async move {
                match api::fetch_user_history(&value).await {
                    Ok(data) => history.set(Some(data)),
                    Err(message) => error.set(Some(message)),
                }
                match api::fetch_wallet_balance(&value).await {
                    Ok(data) => balance.set(Some(data)),
                    Err(message) => error.set(Some(message)),
                }
            });
        }
    };

    let search = {
        let input = input;
        let address = address;
        let load = load.clone();
        move || {
            let value = input.get_untracked().trim().to_lowercase();
            if value.starts_with("0x") {
                address.set(value);
                load();
            }
        }
    };

    view! {
        <UserShell>
            {title_block("History", "Successful transfers, blocked attempts and warnings", "outline")}
            <Zone label="ADDRESS LOOKUP">
                <ZoneBody class="flex flex-wrap items-end gap-2">
                    <Input placeholder="Wallet address (0x…)" value=input.get() on_change=Callback::new(move |value| input.set(value)) class="min-w-[260px] flex-1" />
                    <Button on_click=Callback::new(move |_| search())>"Search"</Button>
                    {move || balance.get().map(|value| view! {
                        <Badge variant="outline">{format!("{:.4} ETH", value.balance_eth)}</Badge>
                    })}
                </ZoneBody>
            </Zone>
            {move || error.get().map(error_box)}
            <div class="flex gap-1 border-b border-frame">
                {["transactions", "blocked", "warnings"].into_iter().map(|value| {
                    let active = move || tab.get() == value;
                    view! {
                        <button
                            type="button"
                            class=move || if active() { "border-b-2 border-hazard px-3 py-2 font-mono text-[0.72rem] uppercase text-hazard-text transition-colors" } else { "border-b-2 border-transparent px-3 py-2 font-mono text-[0.72rem] uppercase text-ghost transition-colors hover:text-phosphor" }
                            on:click=move |_| tab.set(value.to_string())
                        >
                            {value}
                        </button>
                    }
                }).collect_view()}
            </div>
            {move || {
                match history.get() {
                    None => view! { <Empty message="Search a wallet to load its history.".to_string() /> }.into_any(),
                    Some(value) => match tab.get().as_str() {
                        "blocked" => blocked_table(value.blocked_transfers).into_any(),
                        "warnings" => warning_table(value.warnings).into_any(),
                        _ => user_tx_table(value.successful_transactions, FIXTURE_WALLET_ADDRESS).into_any(),
                    },
                }
            }}
        </UserShell>
    }
}

#[component]
pub fn UserProfilePage() -> impl IntoView {
    let user = fixture_user();
    let initial = user.username.chars().next().unwrap_or('O').to_string();
    let email = RwSignal::new(true);
    let push = RwSignal::new(false);
    let sms = RwSignal::new(false);
    let toast = crate::toast::use_toast();

    let save = Callback::new(move |_: web_sys::MouseEvent| {
        toast.push.run((
            "Preferences are saved for this session".to_string(),
            ToastTone::Info,
        ));
    });

    view! {
        <UserShell>
            {title_block("Profile", "Operator identity and notification preferences", "outline")}
            <div class="grid gap-3 md:grid-cols-[1fr_1fr]">
                <Zone label="IDENTITY">
                    <ZoneBody class="flex flex-col gap-2">
                        <div class="flex h-14 w-14 items-center justify-center rounded-[18px] border border-frame bg-deck font-mono text-lg text-dim">
                            {initial}
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                            <h2 class="text-phosphor">{user.username}</h2>
                            <Badge variant="live">"Active"</Badge>
                        </div>
                        <p class="font-mono text-[0.72rem] text-ghost">{format!("role: {}", user.role)}</p>
                        <p class="break-all font-mono text-[0.72rem] text-dim">{user.wallet_address}</p>
                    </ZoneBody>
                </Zone>
                <Zone label="NOTIFICATIONS">
                    <ZoneBody class="flex flex-col gap-2">
                        {[
                            ("Email", "Alert digest to registered address", email),
                            ("Push", "Browser push notifications", push),
                            ("SMS", "Critical alerts by text message", sms),
                        ].into_iter().map(|(label, description, signal)| view! {
                            <label class="flex cursor-pointer items-start justify-between gap-3 border-b border-hair py-2.5 last:border-b-0">
                                <span>
                                    <span class="block text-[12.5px] text-phosphor">{label}</span>
                                    <span class="block text-[12px] text-ghost">{description}</span>
                                </span>
                                <span class="relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                                    <input
                                        type="checkbox"
                                        class="peer h-6 w-6 cursor-pointer appearance-none rounded-[8px] border border-frame bg-white transition-colors checked:border-hazard checked:bg-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hazard"
                                        prop:checked=move || signal.get()
                                        on:change=move |ev: web_sys::Event| {
                                            if let Some(input) = ev.target().and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok()) {
                                                signal.set(input.checked());
                                            }
                                        }
                                    />
                                    <span class="pointer-events-none absolute text-[13px] font-black leading-none text-phosphor opacity-0 transition-opacity peer-checked:opacity-100">
                                        "✓"
                                    </span>
                                </span>
                            </label>
                        }).collect_view()}
                        <Button size="sm" on_click=save>"Save settings"</Button>
                    </ZoneBody>
                </Zone>
            </div>
        </UserShell>
    }
}

#[component]
pub fn UserApiPage() -> impl IntoView {
    let organizations = RwSignal::new(Vec::<serde_json::Value>::new());
    let stats = RwSignal::new(serde_json::Value::Null);
    let error = RwSignal::new(None::<String>);

    Effect::new(move |_| {
        spawn_local(async move {
            let init = api::json_init("GET", None);
            if let Ok(init) = init {
                if let Ok(response) = api::fetch_api("/api/ops/system/organizations", init).await {
                    if response.ok() {
                        if let Ok(value) =
                            wasm_bindgen_futures::JsFuture::from(response.json().unwrap()).await
                        {
                            if let Ok(text) = js_sys::JSON::stringify(&value) {
                                if let Some(text) = text.as_string() {
                                    if let Ok(value) =
                                        serde_json::from_str::<serde_json::Value>(&text)
                                    {
                                        organizations.set(
                                            value
                                                .get("items")
                                                .and_then(|items| items.as_array())
                                                .cloned()
                                                .unwrap_or_default(),
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            }
            let init = api::json_init("GET", None);
            if let Ok(init) = init {
                if let Ok(response) =
                    api::fetch_api("/api/admin/diagnostics/endpoint-stats", init).await
                {
                    if response.ok() {
                        if let Ok(value) =
                            wasm_bindgen_futures::JsFuture::from(response.json().unwrap()).await
                        {
                            if let Ok(text) = js_sys::JSON::stringify(&value) {
                                if let Some(text) = text.as_string() {
                                    if let Ok(value) =
                                        serde_json::from_str::<serde_json::Value>(&text)
                                    {
                                        stats.set(value);
                                    }
                                }
                            }
                        }
                    } else {
                        error.set(Some(format!("Endpoint stats: HTTP {}", response.status())));
                    }
                }
            }
        });
    });

    view! {
        <UserShell>
            {title_block("API Access", "Organizations and endpoint usage", "outline")}
            {move || error.get().map(error_box)}
            <Zone label="ORGANIZATIONS">
                <ZoneBody>
                    {move || {
                        let rows = organizations.get();
                        if rows.is_empty() {
                            view! { <Empty message="No organizations returned by the API.".to_string() /> }.into_any()
                        } else {
                            view! {
                                <Table>
                                    <TableHeader><TableRow><TableHead>"Name"</TableHead><TableHead>"Type"</TableHead><TableHead>"Status"</TableHead></TableRow></TableHeader>
                                    <TableBody>
                                        {rows.into_iter().map(|row| {
                                            let name = row.get("name").and_then(|v| v.as_str()).unwrap_or("—").to_string();
                                            let kind = row.get("type").and_then(|v| v.as_str()).unwrap_or("—").to_string();
                                            let status = row.get("status").and_then(|v| v.as_str()).unwrap_or("—").to_string();
                                            view! {
                                                <TableRow>
                                                    <TableCell><span class="text-[12px] text-phosphor">{name}</span></TableCell>
                                                    <TableCell><span class="font-mono text-[0.7rem] text-ghost">{kind}</span></TableCell>
                                                    <TableCell><Badge variant="outline">{status}</Badge></TableCell>
                                                </TableRow>
                                            }
                                        }).collect_view()}
                                    </TableBody>
                                </Table>
                            }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="ENDPOINT USAGE">
                <ZoneBody>
                    {move || {
                        let value = stats.get();
                        if value.is_null() {
                            view! { <Empty message="Endpoint statistics unavailable.".to_string() /> }.into_any()
                        } else {
                            view! { <pre class="max-h-[420px] overflow-auto whitespace-pre-wrap break-all rounded-[14px] border border-frame bg-deck p-3 text-[12px] leading-relaxed text-dim">{serde_json::to_string_pretty(&value).unwrap_or_default()}</pre> }.into_any()
                        }
                    }}
                </ZoneBody>
            </Zone>
        </UserShell>
    }
}

#[component]
pub fn UserBatchPage() -> impl IntoView {
    let file_name = RwSignal::new(String::new());
    let preview = RwSignal::new(Vec::<serde_json::Value>::new());
    let issues = RwSignal::new(Vec::<crate::csv::CsvIssue>::new());
    let result = RwSignal::new(serde_json::Value::Null);
    let error = RwSignal::new(None::<String>);
    let busy = RwSignal::new(false);

    let on_file = move |ev: web_sys::Event| {
        let Some(input) = ev
            .target()
            .and_then(|target| target.dyn_into::<web_sys::HtmlInputElement>().ok())
        else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.get(0) else { return };
        file_name.set(file.name());
        spawn_local(async move {
            match wasm_bindgen_futures::JsFuture::from(file.text()).await {
                Ok(value) => {
                    if let Some(text) = value.as_string() {
                        let parsed = crate::csv::parse_csv(&text);
                        let problem = !parsed.issues.is_empty() || parsed.rows.is_empty();
                        preview.set(parsed.to_payload());
                        issues.set(parsed.issues);
                        error.set(if problem {
                            Some(
                                "This file has rows that cannot be ingested. Fix the file and select it again."
                                    .to_string(),
                            )
                        } else {
                            None
                        });
                    }
                }
                Err(_) => error.set(Some("Could not read the selected file.".to_string())),
            }
        });
    };

    let upload = Callback::new(move |_: web_sys::MouseEvent| {
        let transfers = preview.get_untracked();
        if !issues.get_untracked().is_empty() {
            error.set(Some(
                "Fix the invalid rows before uploading; nothing was sent.".to_string(),
            ));
            return;
        }
        if transfers.is_empty() {
            error.set(Some(
                "No valid rows. Expected from_address, to_address, amount.".to_string(),
            ));
            return;
        }
        busy.set(true);
        error.set(None);
        spawn_local(async move {
            match api::json_init("POST", Some(json!({ "transfers": transfers }))) {
                Ok(init) => match api::fetch_api("/api/transfers/batch", init).await {
                    Ok(response) => {
                        let status = response.status();
                        match wasm_bindgen_futures::JsFuture::from(response.json().unwrap()).await {
                            Ok(value) => match js_sys::JSON::stringify(&value) {
                                Ok(text) => match text.as_string() {
                                    Some(text) => {
                                        match serde_json::from_str::<serde_json::Value>(&text) {
                                            Ok(value) => result.set(value),
                                            Err(_) => error
                                                .set(Some(format!("HTTP {status}: invalid JSON"))),
                                        }
                                    }
                                    None => {
                                        error.set(Some(format!("HTTP {status}: empty response")))
                                    }
                                },
                                Err(_) => {
                                    error.set(Some(format!("HTTP {status}: unreadable response")))
                                }
                            },
                            Err(_) => error.set(Some(format!("HTTP {status}: no body"))),
                        }
                    }
                    Err(message) => error.set(Some(message)),
                },
                Err(message) => error.set(Some(message)),
            }
            busy.set(false);
        });
    });

    view! {
        <UserShell>
            {title_block("Batch Ingest", "CSV transfers, screened all-or-nothing", "outline")}
            {move || error.get().map(error_box)}
            <Zone label="CSV FILE">
                <ZoneBody class="flex flex-col gap-3">
                    <input
                        type="file"
                        accept=".csv,text/csv"
                        class="block w-full cursor-pointer border border-frame bg-deck px-3 py-2 text-[12px] text-dim file:mr-3 file:border-0 file:bg-elev file:px-2 file:py-1 file:font-mono file:text-[0.7rem] file:uppercase file:text-phosphor"
                        on:change=on_file
                    />
                    <p class="font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ghost">
                        {move || {
                            let count = preview.get().len();
                            let invalid = issues.get().len();
                            if file_name.get().is_empty() {
                                "No file selected".to_string()
                            } else if invalid == 0 {
                                format!("{} // {} rows ready", file_name.get(), count)
                            } else {
                                format!("{} // {} ready · {invalid} need fixing", file_name.get(), count)
                            }
                        }}
                    </p>
                    {move || {
                        let rows = issues.get();
                        if rows.is_empty() {
                            ().into_any()
                        } else {
                            view! {
                                <ul class="flex flex-col gap-1 rounded-[14px] border border-hazard-hair bg-hazard-glass px-3 py-2">
                                    {rows.into_iter().map(|issue| view! {
                                        <li class="font-mono text-[0.7rem] leading-relaxed text-dim">
                                            {format!("line {}: {} — {}", issue.line, issue.reason, issue.raw)}
                                        </li>
                                    }).collect_view()}
                                </ul>
                            }.into_any()
                        }
                    }}
                    {move || {
                        let blocked = busy.get() || !issues.get().is_empty() || preview.get().is_empty();
                        view! {
                            <Button disabled=blocked on_click=upload>
                                {if busy.get() { "Uploading…" } else { "Submit batch" }}
                            </Button>
                        }
                    }}
                </ZoneBody>
            </Zone>
            <Zone label="RESULT">
                <ZoneBody>
                    {move || {
                        let value = result.get();
                        if value.is_null() {
                            view! { <Empty message="Upload a CSV to see the screening result.".to_string() /> }.into_any()
                        } else {
                            crate::components::panels::batch_result_view(&value)
                        }
                    }}
                </ZoneBody>
            </Zone>
        </UserShell>
    }
}

#[component]
pub fn UserWalletPage() -> impl IntoView {
    let risk = RwSignal::new(None::<api::WalletScanResult>);
    let balance = RwSignal::new(None::<WalletBalance>);
    let error = RwSignal::new(None::<String>);

    Effect::new(move |_| {
        spawn_local(async move {
            match api::fetch_wallet_risk(FIXTURE_WALLET_ADDRESS).await {
                Ok(value) => risk.set(Some(value)),
                Err(message) => error.set(Some(message)),
            }
            match api::fetch_wallet_balance(FIXTURE_WALLET_ADDRESS).await {
                Ok(value) => balance.set(Some(value)),
                Err(message) => error.set(Some(message)),
            }
        });
    });

    view! {
        <UserShell>
            {title_block("Wallet", "Wallet posture and insight links", "live")}
            {move || error.get().map(error_box)}
            <Zone label="WALLET">
                <ZoneBody class="flex flex-col gap-2">
                    <p class="break-all font-mono text-[0.7rem] text-phosphor">{FIXTURE_WALLET_ADDRESS}</p>
                    <div class="flex flex-wrap gap-2">
                        {move || balance.get().map(|value| view! {
                            <Badge variant="outline">{format!("balance {:.4} ETH", value.balance_eth)}</Badge>
                        })}
                        {move || risk.get().map(|value| {
                            let variant = if value.headline_score >= 70.0 { "critical" } else { "high" };
                            view! {
                                <Badge variant=variant>
                                    {format!("risk {:.1} / {}", value.headline_score, value.headline_level)}
                                </Badge>
                            }
                        })}
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <a class="rounded-full border border-frame bg-white px-3.5 py-1.5 font-mono text-[0.72rem] uppercase text-dim transition-all duration-200 hover:-translate-y-0.5 hover:border-hazard-hair hover:text-hazard-text"
                           href=format!("/insights/wallet/{FIXTURE_WALLET_ADDRESS}")>
                            "Open wallet intelligence"
                        </a>
                        <a class="rounded-full border border-frame bg-white px-3.5 py-1.5 font-mono text-[0.72rem] uppercase text-dim transition-all duration-200 hover:-translate-y-0.5 hover:border-hazard-hair hover:text-hazard-text"
                           href="/user/history">
                            "Open history lookup"
                        </a>
                    </div>
                </ZoneBody>
            </Zone>
        </UserShell>
    }
}
