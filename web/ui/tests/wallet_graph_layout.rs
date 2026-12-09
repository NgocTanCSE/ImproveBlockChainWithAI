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

//! Port of `frontend/src/components/wallet/__tests__/wallet-graph-layout.test.ts`.
//! Expectations are unchanged.

use std::collections::HashSet;

use ui::api::{
    NetworkStats, WalletNetwork, WalletNetworkAnalysis, WalletNetworkEdge, WalletNetworkNode,
};
use ui::components::wallet::wallet_graph_layout::{
    build_graph_layout, deterministic_jitter, risk_band, short_address, GRAPH_HEIGHT, GRAPH_WIDTH,
};

const ROOT: &str = "0x1111111111111111111111111111111111111111";
const ALPHA: &str = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BETA: &str = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const GAMMA: &str = "0xcccccccccccccccccccccccccccccccccccccccc";

fn make_node(id: &str) -> WalletNetworkNode {
    WalletNetworkNode {
        id: id.to_string(),
        label: None,
        entity_type: "Trader".to_string(),
        risk_score: 0.0,
        account_status: Some("active".to_string()),
        is_blacklisted: false,
        is_sink: false,
        invalid_address: false,
        hop: 1,
        is_root: None,
        in_tx_count: 0,
        out_tx_count: 0,
        in_value_eth: 0.0,
        out_value_eth: 0.0,
        tx_count: 0,
        degree: 0,
    }
}

fn make_edge(source: &str, target: &str) -> WalletNetworkEdge {
    WalletNetworkEdge {
        source: source.to_string(),
        target: target.to_string(),
        tx_count: 1,
        total_value_eth: 1.0,
        first_seen: Some("2026-11-18T00:00:00Z".to_string()),
        last_seen: Some("2026-11-19T00:00:00Z".to_string()),
        flagged_count: 0,
        risk_score: 0.0,
    }
}

fn make_network() -> WalletNetwork {
    let nodes = vec![
        WalletNetworkNode {
            risk_score: 78.0,
            out_value_eth: 35.0,
            in_value_eth: 10.0,
            hop: 0,
            is_root: Some(true),
            ..make_node(ROOT)
        },
        WalletNetworkNode {
            risk_score: 82.0,
            label: Some("Alpha mule".to_string()),
            in_value_eth: 10.0,
            out_value_eth: 5.0,
            ..make_node(ALPHA)
        },
        WalletNetworkNode {
            risk_score: 12.0,
            label: Some("Beta trader".to_string()),
            out_value_eth: 30.0,
            ..make_node(BETA)
        },
        WalletNetworkNode {
            is_sink: true,
            invalid_address: true,
            hop: 2,
            ..make_node(GAMMA)
        },
    ];
    let edges = vec![
        WalletNetworkEdge {
            tx_count: 2,
            total_value_eth: 10.0,
            risk_score: 82.0,
            ..make_edge(ALPHA, ROOT)
        },
        WalletNetworkEdge {
            tx_count: 1,
            total_value_eth: 5.0,
            risk_score: 82.0,
            ..make_edge(ROOT, ALPHA)
        },
        WalletNetworkEdge {
            tx_count: 6,
            total_value_eth: 30.0,
            risk_score: 78.0,
            ..make_edge(ROOT, BETA)
        },
        WalletNetworkEdge {
            tx_count: 1,
            total_value_eth: 3.0,
            ..make_edge(GAMMA, BETA)
        },
    ];
    WalletNetwork {
        root: ROOT.to_string(),
        chain: "ethereum".to_string(),
        depth: 2,
        direction: "both".to_string(),
        truncated: false,
        hidden_nodes: 0,
        stats: NetworkStats {
            nodes: nodes.len() as i64,
            edges: edges.len() as i64,
            total_edge_value_eth: 48.0,
            risky_nodes: 2,
            blacklisted_nodes: 0,
            max_hop: 2,
            sink_nodes: 1,
        },
        analysis: WalletNetworkAnalysis {
            clusters: Vec::new(),
            cycles: Vec::new(),
            hubs: Vec::new(),
            bridges: Vec::new(),
            pass_through: Vec::new(),
        },
        nodes,
        edges,
    }
}

fn close(left: f64, right: f64, epsilon: f64) -> bool {
    (left - right).abs() <= epsilon
}

#[test]
fn root_at_centre_and_hop_one_on_first_ring() {
    let network = make_network();
    let layout = build_graph_layout(&network.nodes, &network.edges, None);
    let root = layout.nodes.iter().find(|node| node.id == ROOT).unwrap();
    let alpha = layout.nodes.iter().find(|node| node.id == ALPHA).unwrap();
    assert!(close(root.x, GRAPH_WIDTH / 2.0, 1e-9));
    assert!(close(root.y, GRAPH_HEIGHT / 2.0, 1e-9));
    let radius =
        ((alpha.x - GRAPH_WIDTH / 2.0).powi(2) + (alpha.y - GRAPH_HEIGHT / 2.0).powi(2)).sqrt();
    assert!(close(radius, 170.0, 1.0));
}

#[test]
fn layout_is_deterministic() {
    let network = make_network();
    let first = build_graph_layout(&network.nodes, &network.edges, None);
    let second = build_graph_layout(&network.nodes, &network.edges, None);
    assert_eq!(first, second);
}

#[test]
fn single_node_has_finite_coordinates() {
    let nodes = vec![WalletNetworkNode {
        hop: 0,
        is_root: Some(true),
        ..make_node(ROOT)
    }];
    let layout = build_graph_layout(&nodes, &[], None);
    assert_eq!(layout.nodes.len(), 1);
    for node in &layout.nodes {
        assert!(node.x.is_finite() && node.y.is_finite() && node.r.is_finite());
    }
}

#[test]
fn eighty_nodes_have_finite_unique_coordinates() {
    let mut nodes = vec![WalletNetworkNode {
        hop: 0,
        is_root: Some(true),
        ..make_node(ROOT)
    }];
    let mut edges = Vec::new();
    for index in 0..79 {
        let id = format!("0x{index:040}");
        nodes.push(WalletNetworkNode {
            hop: if index % 2 == 0 { 1 } else { 2 },
            out_value_eth: 1.0 + index as f64,
            ..make_node(&id)
        });
        if index % 2 == 0 {
            edges.push(make_edge(&id, ROOT));
        } else {
            edges.push(make_edge(ROOT, &id));
        }
    }
    let layout = build_graph_layout(&nodes, &edges, None);
    assert_eq!(layout.nodes.len(), 80);
    let mut coordinates = HashSet::new();
    for node in &layout.nodes {
        assert!(node.x.is_finite() && node.y.is_finite());
        assert!((0.0..=GRAPH_WIDTH).contains(&node.x));
        assert!((0.0..=GRAPH_HEIGHT).contains(&node.y));
        coordinates.insert(format!("{:.2}:{:.2}", node.x, node.y));
    }
    assert_eq!(coordinates.len(), 80);
}

#[test]
fn hop_two_nodes_stay_near_parent_branch() {
    let nodes = vec![
        WalletNetworkNode {
            hop: 0,
            is_root: Some(true),
            ..make_node(ROOT)
        },
        WalletNetworkNode {
            out_value_eth: 10.0,
            ..make_node(ALPHA)
        },
        WalletNetworkNode {
            out_value_eth: 5.0,
            ..make_node(BETA)
        },
        WalletNetworkNode {
            hop: 2,
            ..make_node(GAMMA)
        },
    ];
    let edges = vec![
        make_edge(ROOT, ALPHA),
        make_edge(ROOT, BETA),
        make_edge(ALPHA, GAMMA),
    ];
    let layout = build_graph_layout(&nodes, &edges, None);
    let angle_of = |id: &str| {
        let node = layout.nodes.iter().find(|node| node.id == id).unwrap();
        (node.y - GRAPH_HEIGHT / 2.0).atan2(node.x - GRAPH_WIDTH / 2.0)
    };
    let distance = |left: f64, right: f64| {
        let diff = (left - right).abs() % (2.0 * std::f64::consts::PI);
        diff.min(2.0 * std::f64::consts::PI - diff)
    };
    assert!(distance(angle_of(ALPHA), angle_of(GAMMA)) < distance(angle_of(BETA), angle_of(GAMMA)));
}

#[test]
fn root_override_wins() {
    let network = make_network();
    let layout = build_graph_layout(&network.nodes, &network.edges, Some(BETA));
    assert_eq!(layout.root, BETA);
    let root = layout.nodes.iter().find(|node| node.id == BETA).unwrap();
    assert!(close(root.x, GRAPH_WIDTH / 2.0, 1e-9));
    assert!(close(root.y, GRAPH_HEIGHT / 2.0, 1e-9));
}

#[test]
fn risk_bands_use_engine_thresholds() {
    assert_eq!(risk_band(95.0), "critical");
    assert_eq!(risk_band(90.0), "critical");
    assert_eq!(risk_band(89.9), "high");
    assert_eq!(risk_band(70.0), "high");
    assert_eq!(risk_band(69.9), "medium");
    assert_eq!(risk_band(50.0), "medium");
    assert_eq!(risk_band(49.9), "low");
}

#[test]
fn short_address_behaviour() {
    assert_eq!(short_address("0x1234", 8, 6), "0x1234");
    assert_eq!(short_address("0x1234567890abcdef", 8, 6), "0x123456…abcdef");
    assert!(short_address(ALPHA, 8, 6).contains('…'));
    assert_eq!(short_address("", 8, 6), "—");
}

#[test]
fn deterministic_jitter_is_bounded() {
    for value in [ROOT, ALPHA, BETA, GAMMA] {
        let jitter = deterministic_jitter(value, 0.12);
        assert!((-0.12..=0.12).contains(&jitter));
        assert_eq!(deterministic_jitter(value, 0.12), jitter);
    }
}
