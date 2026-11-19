import type {
  WalletNetwork,
  WalletNetworkEdge,
  WalletNetworkNode,
  WalletScanResult,
} from "@/lib/api";

export function makeNode(
  overrides: Partial<WalletNetworkNode> & { id: string },
): WalletNetworkNode {
  return {
    label: null,
    entity_type: "Trader",
    risk_score: 0,
    account_status: "active",
    is_blacklisted: false,
    is_sink: false,
    invalid_address: false,
    hop: 1,
    in_tx_count: 0,
    out_tx_count: 0,
    in_value_eth: 0,
    out_value_eth: 0,
    tx_count: 0,
    degree: 0,
    ...overrides,
  };
}

export function makeEdge(
  source: string,
  target: string,
  overrides: Partial<WalletNetworkEdge> = {},
): WalletNetworkEdge {
  return {
    source,
    target,
    tx_count: 1,
    total_value_eth: 1,
    first_seen: "2026-11-18T00:00:00Z",
    last_seen: "2026-11-19T00:00:00Z",
    flagged_count: 0,
    risk_score: 0,
    ...overrides,
  };
}

export const ROOT = "0x1111111111111111111111111111111111111111";
export const ALPHA = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
export const BETA = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
export const GAMMA = "0xcccccccccccccccccccccccccccccccccccccccc";

export function makeNetwork(overrides: Partial<WalletNetwork> = {}): WalletNetwork {
  const nodes = overrides.nodes ?? [
    makeNode({ id: ROOT, hop: 0, is_root: true, risk_score: 78, out_value_eth: 35, in_value_eth: 10 }),
    makeNode({ id: ALPHA, hop: 1, risk_score: 82, label: "Alpha mule", in_value_eth: 10, out_value_eth: 5 }),
    makeNode({ id: BETA, hop: 1, risk_score: 12, label: "Beta trader", out_value_eth: 30 }),
    makeNode({ id: GAMMA, hop: 2, risk_score: 0, is_sink: true, invalid_address: true }),
  ];
  const edges = overrides.edges ?? [
    makeEdge(ALPHA, ROOT, { tx_count: 2, total_value_eth: 10, risk_score: 82 }),
    makeEdge(ROOT, ALPHA, { tx_count: 1, total_value_eth: 5, risk_score: 82 }),
    makeEdge(ROOT, BETA, { tx_count: 6, total_value_eth: 30, risk_score: 78 }),
    makeEdge(GAMMA, BETA, { tx_count: 1, total_value_eth: 3 }),
  ];

  return {
    root: overrides.root ?? ROOT,
    chain: "ethereum",
    depth: 2,
    direction: "both",
    truncated: false,
    hidden_nodes: 0,
    nodes,
    edges,
    stats:
      overrides.stats ?? {
        nodes: nodes.length,
        edges: edges.length,
        total_edge_value_eth: 48,
        risky_nodes: 2,
        blacklisted_nodes: 0,
        max_hop: 2,
        sink_nodes: 1,
      },
    analysis:
      overrides.analysis ?? {
        clusters: [],
        cycles: [],
        hubs: [],
        bridges: [],
        pass_through: [],
      },
  };
}

export function makeScanResult(
  overrides: Partial<WalletScanResult> = {},
): WalletScanResult {
  return {
    address: ROOT,
    status: "ok",
    risk_score: 78,
    stored_risk_score: 78,
    headline_score: 78,
    headline_level: "HIGH",
    score_delta: 0,
    risk_level: "HIGH",
    confidence: 0.35,
    blacklisted: false,
    model: "Hybrid-ML-v2.1",
    model_health: {
      available: true,
      n_features: 43,
      decision_threshold: 0.5,
    },
    detection_count: 1,
    transaction_count: 9,
    feature_count: 43,
    assessed_at: "2026-11-19T08:00:00Z",
    stale: false,
    cached: false,
    details: {
      breakdown: {
        money_laundering: {
          detected: true,
          confidence: 0.85,
          reasons: ["Structuring: 6 transfers between 9.5 and 9.9 ETH"],
        },
        wash_trading: { detected: false, confidence: 0, reasons: [] },
        scam: { detected: false, confidence: 0, reasons: [] },
        ml_prediction: {
          ml_score: 30.7,
          ml_confidence: 0.35,
          ml_probability: 0.307,
          ml_threshold: 0.5,
          ml_available: true,
          ml_reason: "Random Forest prediction: 30.70% fraud probability",
        },
      },
      deep_scan: null,
      contributions: { ml: 16.9, heuristic: 38.25 },
      window: { tx_count: 9, from: null, to: null, chain: "ethereum" },
      raw_insight: "Rủi ro cao.",
    },
    ai_insight: "Risk 78.0% (HIGH) from 1 signal: money laundering (85% confidence).",
    suggested_actions: ["BLOCK_WALLET"],
    recommended_action: "BLOCK_WALLET",
    ...overrides,
  };
}