//! Full network graph — same deterministic layout as the flow graph.

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::wallet::wallet_flow_graph::WalletFlowGraph;

#[component]
pub fn WalletNetworkGraph(network: WalletNetwork) -> impl IntoView {
    view! {
        <WalletFlowGraph network=network />
    }
}
