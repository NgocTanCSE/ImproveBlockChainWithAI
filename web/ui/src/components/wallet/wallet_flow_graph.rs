//! Deterministic wallet flow graph rendered as inline SVG.

use std::collections::HashMap;

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::wallet::wallet_graph_layout::{
    build_graph_layout, edge_opacity, edge_width, risk_band, short_address, GRAPH_HEIGHT,
    GRAPH_WIDTH,
};

#[component]
pub fn WalletFlowGraph(
    network: WalletNetwork,
    #[prop(optional, into)] highlight: Option<Vec<String>>,
) -> impl IntoView {
    let layout = build_graph_layout(&network.nodes, &network.edges, Some(&network.root));
    let highlight: Option<std::collections::HashSet<String>> =
        highlight.map(|values| values.into_iter().collect());
    let positions: HashMap<String, (f64, f64, f64)> = layout
        .nodes
        .iter()
        .map(|node| (node.id.clone(), (node.x, node.y, node.r)))
        .collect();

    let edges = network
        .edges
        .iter()
        .filter_map(|edge| {
            let (x1, y1, _) = positions.get(&edge.source)?;
            let (x2, y2, _) = positions.get(&edge.target)?;
            let opacity = edge_opacity(edge, highlight.as_ref());
            Some(view! {
                <line
                    x1=format!("{x1:.1}")
                    y1=format!("{y1:.1}")
                    x2=format!("{x2:.1}")
                    y2=format!("{y2:.1}")
                    stroke="currentColor"
                    stroke-width=format!("{:.2}", edge_width(edge.tx_count))
                    stroke-opacity=format!("{opacity:.2}")
                />
            })
        })
        .collect_view();

    let nodes = layout
        .nodes
        .iter()
        .map(|node| {
            let band = risk_band(node.risk_score);
            let color = match band {
                "critical" => "var(--hazard)",
                "high" => "rgb(var(--hazard-dim-rgb))",
                "medium" => "rgb(var(--dim-rgb))",
                _ => "rgb(var(--ghost-rgb))",
            };
            let label = if layout.labels.contains(&node.id) {
                Some(view! {
                    <text
                        x=format!("{:.1}", node.x)
                        y=format!("{:.1}", node.y + node.r + 14.0)
                        text-anchor="middle"
                        fill="currentColor"
                        font-size="11"
                        font-family="var(--font-mono)"
                    >
                        {short_address(&node.id, 8, 6)}
                    </text>
                })
            } else {
                None
            };
            let root_ring = if node.is_root {
                Some(view! {
                    <circle
                        cx=format!("{:.1}", node.x)
                        cy=format!("{:.1}", node.y)
                        r=format!("{:.1}", node.r + 4.0)
                        fill="none"
                        stroke="var(--hazard)"
                        stroke-width="1.5"
                        stroke-dasharray="4 3"
                    />
                })
            } else {
                None
            };
            view! {
                <g>
                    {root_ring}
                    <circle
                        cx=format!("{:.1}", node.x)
                        cy=format!("{:.1}", node.y)
                        r=format!("{:.1}", node.r)
                        fill=color
                        fill-opacity=if node.is_root { "0.9" } else { "0.55" }
                        stroke="var(--frame)"
                        stroke-width="1"
                    />
                    {label}
                </g>
            }
        })
        .collect_view();

    view! {
        <div class="w-full overflow-hidden border border-frame bg-deck">
            <svg
                class="h-auto w-full text-ghost"
                viewBox=format!("-50 -40 {} {}", GRAPH_WIDTH + 100.0, GRAPH_HEIGHT + 90.0)
                role="img"
                aria-label="Wallet flow graph"
            >
                <g>{edges}</g>
                <g>{nodes}</g>
            </svg>
        </div>
    }
}
