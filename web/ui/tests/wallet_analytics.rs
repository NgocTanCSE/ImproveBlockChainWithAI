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

//! Port of `frontend/src/components/wallet/__tests__/wallet-analytics.test.ts`.
//! Expectations are unchanged.

use serde_json::json;

use ui::api::{
    NetworkStats, WalletDeepScan, WalletDeepScanCycle, WalletNetwork, WalletNetworkAnalysis,
    WalletNetworkEdge, WalletNetworkNode, WalletScanResult,
};
use ui::components::wallet::wallet_analytics::{
    build_counterparty_mix, build_verdict_factors, format_eth, format_percent, has_divergence,
    recommended_action, risk_level_from_score, VerdictAction,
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

fn make_network_with(
    nodes: Vec<WalletNetworkNode>,
    edges: Vec<WalletNetworkEdge>,
) -> WalletNetwork {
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

fn make_network() -> WalletNetwork {
    let nodes = vec![
        WalletNetworkNode {
            hop: 0,
            is_root: Some(true),
            risk_score: 78.0,
            out_value_eth: 35.0,
            in_value_eth: 10.0,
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
            hop: 2,
            is_sink: true,
            invalid_address: true,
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
    make_network_with(nodes, edges)
}

fn make_scan_result() -> WalletScanResult {
    serde_json::from_value(json!({
        "address": ROOT,
        "status": "ok",
        "risk_score": 78.0,
        "stored_risk_score": 78.0,
        "headline_score": 78.0,
        "headline_level": "HIGH",
        "score_delta": 0.0,
        "risk_level": "HIGH",
        "confidence": 0.35,
        "blacklisted": false,
        "model": "Hybrid-ML-v2.1",
        "model_health": {
            "available": true,
            "n_features": 43,
            "decision_threshold": 0.5
        },
        "detection_count": 1,
        "transaction_count": 9,
        "feature_count": 43,
        "assessed_at": "2026-11-19T08:00:00Z",
        "stale": false,
        "cached": false,
        "details": {
            "breakdown": {
                "money_laundering": {
                    "detected": true,
                    "confidence": 0.85,
                    "reasons": ["Structuring: 6 transfers between 9.5 and 9.9 ETH"]
                },
                "wash_trading": { "detected": false, "confidence": 0.0, "reasons": [] },
                "scam": { "detected": false, "confidence": 0.0, "reasons": [] },
                "ml_prediction": {
                    "ml_score": 30.7,
                    "ml_confidence": 0.35,
                    "ml_probability": 0.307,
                    "ml_threshold": 0.5,
                    "ml_available": true,
                    "ml_reason": "Random Forest prediction: 30.70% fraud probability"
                }
            },
            "deep_scan": null,
            "contributions": { "ml": 16.9, "heuristic": 38.25 },
            "window": { "tx_count": 9, "from": null, "to": null, "chain": "ethereum" },
            "raw_insight": "Rủi ro cao."
        },
        "ai_insight": "Risk 78.0% (HIGH) from 1 signal: money laundering (85% confidence).",
        "suggested_actions": ["BLOCK_WALLET"],
        "recommended_action": "BLOCK_WALLET"
    }))
    .expect("fixture must deserialize")
}

#[test]
fn counterparty_mix_dedupes_both_directions() {
    let mix = build_counterparty_mix(&make_network());
    let alpha_rows: Vec<_> = mix.rows.iter().filter(|row| row.address == ALPHA).collect();
    assert_eq!(alpha_rows.len(), 1);
    assert_eq!(alpha_rows[0].in_eth, 10.0);
    assert_eq!(alpha_rows[0].out_eth, 5.0);
    assert_eq!(alpha_rows[0].total_eth, 15.0);
    assert_eq!(alpha_rows[0].net_eth, 5.0);
}

#[test]
fn counterparty_mix_totals_share_and_hhi() {
    let mix = build_counterparty_mix(&make_network());
    assert_eq!(mix.totals.in_eth, 10.0);
    assert_eq!(mix.totals.out_eth, 35.0);
    assert_eq!(mix.totals.net_eth, -25.0);
    assert_eq!(mix.totals.counterparties, 2);

    let alpha = mix.rows.iter().find(|row| row.address == ALPHA).unwrap();
    let beta = mix.rows.iter().find(|row| row.address == BETA).unwrap();
    assert!((alpha.share - 15.0 / 45.0).abs() < 1e-12);
    assert!((beta.share - 30.0 / 45.0).abs() < 1e-12);
    assert!((mix.concentration.top1 - 30.0 / 45.0).abs() < 1e-12);
    assert!((mix.concentration.top5 - 1.0).abs() < 1e-12);
    let expected_hhi = (15.0_f64 / 45.0).powi(2) + (30.0_f64 / 45.0).powi(2);
    assert!((mix.concentration.hhi - expected_hhi).abs() < 1e-12);
}

#[test]
fn counterparty_mix_exposure_counts() {
    let network = make_network_with(
        vec![
            WalletNetworkNode {
                hop: 0,
                is_root: Some(true),
                ..make_node(ROOT)
            },
            WalletNetworkNode {
                risk_score: 82.0,
                ..make_node(ALPHA)
            },
            WalletNetworkNode {
                risk_score: 12.0,
                is_blacklisted: true,
                ..make_node(BETA)
            },
            WalletNetworkNode {
                hop: 2,
                invalid_address: true,
                is_sink: true,
                ..make_node(GAMMA)
            },
        ],
        vec![
            WalletNetworkEdge {
                total_value_eth: 20.0,
                ..make_edge(ROOT, ALPHA)
            },
            WalletNetworkEdge {
                total_value_eth: 20.0,
                ..make_edge(ROOT, BETA)
            },
            WalletNetworkEdge {
                total_value_eth: 10.0,
                ..make_edge(GAMMA, ROOT)
            },
        ],
    );
    let mix = build_counterparty_mix(&network);
    assert_eq!(mix.exposure.risky_count, 1);
    assert_eq!(mix.exposure.risky_value_eth, 20.0);
    assert!((mix.exposure.risky_value_pct - 0.4).abs() < 1e-12);
    assert_eq!(mix.exposure.blacklist_count, 1);
    assert_eq!(mix.exposure.invalid_count, 1);
    assert_eq!(mix.exposure.sink_count, 1);
    for row in &mix.rows {
        assert_eq!(row.invalid_address, row.address == GAMMA);
    }
}

#[test]
fn counterparty_mix_top_flows() {
    let mix = build_counterparty_mix(&make_network());
    assert_eq!(mix.top_inflow[0].address, ALPHA);
    assert_eq!(mix.top_outflow[0].address, BETA);
    assert_eq!(mix.top_outflow[0].out_eth, 30.0);
    assert_eq!(mix.top_outflow.len(), 2);
    assert_eq!(mix.top_inflow.len(), 1);
}

#[test]
fn counterparty_mix_composition_and_order() {
    let mix = build_counterparty_mix(&make_network());
    assert_eq!(mix.composition[0].entity_type, "Trader");
    assert_eq!(mix.composition[0].count, 2);
    assert_eq!(mix.rows[0].address, BETA);
}

#[test]
fn counterparty_mix_empty_network_is_safe() {
    let network = make_network_with(
        vec![WalletNetworkNode {
            hop: 0,
            is_root: Some(true),
            ..make_node(ROOT)
        }],
        Vec::new(),
    );
    let mix = build_counterparty_mix(&network);
    assert!(mix.rows.is_empty());
    assert_eq!(mix.concentration.hhi, 0.0);
    assert_eq!(mix.exposure.risky_value_pct, 0.0);
}

#[test]
fn verdict_levels_and_actions() {
    assert_eq!(risk_level_from_score(95.0), "CRITICAL");
    assert_eq!(risk_level_from_score(70.0), "HIGH");
    assert_eq!(risk_level_from_score(50.0), "MEDIUM");
    assert_eq!(risk_level_from_score(49.9), "LOW");

    assert_eq!(recommended_action("LOW", false), VerdictAction::Monitor);
    assert_eq!(recommended_action("MEDIUM", false), VerdictAction::Escalate);
    assert_eq!(
        recommended_action("HIGH", false),
        VerdictAction::BlockWallet
    );
    assert_eq!(
        recommended_action("CRITICAL", false),
        VerdictAction::BlockWallet
    );
    assert_eq!(recommended_action("LOW", true), VerdictAction::BlockWallet);
}

#[test]
fn verdict_factors_are_sorted_from_real_signals() {
    let factors = build_verdict_factors(&make_scan_result());
    let ids: Vec<&str> = factors.iter().map(|factor| factor.id.as_str()).collect();
    assert_eq!(ids, vec!["money_laundering", "ml"]);
    let laundering = factors
        .iter()
        .find(|factor| factor.id == "money_laundering")
        .unwrap();
    assert_eq!(laundering.impact, 85);
    assert_eq!(laundering.source.as_str(), "HEURISTIC");
    assert!(factors[0].impact >= factors[1].impact);
}

#[test]
fn blacklist_factor_has_max_impact() {
    let mut result = make_scan_result();
    result.blacklisted = true;
    result.headline_level = "LOW".to_string();
    result.headline_score = 12.0;
    result.recommended_action = "BLOCK_WALLET".to_string();
    let factors = build_verdict_factors(&result);
    assert_eq!(factors[0].id, "blacklist");
    assert_eq!(factors[0].impact, 100);
    assert_eq!(factors[0].source.as_str(), "BLACKLIST");
}

#[test]
fn divergence_above_twenty_points_is_flagged() {
    let mut result = make_scan_result();
    result.risk_score = 20.0;
    result.stored_risk_score = 90.0;
    result.headline_score = 90.0;
    assert!(has_divergence(Some(&result)));
    let factors = build_verdict_factors(&result);
    assert!(factors
        .iter()
        .any(|factor| factor.id == "divergence" && factor.source.as_str() == "STORED"));
}

#[test]
fn divergence_at_or_below_twenty_points_is_not_flagged() {
    let mut result = make_scan_result();
    result.risk_score = 70.0;
    result.stored_risk_score = 90.0;
    assert!(!has_divergence(Some(&result)));
    assert!(!has_divergence(None));
}

#[test]
fn deep_scan_cycles_and_indicators_become_network_factors() {
    let mut result = make_scan_result();
    let mut indicators = serde_json::Map::new();
    indicators.insert("high_frequency_cycles".to_string(), json!(true));
    indicators.insert("centralized_funding".to_string(), json!(true));
    result.details.as_mut().unwrap().deep_scan = Some(Some(WalletDeepScan {
        wallet: None,
        scan_timestamp: None,
        cycle_detected: Some(true),
        cycles: Some(vec![WalletDeepScanCycle {
            r#type: None,
            counterparty: Some(ALPHA.to_string()),
            out_tx: None,
            in_tx: None,
            time_diff_seconds: Some(90.0),
            value: Some(json!(3)),
        }]),
        trace_back: None,
        risk_indicators: Some(indicators),
        summary: None,
    }));
    let factors = build_verdict_factors(&result);
    assert!(factors
        .iter()
        .any(|factor| factor.id == "network-cycles" && factor.source.as_str() == "NETWORK"));
    assert!(factors
        .iter()
        .any(|factor| factor.id == "network-indicators"));
}

#[test]
fn eth_and_percent_formatting() {
    assert_eq!(format_eth(Some(1.234567), 4), "1.2346");
    assert_eq!(format_eth(Some(0.0), 4), "0");
    assert_eq!(format_eth(Some(1234.5), 4), "1235");
    assert_eq!(format_percent(0.853, 1), "85.3%");
}
