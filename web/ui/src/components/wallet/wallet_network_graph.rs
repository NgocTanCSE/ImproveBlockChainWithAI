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
