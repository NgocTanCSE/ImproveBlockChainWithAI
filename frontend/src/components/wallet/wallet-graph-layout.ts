import type { WalletNetworkEdge, WalletNetworkNode } from "@/lib/api";

/*
 * Deterministic multi-hop layout for the wallet flow graph.
 *
 * Pure functions only — no React, no DOM — so the geometry can be unit
 * tested. The root sits at the centre; hop 1 spreads evenly on the first
 * ring; deeper hops are ordered by their parent's angle so children stay
 * near the branch that funded them. No random numbers: the same graph always
 * produces the same picture.
 */

export const GRAPH_WIDTH = 1000;
export const GRAPH_HEIGHT = 700;

const CENTER_X = GRAPH_WIDTH / 2;
const CENTER_Y = GRAPH_HEIGHT / 2;
const RING_RADIUS: Record<number, number> = { 1: 170, 2: 265, 3: 325 };
const MIN_ANGLE_GAP = (2 * Math.PI) / 90;

export type PositionedNode = {
  id: string;
  x: number;
  y: number;
  r: number;
  hop: number;
  valueEth: number;
  riskScore: number;
  isRoot: boolean;
};

export type GraphLayout = {
  root: string;
  nodes: PositionedNode[];
  labels: Set<string>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

export function shortAddress(address: string, head = 8, tail = 6): string {
  if (!address) return "—";
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function riskBand(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 90) return "critical";
  if (score >= 70) return "high";
  if (score >= 50) return "medium";
  return "low";
}

/** Stable 32-bit string hash (FNV-1a) used for deterministic jitter. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function deterministicJitter(value: string, span = 0.12): number {
  const normalized = hashString(value) / 0xffffffff; // 0..1
  return (normalized * 2 - 1) * span;
}

function nodeValue(node: WalletNetworkNode): number {
  return Math.max(
    0,
    Number(node.in_value_eth || 0) + Number(node.out_value_eth || 0),
  );
}

function resolveRoot(nodes: WalletNetworkNode[], rootId?: string): string {
  if (rootId && nodes.some((node) => node.id === rootId)) return rootId;
  const flaggedRoot = nodes.find((node) => node.is_root);
  if (flaggedRoot) return flaggedRoot.id;
  const zeroHop = nodes.find((node) => Number(node.hop) === 0);
  if (zeroHop) return zeroHop.id;
  return nodes[0]?.id ?? "";
}

function parentAngles(
  node: WalletNetworkNode,
  nodesById: Map<string, WalletNetworkNode>,
  edges: WalletNetworkEdge[],
  placed: Map<string, number>,
  previousHop: number,
): number[] {
  const angles: number[] = [];
  for (const edge of edges) {
    if (edge.target === node.id) {
      const source = nodesById.get(edge.source);
      if (source && Number(source.hop) === previousHop && placed.has(source.id)) {
        angles.push(placed.get(source.id) as number);
      }
    }
    if (edge.source === node.id) {
      const target = nodesById.get(edge.target);
      if (target && Number(target.hop) === previousHop && placed.has(target.id)) {
        angles.push(placed.get(target.id) as number);
      }
    }
  }
  return angles;
}

/**
 * Build the deterministic layout.
 *
 * `rootId` wins over the node flag so a caller can force the centre without
 * mutating the API payload.
 */
export function buildGraphLayout(
  nodes: WalletNetworkNode[],
  edges: WalletNetworkEdge[],
  options: { rootId?: string } = {},
): GraphLayout {
  const root = resolveRoot(nodes, options.rootId);
  if (!nodes.length) {
    return {
      root,
      nodes: [],
      labels: new Set(),
      bounds: { minX: CENTER_X, minY: CENTER_Y, maxX: CENTER_X, maxY: CENTER_Y },
    };
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const maxValue = Math.max(1, ...nodes.map(nodeValue));
  const placed = new Map<string, number>(); // node id -> angle (radians)
  const positioned: PositionedNode[] = [];

  const rootNode = nodesById.get(root);
  const rootValue = rootNode ? nodeValue(rootNode) : 0;
  positioned.push({
    id: root,
    x: CENTER_X,
    y: CENTER_Y,
    r: 27,
    hop: 0,
    valueEth: rootValue,
    riskScore: Number(rootNode?.risk_score || 0),
    isRoot: true,
  });
  placed.set(root, -Math.PI / 2);

  const byHop = new Map<number, WalletNetworkNode[]>();
  for (const node of nodes) {
    if (node.id === root) continue;
    const hop = Math.max(1, Math.min(3, Number(node.hop) || 1));
    const bucket = byHop.get(hop) ?? [];
    bucket.push(node);
    byHop.set(hop, bucket);
  }

  for (const hop of [1, 2, 3]) {
    const bucket = byHop.get(hop);
    if (!bucket?.length) continue;
    const radius = RING_RADIUS[hop] ?? RING_RADIUS[3];

    const entries = bucket.map((node) => {
      const value = nodeValue(node);
      const base =
        hop === 1
          ? -Math.PI / 2
          : (() => {
              const angles = parentAngles(node, nodesById, edges, placed, hop - 1);
              if (!angles.length) {
                return Math.atan2(
                  Math.sin(deterministicJitter(node.id, 1)),
                  Math.cos(deterministicJitter(node.id, 1)),
                );
              }
              const sin = angles.reduce((sum, angle) => sum + Math.sin(angle), 0);
              const cos = angles.reduce((sum, angle) => sum + Math.cos(angle), 0);
              return Math.atan2(sin, cos);
            })();
      const desired = base + deterministicJitter(node.id, hop === 1 ? 0.18 : 0.1);
      return { node, value, desired };
    });

    entries.sort((left, right) => {
      if (hop === 1) return right.value - left.value || left.node.id.localeCompare(right.node.id);
      return left.desired - right.desired || left.node.id.localeCompare(right.node.id);
    });

    const count = entries.length;
    const offset =
      hop === 1
        ? -Math.PI / 2
        : entries[0].desired - Math.min(MIN_ANGLE_GAP, (2 * Math.PI) / Math.max(count, 1) / 2);
    const step = (2 * Math.PI) / count;

    entries.forEach(({ node, value }, index) => {
      const angle = offset + step * index;
      placed.set(node.id, angle);
      positioned.push({
        id: node.id,
        x: CENTER_X + radius * Math.cos(angle),
        y: CENTER_Y + radius * Math.sin(angle),
        r: 7 + 18 * Math.sqrt(value / maxValue),
        hop,
        valueEth: value,
        riskScore: Number(node.risk_score || 0),
        isRoot: false,
      });
    });
  }

  // Only label the root plus the highest-value / highest-risk nodes so the
  // canvas does not turn into a wall of overlapping text.
  const labelCandidates = positioned
    .filter((node) => !node.isRoot)
    .sort(
      (left, right) =>
        right.valueEth - left.valueEth ||
        right.riskScore - left.riskScore ||
        left.id.localeCompare(right.id),
    );
  const labels = new Set<string>([root]);
  for (const node of labelCandidates) {
    if (labels.size >= 13) break;
    labels.add(node.id);
  }

  const bounds = positioned.reduce(
    (acc, node) => ({
      minX: Math.min(acc.minX, node.x - node.r),
      minY: Math.min(acc.minY, node.y - node.r),
      maxX: Math.max(acc.maxX, node.x + node.r),
      maxY: Math.max(acc.maxY, node.y + node.r),
    }),
    { minX: CENTER_X, minY: CENTER_Y, maxX: CENTER_X, maxY: CENTER_Y },
  );

  return { root, nodes: positioned, labels, bounds };
}

/* ------------------------------------------------------------------ *
 * Edge helpers shared by the graph and the tests
 * ------------------------------------------------------------------ */

export function edgeWidth(txCount: number): number {
  const count = Math.max(1, Number(txCount) || 1);
  return 0.8 + Math.min(3.6, Math.log2(count + 1));
}

export function edgeOpacity(
  edge: WalletNetworkEdge,
  highlight: Set<string> | null,
): number {
  if (!highlight || highlight.size === 0) return 0.55;
  return highlight.has(edge.source) || highlight.has(edge.target) ? 0.95 : 0.08;
}

export function nodeMatchesHighlight(
  id: string,
  highlight: Set<string> | null,
): boolean {
  if (!highlight || highlight.size === 0) return true;
  return highlight.has(id);
}