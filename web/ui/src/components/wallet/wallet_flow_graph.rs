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

//! Deterministic wallet flow graph rendered as inline SVG.

use std::collections::HashMap;

use leptos::prelude::*;

use crate::api::WalletNetwork;
use crate::components::wallet::wallet_graph_layout::{
    build_graph_layout, edge_opacity, edge_width, risk_band, short_address, GRAPH_HEIGHT,
};
use crate::components::zone::{Zone, ZoneBody};

const LABEL_FONT_SIZE: f64 = 11.0;
const LABEL_CHAR_WIDTH: f64 = 6.35;
const LABEL_HEIGHT: f64 = 15.0;
const LABEL_GAP: f64 = 4.0;

#[derive(Clone, Copy)]
struct LabelRect {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl LabelRect {
    fn overlaps(self, other: LabelRect) -> bool {
        self.left < other.right + LABEL_GAP
            && self.right + LABEL_GAP > other.left
            && self.top < other.bottom + LABEL_GAP
            && self.bottom + LABEL_GAP > other.top
    }
}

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

    // Label collision avoidance: keep the highest-value nodes labelled, but
    // never let two labels overlap. Bottom nodes get their label above the
    // circle so the ring stays readable at every viewport width.
    let mut candidates: Vec<_> = layout
        .nodes
        .iter()
        .filter(|node| layout.labels.contains(&node.id))
        .collect();
    candidates.sort_by(|left, right| {
        right
            .is_root
            .cmp(&left.is_root)
            .then_with(|| {
                right
                    .value_eth
                    .partial_cmp(&left.value_eth)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| left.id.cmp(&right.id))
    });
    let mut accepted = Vec::<LabelRect>::new();
    let mut visible_labels = std::collections::HashSet::new();
    for node in candidates {
        let text = short_address(&node.id, 6, 4);
        let width = text.chars().count() as f64 * LABEL_CHAR_WIDTH;
        let below = node.y < GRAPH_HEIGHT / 2.0 + 80.0;
        let top = if below {
            node.y + node.r + 9.0
        } else {
            node.y - node.r - 9.0 - LABEL_HEIGHT
        };
        let rect = LabelRect {
            left: node.x - width / 2.0,
            top,
            right: node.x + width / 2.0,
            bottom: top + LABEL_HEIGHT,
        };
        if accepted.iter().any(|other| rect.overlaps(*other)) {
            continue;
        }
        accepted.push(rect);
        visible_labels.insert(node.id.clone());
    }

    // Fit the viewBox to the actual node bounds so the ring fills the frame at
    // every width; the fixed canvas left large empty margins.
    let pad_x = 78.0;
    let pad_y = 62.0;
    let view_box = format!(
        "{:.1} {:.1} {:.1} {:.1}",
        layout.bounds.min_x - pad_x,
        layout.bounds.min_y - pad_y,
        (layout.bounds.max_x - layout.bounds.min_x + pad_x * 2.0).max(360.0),
        (layout.bounds.max_y - layout.bounds.min_y + pad_y * 2.0).max(320.0)
    );

    let mut legend_nodes: Vec<_> = layout
        .nodes
        .iter()
        .filter(|node| node.is_root)
        .cloned()
        .collect();
    let mut legend_rest: Vec<_> = layout
        .nodes
        .iter()
        .filter(|node| !node.is_root)
        .cloned()
        .collect();
    legend_rest.sort_by(|left, right| {
        right
            .risk_score
            .partial_cmp(&left.risk_score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| left.id.cmp(&right.id))
    });
    legend_nodes.extend(legend_rest);
    legend_nodes.truncate(9);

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
            let label = if visible_labels.contains(&node.id) {
                let text = short_address(&node.id, 6, 4);
                let below = node.y < GRAPH_HEIGHT / 2.0 + 80.0;
                let label_y = if below {
                    node.y + node.r + 9.0 + LABEL_FONT_SIZE
                } else {
                    node.y - node.r - 9.0
                };
                Some(view! {
                    <text
                        class="flow-label font-mono"
                        x=format!("{:.1}", node.x)
                        y=format!("{label_y:.1}")
                        text-anchor="middle"
                        fill="currentColor"
                        font-size=LABEL_FONT_SIZE.to_string()
                        paint-order="stroke"
                        stroke="var(--panel)"
                        stroke-width="4"
                        stroke-linejoin="round"
                    >
                        {text}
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
                    <title>{format!("{} · risk {:.1}", node.id, node.risk_score)}</title>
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
        <Zone label="FLOW GRAPH">
            <ZoneBody class="flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <p class="text-[12.5px] leading-relaxed text-dim">
                        {format!("{} wallets · {} transfers shown. Node size follows value; orange marks risk.", network.stats.nodes, network.stats.edges)}
                    </p>
                </div>
                <div class="mx-auto w-full max-w-[860px] overflow-hidden rounded-[18px] border border-frame bg-panel">
                    <svg
                        class="h-auto w-full text-ghost"
                        viewBox=view_box
                        role="img"
                        aria-label="Wallet flow graph"
                    >
                        <g>{edges}</g>
                        <g>{nodes}</g>
                    </svg>
                </div>
                <div class="flow-legend grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {legend_nodes.into_iter().map(|node| {
                        let tone = risk_band(node.risk_score);
                        let dot = match tone {
                            "critical" => "var(--hazard)",
                            "high" => "rgb(var(--hazard-dim-rgb))",
                            "medium" => "rgb(var(--dim-rgb))",
                            _ => "rgb(var(--ghost-rgb))",
                        };
                        view! {
                            <div class="flex items-center justify-between gap-2 rounded-[12px] border border-frame bg-panel px-3 py-2">
                                <span class="flex min-w-0 items-center gap-2">
                                    <span class="h-2.5 w-2.5 shrink-0 rounded-full" style=format!("background: {dot}")></span>
                                    <span class="truncate font-mono text-[0.72rem] text-dim">{short_address(&node.id, 6, 4)}</span>
                                </span>
                                <span class="font-mono text-[0.68rem] text-ghost">{format!("{:.1}", node.risk_score)}</span>
                            </div>
                        }
                    }).collect_view()}
                </div>
            </ZoneBody>
        </Zone>
    }
}
