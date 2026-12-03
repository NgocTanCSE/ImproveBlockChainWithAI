import {
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  buildGraphLayout,
  deterministicJitter,
  riskBand,
  shortAddress,
} from "../wallet-graph-layout";
import { ALPHA, BETA, GAMMA, ROOT, makeEdge, makeNetwork, makeNode } from "../wallet-test-fixtures";

describe("wallet graph layout", () => {
  it("places the root at the centre and hop 1 on the first ring", () => {
    const layout = buildGraphLayout(makeNetwork().nodes, makeNetwork().edges);
    const root = layout.nodes.find((node) => node.id === ROOT);
    const alpha = layout.nodes.find((node) => node.id === ALPHA);

    expect(root).toBeDefined();
    expect(alpha).toBeDefined();
    expect(root?.x).toBeCloseTo(GRAPH_WIDTH / 2);
    expect(root?.y).toBeCloseTo(GRAPH_HEIGHT / 2);

    const radius = Math.hypot((alpha?.x ?? 0) - GRAPH_WIDTH / 2, (alpha?.y ?? 0) - GRAPH_HEIGHT / 2);
    expect(radius).toBeCloseTo(170, 0);
  });

  it("is deterministic for the same graph", () => {
    const network = makeNetwork();
    const first = buildGraphLayout(network.nodes, network.edges);
    const second = buildGraphLayout(network.nodes, network.edges);
    expect(JSON.stringify(first)).toEqual(JSON.stringify(second));
  });

  it("handles a single node without NaN", () => {
    const layout = buildGraphLayout([makeNode({ id: ROOT, hop: 0, is_root: true })], []);
    expect(layout.nodes).toHaveLength(1);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(Number.isFinite(node.r)).toBe(true);
    }
  });

  it("lays out 80 nodes with finite coordinates and unique angles", () => {
    const nodes = [makeNode({ id: ROOT, hop: 0, is_root: true })];
    const edges = [];
    for (let index = 0; index < 79; index += 1) {
      const id = `0x${String(index).padStart(40, "0")}`;
      nodes.push(makeNode({ id, hop: index % 2 === 0 ? 1 : 2, out_value_eth: 1 + index }));
      edges.push(makeEdge(index % 2 === 0 ? id : ROOT, index % 2 === 0 ? ROOT : id));
    }

    const layout = buildGraphLayout(nodes, edges);
    expect(layout.nodes).toHaveLength(80);
    const coordinates = new Set<string>();
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x).toBeLessThanOrEqual(GRAPH_WIDTH);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeLessThanOrEqual(GRAPH_HEIGHT);
      coordinates.add(`${node.x.toFixed(2)}:${node.y.toFixed(2)}`);
    }
    expect(coordinates.size).toBe(80);
  });

  it("keeps hop-2 nodes near their parent branch in angular order", () => {
    const nodes = [
      makeNode({ id: ROOT, hop: 0, is_root: true }),
      makeNode({ id: ALPHA, hop: 1, out_value_eth: 10 }),
      makeNode({ id: BETA, hop: 1, out_value_eth: 5 }),
      makeNode({ id: GAMMA, hop: 2 }),
    ];
    const edges = [makeEdge(ROOT, ALPHA), makeEdge(ROOT, BETA), makeEdge(ALPHA, GAMMA)];
    const layout = buildGraphLayout(nodes, edges);
    const centre = { x: GRAPH_WIDTH / 2, y: GRAPH_HEIGHT / 2 };
    const angleOf = (id: string) => {
      const node = layout.nodes.find((item) => item.id === id);
      return Math.atan2((node?.y ?? 0) - centre.y, (node?.x ?? 0) - centre.x);
    };
    const angleDistance = (left: number, right: number) => {
      const diff = Math.abs(left - right) % (2 * Math.PI);
      return Math.min(diff, 2 * Math.PI - diff);
    };
    expect(angleDistance(angleOf(ALPHA), angleOf(GAMMA))).toBeLessThan(
      angleDistance(angleOf(BETA), angleOf(GAMMA)),
    );
  });

  it("stays stable when a root override is supplied", () => {
    const network = makeNetwork();
    const layout = buildGraphLayout(network.nodes, network.edges, { rootId: BETA });
    expect(layout.root).toBe(BETA);
    const root = layout.nodes.find((node) => node.id === BETA);
    expect(root?.x).toBeCloseTo(GRAPH_WIDTH / 2);
    expect(root?.y).toBeCloseTo(GRAPH_HEIGHT / 2);
  });

  it("classifies risk bands on the engine thresholds", () => {
    expect(riskBand(95)).toBe("critical");
    expect(riskBand(90)).toBe("critical");
    expect(riskBand(89.9)).toBe("high");
    expect(riskBand(70)).toBe("high");
    expect(riskBand(69.9)).toBe("medium");
    expect(riskBand(50)).toBe("medium");
    expect(riskBand(49.9)).toBe("low");
  });

  it("shortens addresses and keeps short values intact", () => {
    expect(shortAddress("0x1234")).toBe("0x1234");
    expect(shortAddress("0x1234567890abcdef")).toBe("0x123456…abcdef");
    expect(shortAddress(ALPHA)).toContain("…");
    expect(shortAddress("")).toBe("—");
  });

  it("produces bounded deterministic jitter", () => {
    for (const value of [ROOT, ALPHA, BETA, GAMMA]) {
      const jitter = deterministicJitter(value);
      expect(jitter).toBeGreaterThanOrEqual(-0.12);
      expect(jitter).toBeLessThanOrEqual(0.12);
      expect(deterministicJitter(value)).toBe(jitter);
    }
  });
});