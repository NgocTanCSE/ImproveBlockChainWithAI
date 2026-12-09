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

//! Pure aggregation for the counterparty mix + neural verdict.
//!
//! Port of `frontend/src/components/wallet/wallet-analytics.ts`. Every value is
//! derived from the API payload; nothing is invented.

use std::collections::HashMap;

use crate::api::{WalletNetwork, WalletScanResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CounterpartyDirection {
    In,
    Out,
    Both,
}

impl CounterpartyDirection {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::In => "in",
            Self::Out => "out",
            Self::Both => "both",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyRow {
    pub address: String,
    pub label: Option<String>,
    pub entity_type: String,
    pub risk_score: f64,
    pub account_status: Option<String>,
    pub is_blacklisted: bool,
    pub is_sink: bool,
    pub invalid_address: bool,
    pub in_tx: i64,
    pub out_tx: i64,
    pub in_eth: f64,
    pub out_eth: f64,
    pub total_eth: f64,
    pub net_eth: f64,
    pub share: f64,
    pub direction: CounterpartyDirection,
    pub last_seen: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyTotals {
    pub in_eth: f64,
    pub out_eth: f64,
    pub net_eth: f64,
    pub counterparties: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyConcentration {
    pub top1: f64,
    pub top5: f64,
    pub hhi: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyExposure {
    pub risky_count: usize,
    pub risky_value_eth: f64,
    pub risky_value_pct: f64,
    pub blacklist_count: usize,
    pub invalid_count: usize,
    pub sink_count: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyComposition {
    pub entity_type: String,
    pub count: usize,
    pub value_eth: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CounterpartyMix {
    pub rows: Vec<CounterpartyRow>,
    pub totals: CounterpartyTotals,
    pub concentration: CounterpartyConcentration,
    pub exposure: CounterpartyExposure,
    pub composition: Vec<CounterpartyComposition>,
    pub top_inflow: Vec<CounterpartyRow>,
    pub top_outflow: Vec<CounterpartyRow>,
}

#[derive(Debug, Clone, Default)]
struct Accumulator {
    in_tx: i64,
    out_tx: i64,
    in_eth: f64,
    out_eth: f64,
    last_seen: Option<String>,
}

fn later_timestamp(left: Option<&str>, right: Option<&str>) -> Option<String> {
    match (left, right) {
        (None, other) => other.map(str::to_string),
        (Some(left), None) => Some(left.to_string()),
        // ISO-8601 timestamps sort lexicographically; avoids a date crate.
        (Some(left), Some(right)) => Some(if right > left {
            right.to_string()
        } else {
            left.to_string()
        }),
    }
}

pub fn build_counterparty_mix(network: &WalletNetwork) -> CounterpartyMix {
    let root = &network.root;
    let node_map: HashMap<&str, &crate::api::WalletNetworkNode> = network
        .nodes
        .iter()
        .map(|node| (node.id.as_str(), node))
        .collect();
    let mut accumulators: HashMap<String, Accumulator> = HashMap::new();

    for edge in &network.edges {
        let value = edge.total_value_eth.max(0.0);
        let count = edge.tx_count.max(0);
        if edge.target == *root {
            let item = accumulators.entry(edge.source.clone()).or_default();
            item.in_tx += count;
            item.in_eth += value;
            item.last_seen = later_timestamp(item.last_seen.as_deref(), edge.last_seen.as_deref());
        }
        if edge.source == *root {
            let item = accumulators.entry(edge.target.clone()).or_default();
            item.out_tx += count;
            item.out_eth += value;
            item.last_seen = later_timestamp(item.last_seen.as_deref(), edge.last_seen.as_deref());
        }
    }

    let mut rows: Vec<CounterpartyRow> = accumulators
        .into_iter()
        .map(|(address, item)| {
            let node = node_map.get(address.as_str()).copied();
            let total_eth = item.in_eth + item.out_eth;
            let direction = if item.in_eth > 0.0 && item.out_eth > 0.0 {
                CounterpartyDirection::Both
            } else if item.in_eth > 0.0 {
                CounterpartyDirection::In
            } else {
                CounterpartyDirection::Out
            };
            CounterpartyRow {
                address,
                label: node.and_then(|node| node.label.clone()),
                entity_type: node
                    .map(|node| node.entity_type.clone())
                    .filter(|value| !value.is_empty())
                    .unwrap_or_else(|| "Unknown".to_string()),
                risk_score: node.map(|node| node.risk_score).unwrap_or(0.0),
                account_status: node.and_then(|node| node.account_status.clone()),
                is_blacklisted: node.map(|node| node.is_blacklisted).unwrap_or(false),
                is_sink: node.map(|node| node.is_sink).unwrap_or(false),
                invalid_address: node.map(|node| node.invalid_address).unwrap_or(false),
                in_tx: item.in_tx,
                out_tx: item.out_tx,
                in_eth: item.in_eth,
                out_eth: item.out_eth,
                total_eth,
                net_eth: item.in_eth - item.out_eth,
                share: 0.0,
                direction,
                last_seen: item.last_seen,
            }
        })
        .collect();

    let in_eth: f64 = rows.iter().map(|row| row.in_eth).sum();
    let out_eth: f64 = rows.iter().map(|row| row.out_eth).sum();
    let total_eth = in_eth + out_eth;

    for row in &mut rows {
        row.share = if total_eth > 0.0 {
            row.total_eth / total_eth
        } else {
            0.0
        };
    }
    rows.sort_by(|left, right| {
        right
            .total_eth
            .partial_cmp(&left.total_eth)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                right
                    .risk_score
                    .partial_cmp(&left.risk_score)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| left.address.cmp(&right.address))
    });

    let mut shares: Vec<f64> = rows.iter().map(|row| row.share).collect();
    shares.sort_by(|left, right| right.partial_cmp(left).unwrap_or(std::cmp::Ordering::Equal));
    let hhi: f64 = shares.iter().map(|share| share * share).sum();
    let risky_rows: Vec<&CounterpartyRow> =
        rows.iter().filter(|row| row.risk_score >= 60.0).collect();
    let risky_value_eth: f64 = risky_rows.iter().map(|row| row.total_eth).sum();

    let mut composition_map: HashMap<String, (usize, f64)> = HashMap::new();
    for row in &rows {
        let bucket = composition_map
            .entry(row.entity_type.clone())
            .or_insert((0, 0.0));
        bucket.0 += 1;
        bucket.1 += row.total_eth;
    }
    let mut composition: Vec<CounterpartyComposition> = composition_map
        .into_iter()
        .map(
            |(entity_type, (count, value_eth))| CounterpartyComposition {
                entity_type,
                count,
                value_eth,
            },
        )
        .collect();
    composition.sort_by(|left, right| {
        right
            .value_eth
            .partial_cmp(&left.value_eth)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| right.count.cmp(&left.count))
            .then_with(|| left.entity_type.cmp(&right.entity_type))
    });

    let mut top_inflow: Vec<CounterpartyRow> = rows
        .iter()
        .filter(|row| row.in_eth > 0.0)
        .cloned()
        .collect();
    top_inflow.sort_by(|left, right| {
        right
            .in_eth
            .partial_cmp(&left.in_eth)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| left.address.cmp(&right.address))
    });
    top_inflow.truncate(5);

    let mut top_outflow: Vec<CounterpartyRow> = rows
        .iter()
        .filter(|row| row.out_eth > 0.0)
        .cloned()
        .collect();
    top_outflow.sort_by(|left, right| {
        right
            .out_eth
            .partial_cmp(&left.out_eth)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| left.address.cmp(&right.address))
    });
    top_outflow.truncate(5);

    CounterpartyMix {
        totals: CounterpartyTotals {
            in_eth,
            out_eth,
            net_eth: in_eth - out_eth,
            counterparties: rows.len(),
        },
        concentration: CounterpartyConcentration {
            top1: shares.first().copied().unwrap_or(0.0),
            top5: shares.iter().take(5).sum(),
            hhi,
        },
        exposure: CounterpartyExposure {
            risky_count: risky_rows.len(),
            risky_value_eth,
            risky_value_pct: if total_eth > 0.0 {
                risky_value_eth / total_eth
            } else {
                0.0
            },
            blacklist_count: rows.iter().filter(|row| row.is_blacklisted).count(),
            invalid_count: rows.iter().filter(|row| row.invalid_address).count(),
            sink_count: rows.iter().filter(|row| row.is_sink).count(),
        },
        rows,
        composition,
        top_inflow,
        top_outflow,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VerdictFactorSource {
    Blacklist,
    Heuristic,
    Ml,
    Network,
    Stored,
}

impl VerdictFactorSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Blacklist => "BLACKLIST",
            Self::Heuristic => "HEURISTIC",
            Self::Ml => "ML",
            Self::Network => "NETWORK",
            Self::Stored => "STORED",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct VerdictFactor {
    pub id: String,
    pub label: String,
    pub source: VerdictFactorSource,
    pub impact: i64,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VerdictAction {
    Monitor,
    Escalate,
    BlockWallet,
}

impl VerdictAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Monitor => "MONITOR",
            Self::Escalate => "ESCALATE",
            Self::BlockWallet => "BLOCK_WALLET",
        }
    }
}

pub fn risk_level_from_score(score: f64) -> &'static str {
    if score >= 90.0 {
        "CRITICAL"
    } else if score >= 70.0 {
        "HIGH"
    } else if score >= 50.0 {
        "MEDIUM"
    } else {
        "LOW"
    }
}

pub fn recommended_action(level: &str, blacklisted: bool) -> VerdictAction {
    if blacklisted {
        return VerdictAction::BlockWallet;
    }
    match level {
        "HIGH" | "CRITICAL" => VerdictAction::BlockWallet,
        "MEDIUM" => VerdictAction::Escalate,
        _ => VerdictAction::Monitor,
    }
}

pub fn build_verdict_factors(result: &WalletScanResult) -> Vec<VerdictFactor> {
    let mut factors: Vec<VerdictFactor> = Vec::new();
    let breakdown = result
        .details
        .as_ref()
        .and_then(|details| details.breakdown.as_ref());
    let deep_scan = result
        .details
        .as_ref()
        .and_then(|details| details.deep_scan.as_ref())
        .and_then(|value| value.as_ref());

    if result.blacklisted {
        factors.push(VerdictFactor {
            id: "blacklist".to_string(),
            label: "Blacklist match".to_string(),
            source: VerdictFactorSource::Blacklist,
            impact: 100,
            detail: Some("Address is on the active blacklist; score override applies.".to_string()),
        });
    }

    let signals: [(&str, &str); 3] = [
        ("money_laundering", "Money laundering"),
        ("wash_trading", "Wash trading"),
        ("scam", "Scam behaviour"),
    ];
    for (key, label) in signals {
        let signal = breakdown.map(|breakdown| match key {
            "money_laundering" => Some(&breakdown.money_laundering),
            "wash_trading" => Some(&breakdown.wash_trading),
            _ => Some(&breakdown.scam),
        });
        if let Some(Some(signal)) = signal {
            if signal.detected {
                factors.push(VerdictFactor {
                    id: key.to_string(),
                    label: label.to_string(),
                    source: VerdictFactorSource::Heuristic,
                    impact: (signal.confidence * 100.0).round() as i64,
                    detail: if signal.reasons.is_empty() {
                        None
                    } else {
                        Some(signal.reasons.join(" · "))
                    },
                });
            }
        }
    }

    if let Some(ml) = breakdown.map(|breakdown| &breakdown.ml_prediction) {
        if ml.ml_available && ml.ml_score > 0.0 {
            let threshold = ml
                .ml_threshold
                .map(|threshold| format!(" · decision threshold {:.0}%", threshold * 100.0))
                .unwrap_or_default();
            factors.push(VerdictFactor {
                id: "ml".to_string(),
                label: "ML fraud probability".to_string(),
                source: VerdictFactorSource::Ml,
                impact: ml.ml_score.round() as i64,
                detail: Some(format!(
                    "Confidence {:.0}%{}",
                    ml.ml_confidence * 100.0,
                    threshold
                )),
            });
        }
    }

    if let Some(deep_scan) = deep_scan {
        let cycles = deep_scan
            .cycles
            .as_ref()
            .map(|cycles| cycles.len())
            .unwrap_or(0);
        let indicators: Vec<&String> = deep_scan
            .risk_indicators
            .as_ref()
            .map(|map| {
                map.iter()
                    .filter(|(_, value)| is_truthy(value))
                    .map(|(key, _)| key)
                    .collect()
            })
            .unwrap_or_default();
        if cycles > 0 {
            factors.push(VerdictFactor {
                id: "network-cycles".to_string(),
                label: format!(
                    "{cycles} return cycle{}",
                    if cycles == 1 { "" } else { "s" }
                ),
                source: VerdictFactorSource::Network,
                impact: (40 + cycles as i64 * 15).min(100),
                detail: Some("Funds returning to the origin within a short window.".to_string()),
            });
        }
        if !indicators.is_empty() {
            factors.push(VerdictFactor {
                id: "network-indicators".to_string(),
                label: format!(
                    "{} network indicator{}",
                    indicators.len(),
                    if indicators.len() == 1 { "" } else { "s" }
                ),
                source: VerdictFactorSource::Network,
                impact: (35 + indicators.len() as i64 * 12).min(90),
                detail: Some(
                    indicators
                        .iter()
                        .map(|key| key.replace('_', " "))
                        .collect::<Vec<_>>()
                        .join(" · "),
                ),
            });
        }
    }

    let divergence = (result.stored_risk_score - result.risk_score).abs();
    if result.score_retained && result.retained_score > result.assessment_score {
        factors.push(VerdictFactor {
            id: "retained".to_string(),
            label: "Standing intelligence retained".to_string(),
            source: VerdictFactorSource::Stored,
            impact: (result.retained_score.round() as i64).min(100),
            detail: Some(format!(
                "This scan assessed {:.1}; the higher {:.1} standing score ({}) is kept for screening.",
                result.assessment_score,
                result.retained_score,
                if result.score_source.is_empty() {
                    "external"
                } else {
                    result.score_source.as_str()
                },
            )),
        });
    } else if divergence > 20.0 {
        factors.push(VerdictFactor {
            id: "divergence".to_string(),
            label: "Stored/model divergence".to_string(),
            source: VerdictFactorSource::Stored,
            impact: (divergence.round() as i64).min(100),
            detail: Some(format!(
                "Stored {:.1} vs model {:.1} — stored-only signal retained.",
                result.stored_risk_score, result.risk_score
            )),
        });
    }

    factors.sort_by(|left, right| {
        right
            .impact
            .cmp(&left.impact)
            .then_with(|| left.id.cmp(&right.id))
    });
    factors
}

pub fn has_divergence(result: Option<&WalletScanResult>) -> bool {
    result
        .map(|result| {
            result.score_retained || (result.stored_risk_score - result.risk_score).abs() > 20.0
        })
        .unwrap_or(false)
}

fn js_to_fixed(value: f64, digits: usize) -> String {
    // JS `toFixed` rounds halves away from zero; Rust's formatter uses
    // round-half-even, so round first and then format.
    let factor = 10f64.powi(digits as i32);
    let rounded = (value * factor).round() / factor;
    format!("{rounded:.digits$}")
}

pub fn format_eth(value: Option<f64>, digits: usize) -> String {
    let numeric = value.unwrap_or(0.0);
    if !numeric.is_finite() {
        return "0".to_string();
    }
    let absolute = numeric.abs();
    if absolute >= 1000.0 {
        js_to_fixed(numeric, 0)
    } else if absolute >= 1.0 {
        js_to_fixed(numeric, digits)
    } else if absolute == 0.0 {
        "0".to_string()
    } else {
        js_to_fixed(numeric, (digits + 3).min(8))
    }
}

pub fn format_percent(value: f64, digits: usize) -> String {
    format!("{:.digits$}%", value * 100.0)
}

fn is_truthy(value: &serde_json::Value) -> bool {
    match value {
        serde_json::Value::Null => false,
        serde_json::Value::Bool(value) => *value,
        serde_json::Value::Number(value) => value.as_f64().map(|v| v != 0.0).unwrap_or(false),
        serde_json::Value::String(value) => !value.is_empty(),
        serde_json::Value::Array(value) => !value.is_empty(),
        serde_json::Value::Object(value) => !value.is_empty(),
    }
}
