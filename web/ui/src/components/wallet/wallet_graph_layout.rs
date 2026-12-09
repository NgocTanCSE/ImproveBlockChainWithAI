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

//! Deterministic multi-hop layout for the wallet flow graph.
//!
//! 1:1 port of `frontend/src/components/wallet/wallet-graph-layout.ts`.
//! Pure functions only; no DOM, no random numbers.

use std::collections::{HashMap, HashSet};

use crate::api::{WalletNetworkEdge, WalletNetworkNode};

pub const GRAPH_WIDTH: f64 = 1000.0;
pub const GRAPH_HEIGHT: f64 = 700.0;

const CENTER_X: f64 = GRAPH_WIDTH / 2.0;
const CENTER_Y: f64 = GRAPH_HEIGHT / 2.0;
const RING_RADIUS: [f64; 4] = [0.0, 170.0, 265.0, 325.0];
const MIN_ANGLE_GAP: f64 = (2.0 * std::f64::consts::PI) / 90.0;

#[derive(Debug, Clone, PartialEq)]
pub struct PositionedNode {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub r: f64,
    pub hop: i64,
    pub value_eth: f64,
    pub risk_score: f64,
    pub is_root: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GraphBounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GraphLayout {
    pub root: String,
    pub nodes: Vec<PositionedNode>,
    pub labels: HashSet<String>,
    pub bounds: GraphBounds,
}

pub fn short_address(address: &str, head: usize, tail: usize) -> String {
    if address.is_empty() {
        return "—".to_string();
    }
    if address.chars().count() <= head + tail + 3 {
        return address.to_string();
    }
    let start: String = address.chars().take(head).collect();
    let end: String = address
        .chars()
        .rev()
        .take(tail)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{start}…{end}")
}

pub fn risk_band(score: f64) -> &'static str {
    if score >= 90.0 {
        "critical"
    } else if score >= 70.0 {
        "high"
    } else if score >= 50.0 {
        "medium"
    } else {
        "low"
    }
}

/// Stable 32-bit string hash (FNV-1a) used for deterministic jitter.
pub fn hash_string(value: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in value.encode_utf16() {
        hash ^= unit as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

pub fn deterministic_jitter(value: &str, span: f64) -> f64 {
    let normalized = hash_string(value) as f64 / 0xffff_ffffu32 as f64;
    (normalized * 2.0 - 1.0) * span
}

fn node_value(node: &WalletNetworkNode) -> f64 {
    (node.in_value_eth + node.out_value_eth).max(0.0)
}

fn resolve_root(nodes: &[WalletNetworkNode], root_id: Option<&str>) -> String {
    if let Some(root_id) = root_id {
        if nodes.iter().any(|node| node.id == root_id) {
            return root_id.to_string();
        }
    }
    if let Some(flagged) = nodes.iter().find(|node| node.is_root.unwrap_or(false)) {
        return flagged.id.clone();
    }
    if let Some(zero_hop) = nodes.iter().find(|node| node.hop == 0) {
        return zero_hop.id.clone();
    }
    nodes
        .first()
        .map(|node| node.id.clone())
        .unwrap_or_default()
}

fn parent_angles(
    node: &WalletNetworkNode,
    nodes_by_id: &HashMap<String, &WalletNetworkNode>,
    edges: &[WalletNetworkEdge],
    placed: &HashMap<String, f64>,
    previous_hop: i64,
) -> Vec<f64> {
    let mut angles = Vec::new();
    for edge in edges {
        if edge.target == node.id {
            if let Some(source) = nodes_by_id.get(&edge.source) {
                if source.hop == previous_hop {
                    if let Some(angle) = placed.get(&source.id) {
                        angles.push(*angle);
                    }
                }
            }
        }
        if edge.source == node.id {
            if let Some(target) = nodes_by_id.get(&edge.target) {
                if target.hop == previous_hop {
                    if let Some(angle) = placed.get(&target.id) {
                        angles.push(*angle);
                    }
                }
            }
        }
    }
    angles
}

pub fn build_graph_layout(
    nodes: &[WalletNetworkNode],
    edges: &[WalletNetworkEdge],
    root_id: Option<&str>,
) -> GraphLayout {
    let root = resolve_root(nodes, root_id);
    if nodes.is_empty() {
        return GraphLayout {
            root,
            nodes: Vec::new(),
            labels: HashSet::new(),
            bounds: GraphBounds {
                min_x: CENTER_X,
                min_y: CENTER_Y,
                max_x: CENTER_X,
                max_y: CENTER_Y,
            },
        };
    }

    let nodes_by_id: HashMap<String, &WalletNetworkNode> =
        nodes.iter().map(|node| (node.id.clone(), node)).collect();
    let max_value = nodes
        .iter()
        .map(node_value)
        .fold(1.0_f64, |acc, value| acc.max(value));
    let mut placed: HashMap<String, f64> = HashMap::new();
    let mut positioned: Vec<PositionedNode> = Vec::new();

    let root_node = nodes_by_id.get(&root);
    let root_value = root_node.map(|node| node_value(node)).unwrap_or(0.0);
    positioned.push(PositionedNode {
        id: root.clone(),
        x: CENTER_X,
        y: CENTER_Y,
        r: 30.0,
        hop: 0,
        value_eth: root_value,
        risk_score: root_node.map(|node| node.risk_score).unwrap_or(0.0),
        is_root: true,
    });
    placed.insert(root.clone(), -std::f64::consts::FRAC_PI_2);

    let mut by_hop: HashMap<i64, Vec<&WalletNetworkNode>> = HashMap::new();
    for node in nodes {
        if node.id == root {
            continue;
        }
        let hop = node.hop.clamp(1, 3);
        by_hop.entry(hop).or_default().push(node);
    }

    for hop in [1_i64, 2, 3] {
        let Some(bucket) = by_hop.get(&hop) else {
            continue;
        };
        if bucket.is_empty() {
            continue;
        }
        let radius = RING_RADIUS[hop as usize];

        let mut entries: Vec<(&WalletNetworkNode, f64, f64)> = bucket
            .iter()
            .copied()
            .map(|node| {
                let value = node_value(node);
                let base = if hop == 1 {
                    -std::f64::consts::FRAC_PI_2
                } else {
                    let angles = parent_angles(node, &nodes_by_id, edges, &placed, hop - 1);
                    if angles.is_empty() {
                        let jitter = deterministic_jitter(&node.id, 1.0);
                        jitter.sin().atan2(jitter.cos())
                    } else {
                        let sin: f64 = angles.iter().map(|angle| angle.sin()).sum();
                        let cos: f64 = angles.iter().map(|angle| angle.cos()).sum();
                        sin.atan2(cos)
                    }
                };
                let desired =
                    base + deterministic_jitter(&node.id, if hop == 1 { 0.18 } else { 0.1 });
                (node, value, desired)
            })
            .collect();

        if hop == 1 {
            entries.sort_by(|left, right| {
                right
                    .1
                    .partial_cmp(&left.1)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| left.0.id.cmp(&right.0.id))
            });
        } else {
            entries.sort_by(|left, right| {
                left.2
                    .partial_cmp(&right.2)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| left.0.id.cmp(&right.0.id))
            });
        }

        let count = entries.len();
        let offset = if hop == 1 {
            -std::f64::consts::FRAC_PI_2
        } else {
            entries[0].2 - MIN_ANGLE_GAP.min((2.0 * std::f64::consts::PI) / count as f64 / 2.0)
        };
        let step = (2.0 * std::f64::consts::PI) / count as f64;

        for (index, (node, value, _)) in entries.iter().enumerate() {
            let angle = offset + step * index as f64;
            placed.insert(node.id.clone(), angle);
            positioned.push(PositionedNode {
                id: node.id.clone(),
                x: CENTER_X + radius * angle.cos(),
                y: CENTER_Y + radius * angle.sin(),
                r: 9.0 + 20.0 * (value / max_value).sqrt(),
                hop,
                value_eth: *value,
                risk_score: node.risk_score,
                is_root: false,
            });
        }
    }

    let mut label_candidates: Vec<&PositionedNode> =
        positioned.iter().filter(|node| !node.is_root).collect();
    label_candidates.sort_by(|left, right| {
        right
            .value_eth
            .partial_cmp(&left.value_eth)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                right
                    .risk_score
                    .partial_cmp(&left.risk_score)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| left.id.cmp(&right.id))
    });
    let mut labels = HashSet::new();
    labels.insert(root.clone());
    for node in label_candidates {
        if labels.len() >= 13 {
            break;
        }
        labels.insert(node.id.clone());
    }

    let mut bounds = GraphBounds {
        min_x: CENTER_X,
        min_y: CENTER_Y,
        max_x: CENTER_X,
        max_y: CENTER_Y,
    };
    for node in &positioned {
        bounds.min_x = bounds.min_x.min(node.x - node.r);
        bounds.min_y = bounds.min_y.min(node.y - node.r);
        bounds.max_x = bounds.max_x.max(node.x + node.r);
        bounds.max_y = bounds.max_y.max(node.y + node.r);
    }

    GraphLayout {
        root,
        nodes: positioned,
        labels,
        bounds,
    }
}

pub fn edge_width(tx_count: i64) -> f64 {
    let count = (tx_count as f64).max(1.0);
    0.8 + (count + 1.0).log2().min(3.6)
}

pub fn edge_opacity(edge: &WalletNetworkEdge, highlight: Option<&HashSet<String>>) -> f64 {
    match highlight {
        None => 0.55,
        Some(set) if set.is_empty() => 0.55,
        Some(set) if set.contains(&edge.source) || set.contains(&edge.target) => 0.95,
        Some(_) => 0.08,
    }
}

pub fn node_matches_highlight(id: &str, highlight: Option<&HashSet<String>>) -> bool {
    match highlight {
        None => true,
        Some(set) if set.is_empty() => true,
        Some(set) => set.contains(id),
    }
}
