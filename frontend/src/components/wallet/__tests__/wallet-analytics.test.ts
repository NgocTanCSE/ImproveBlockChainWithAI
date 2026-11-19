import {
  buildCounterpartyMix,
  buildVerdictFactors,
  hasDivergence,
  recommendedAction,
  riskLevelFromScore,
} from "../wallet-analytics";
import {
  ALPHA,
  BETA,
  GAMMA,
  ROOT,
  makeEdge,
  makeNetwork,
  makeNode,
  makeScanResult,
} from "../wallet-test-fixtures";

describe("counterparty mix", () => {
  it("dedupes both directions for the same counterparty", () => {
    const mix = buildCounterpartyMix(makeNetwork());
    const alphaRows = mix.rows.filter((row) => row.address === ALPHA);
    expect(alphaRows).toHaveLength(1);
    expect(alphaRows[0].inEth).toBe(10);
    expect(alphaRows[0].outEth).toBe(5);
    expect(alphaRows[0].totalEth).toBe(15);
    expect(alphaRows[0].direction).toBe("both");
  });

  it("computes totals, share and HHI from root-incident edges only", () => {
    const mix = buildCounterpartyMix(makeNetwork());
    expect(mix.totals.inEth).toBe(10);
    expect(mix.totals.outEth).toBe(35);
    expect(mix.totals.netEth).toBe(-25);
    expect(mix.totals.counterparties).toBe(2);

    const alpha = mix.rows.find((row) => row.address === ALPHA);
    const beta = mix.rows.find((row) => row.address === BETA);
    expect(alpha?.share).toBeCloseTo(15 / 45);
    expect(beta?.share).toBeCloseTo(30 / 45);
    expect(mix.concentration.top1).toBeCloseTo(30 / 45);
    expect(mix.concentration.top5).toBeCloseTo(1);
    expect(mix.concentration.hhi).toBeCloseTo((15 / 45) ** 2 + (30 / 45) ** 2);
  });

  it("calculates risk exposure by value and blacklist/invalid/sink counts", () => {
    const network = makeNetwork({
      nodes: [
        makeNode({ id: ROOT, hop: 0, is_root: true }),
        makeNode({ id: ALPHA, hop: 1, risk_score: 82 }),
        makeNode({ id: BETA, hop: 1, risk_score: 12, is_blacklisted: true }),
        makeNode({ id: GAMMA, hop: 2, invalid_address: true, is_sink: true }),
      ],
      edges: [
        makeEdge(ROOT, ALPHA, { total_value_eth: 20, risk_score: 82 }),
        makeEdge(ROOT, BETA, { total_value_eth: 20, risk_score: 12 }),
        makeEdge(GAMMA, ROOT, { total_value_eth: 10, risk_score: 0 }),
      ],
    });
    const mix = buildCounterpartyMix(network);
    expect(mix.exposure.riskyCount).toBe(1);
    expect(mix.exposure.riskyValueEth).toBe(20);
    expect(mix.exposure.riskyValuePct).toBeCloseTo(0.4);
    expect(mix.exposure.blacklistCount).toBe(1);
    expect(mix.exposure.invalidCount).toBe(1);
    expect(mix.exposure.sinkCount).toBe(1);
    for (const row of mix.rows) {
      expect(row.invalidAddress).toBe(row.address === GAMMA);
    }
  });

  it("returns top inflow/outflow ordered by value", () => {
    const mix = buildCounterpartyMix(makeNetwork());
    expect(mix.topInflow[0].address).toBe(ALPHA);
    expect(mix.topOutflow[0].address).toBe(BETA);
    expect(mix.topOutflow[0].outEth).toBe(30);
    expect(mix.topOutflow).toHaveLength(2);
    expect(mix.topInflow).toHaveLength(1);
  });

  it("groups composition and sorts rows by total value", () => {
    const mix = buildCounterpartyMix(makeNetwork());
    expect(mix.composition[0].entityType).toBe("Trader");
    expect(mix.composition[0].count).toBe(2);
    expect(mix.rows[0].address).toBe(BETA);
  });

  it("handles an empty network without dividing by zero", () => {
    const empty = makeNetwork({ nodes: [makeNode({ id: ROOT, hop: 0, is_root: true })], edges: [] });
    const mix = buildCounterpartyMix(empty);
    expect(mix.rows).toHaveLength(0);
    expect(mix.concentration.hhi).toBe(0);
    expect(mix.exposure.riskyValuePct).toBe(0);
  });
});

describe("neural verdict", () => {
  it("maps score bands to the engine thresholds", () => {
    expect(riskLevelFromScore(95)).toBe("CRITICAL");
    expect(riskLevelFromScore(70)).toBe("HIGH");
    expect(riskLevelFromScore(50)).toBe("MEDIUM");
    expect(riskLevelFromScore(49.9)).toBe("LOW");
  });

  it("maps levels to actions with a blacklist override", () => {
    expect(recommendedAction("LOW", false)).toBe("MONITOR");
    expect(recommendedAction("MEDIUM", false)).toBe("ESCALATE");
    expect(recommendedAction("HIGH", false)).toBe("BLOCK_WALLET");
    expect(recommendedAction("CRITICAL", false)).toBe("BLOCK_WALLET");
    expect(recommendedAction("LOW", true)).toBe("BLOCK_WALLET");
  });

  it("builds ranked factors from real signals", () => {
    const factors = buildVerdictFactors(makeScanResult());
    expect(factors.map((factor) => factor.id)).toEqual(["money_laundering", "ml"]);
    const laundering = factors.find((factor) => factor.id === "money_laundering");
    expect(laundering?.impact).toBe(85);
    expect(laundering?.source).toBe("HEURISTIC");
    expect(factors[0].impact).toBeGreaterThanOrEqual(factors[1].impact);
  });

  it("adds a blacklist factor at maximum impact", () => {
    const factors = buildVerdictFactors(
      makeScanResult({
        blacklisted: true,
        headline_level: "LOW",
        headline_score: 12,
        recommended_action: "BLOCK_WALLET",
      }),
    );
    expect(factors[0]).toMatchObject({ id: "blacklist", impact: 100, source: "BLACKLIST" });
  });

  it("flags stored/model divergence above 20 points", () => {
    const result = makeScanResult({ risk_score: 20, stored_risk_score: 90, headline_score: 90 });
    expect(hasDivergence(result)).toBe(true);
    const factors = buildVerdictFactors(result);
    expect(factors.some((factor) => factor.id === "divergence" && factor.source === "STORED")).toBe(true);
  });

  it("does not flag divergence at or below 20 points", () => {
    expect(hasDivergence(makeScanResult({ risk_score: 70, stored_risk_score: 90 }))).toBe(false);
    expect(hasDivergence(null)).toBe(false);
  });

  it("surfaces deep-scan cycles and indicators as network factors", () => {
    const result = makeScanResult({
      details: {
        ...makeScanResult().details,
        deep_scan: {
          cycle_detected: true,
          cycles: [{ counterparty: ALPHA, time_diff_seconds: 90, value: 3 }],
          risk_indicators: { high_frequency_cycles: true, centralized_funding: true },
          trace_back: { primary_sources: [] },
        },
      },
    });
    const factors = buildVerdictFactors(result);
    expect(factors.some((factor) => factor.id === "network-cycles" && factor.source === "NETWORK")).toBe(true);
    expect(factors.some((factor) => factor.id === "network-indicators")).toBe(true);
  });
});