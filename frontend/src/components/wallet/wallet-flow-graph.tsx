"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { AlertTriangle, Loader2, Maximize2, RotateCcw, Target, X } from "lucide-react";

import type { WalletNetwork, WalletNetworkNode } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import {
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  buildGraphLayout,
  edgeOpacity,
  edgeWidth,
  riskBand,
  shortAddress,
} from "./wallet-graph-layout";

type WalletFlowGraphProps = {
  network: WalletNetwork | null;
  loading?: boolean;
  error?: string | null;
  depth: number;
  minValueEth: number;
  highlight: Set<string> | null;
  onDepthChange: (depth: number) => void;
  onMinValueChange: (value: number) => void;
  onReload: () => void;
  onClearHighlight: () => void;
  onNodeClick: (address: string) => void;
  onInvalidAddress?: (address: string) => void;
};

const RISK_STROKE: Record<string, string> = {
  critical: "var(--hazard)",
  high: "var(--hazard)",
  medium: "var(--dim)",
  low: "var(--ghost)",
};

function nodeStroke(node: WalletNetworkNode): string {
  if (node.is_blacklisted) return "var(--hazard)";
  if (!node.invalid_address) return RISK_STROKE[riskBand(Number(node.risk_score || 0))] ?? "var(--ghost)";
  return "var(--dim)";
}

export function WalletFlowGraph({
  network,
  loading = false,
  error = null,
  depth,
  minValueEth,
  highlight,
  onDepthChange,
  onMinValueChange,
  onReload,
  onClearHighlight,
  onNodeClick,
  onInvalidAddress,
}: WalletFlowGraphProps) {
  const [hideSinks, setHideSinks] = useState(true);
  const [riskyOnly, setRiskyOnly] = useState(false);
  const [minInput, setMinInput] = useState(String(minValueEth));
  const [tooltip, setTooltip] = useState<{
    node: WalletNetworkNode;
    left: number;
    top: number;
  } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [transform, setTransform] = useState({ k: 1, x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);

  useEffect(() => {
    setMinInput(String(minValueEth));
  }, [minValueEth]);

  // Native wheel listener: React's synthetic wheel event is passive, so
  // preventDefault() there would be ignored while the page scrolled.
  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      setTransform((current) => {
        const next = Math.min(3, Math.max(0.4, current.k * (event.deltaY < 0 ? 1.12 : 0.89)));
        return { ...current, k: Number(next.toFixed(3)) };
      });
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, []);

  const filtered = useMemo(() => {
    if (!network) return { nodes: [], edges: [] };
    const root = network.root;
    let nodes = network.nodes;
    if (hideSinks) nodes = nodes.filter((node) => node.is_root || !node.is_sink);
    if (riskyOnly) {
      nodes = nodes.filter(
        (node) =>
          node.id === root ||
          node.is_root ||
          node.is_blacklisted ||
          Number(node.risk_score || 0) >= 60,
      );
    }
    const kept = new Set(nodes.map((node) => node.id));
    const edges = network.edges.filter(
      (edge) => kept.has(edge.source) && kept.has(edge.target),
    );
    return { nodes, edges };
  }, [network, hideSinks, riskyOnly]);

  const layout = useMemo(
    () => buildGraphLayout(filtered.nodes, filtered.edges, { rootId: network?.root }),
    [filtered, network?.root],
  );
  const nodeById = useMemo(
    () => new Map(filtered.nodes.map((node) => [node.id, node])),
    [filtered.nodes],
  );
  const positionById = useMemo(
    () => new Map(layout.nodes.map((node) => [node.id, node])),
    [layout.nodes],
  );


  function openNode(node: WalletNetworkNode) {
    if (node.is_root) return;
    if (node.invalid_address) {
      onInvalidAddress?.(node.id);
      return;
    }
    onNodeClick(node.id);
  }

  function showTooltip(node: WalletNetworkNode, event: ReactMouseEvent<SVGGElement>) {
    const container = event.currentTarget.ownerSVGElement?.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    setTooltip({
      node,
      left: Math.min(rect.width - 240, Math.max(8, event.clientX - rect.left + 12)),
      top: Math.min(rect.height - 180, Math.max(8, event.clientY - rect.top + 12)),
    });
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    (event.target as Element).setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      originX: transform.x,
      originY: transform.y,
    };
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setTransform((current) => ({
      ...current,
      x: drag.originX + (event.clientX - drag.x),
      y: drag.originY + (event.clientY - drag.y),
    }));
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  const truncated = Boolean(network?.truncated);
  const hasGraph = filtered.nodes.length > 1 || filtered.edges.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 border border-frame bg-deck px-2.5 py-2">
        <span className="font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Depth</span>
        <div className="flex gap-px">
          {[1, 2, 3].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onDepthChange(value)}
              className={`border px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.06em] transition-colors ${
                depth === value
                  ? "border-hazard-hair bg-hazard-glass text-hazard"
                  : "border-frame bg-panel text-dim hover:text-phosphor"
              }`}
              aria-pressed={depth === value}
            >
              {value} hop{value > 1 ? "s" : ""}
            </button>
          ))}
        </div>

        <span className="ml-2 font-mono text-[0.55rem] uppercase tracking-[0.08em] text-ghost">Min ETH</span>
        <input
          value={minInput}
          onChange={(event) => setMinInput(event.target.value.replace(/[^0-9.]/g, ""))}
          onKeyDown={(event) => {
            if (event.key === "Enter") onMinValueChange(Math.max(0, Number(minInput) || 0));
          }}
          inputMode="decimal"
          aria-label="Minimum edge value in ETH"
          className="w-20 border border-frame bg-panel px-2 py-0.5 font-mono text-[0.6rem] text-phosphor outline-none focus:border-hazard-hair"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => onMinValueChange(Math.max(0, Number(minInput) || 0))}
        >
          Apply
        </Button>

        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim">
          <input
            type="checkbox"
            checked={hideSinks}
            onChange={(event) => setHideSinks(event.target.checked)}
            className="h-3 w-3 accent-[var(--hazard)]"
          />
          Hide sinks
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-dim">
          <input
            type="checkbox"
            checked={riskyOnly}
            onChange={(event) => setRiskyOnly(event.target.checked)}
            className="h-3 w-3 accent-[var(--hazard)]"
          />
          Risky only
        </label>

        <div className="flex gap-px">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setTransform({ k: 1, x: 0, y: 0 })}
            title="Fit graph"
            aria-label="Fit graph"
          >
            <Maximize2 className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setTransform({ k: 1, x: 0, y: 0 })}
            title="Reset view"
            aria-label="Reset view"
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onReload} title="Reload graph" aria-label="Reload graph">
            <Target className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {highlight && highlight.size > 0 && (
        <div className="flex items-center justify-between gap-2 border-l-2 border-hazard bg-hazard-glass px-2.5 py-1.5">
          <span className="font-mono text-[0.58rem] uppercase tracking-[0.06em] text-hazard">
            Finding highlighted // {highlight.size} node{highlight.size === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={onClearHighlight}
            className="inline-flex items-center gap-1 font-mono text-[0.55rem] uppercase tracking-[0.06em] text-hazard hover:text-phosphor"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        </div>
      )}

      <div className="relative h-[520px] w-full overflow-hidden border border-frame bg-deck">
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-dim" />
            <p className="font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ghost">
              Mapping {depth}-hop flow...
            </p>
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <AlertTriangle className="h-6 w-6 text-hazard" strokeWidth={1.5} />
            <p className="font-mono text-[0.62rem] uppercase tracking-[0.06em] text-hazard">Graph unavailable</p>
            <p className="max-w-sm font-mono text-[0.58rem] text-dim">{error}</p>
            <Button variant="outline" size="sm" onClick={onReload}>
              Retry
            </Button>
          </div>
        ) : !hasGraph ? (
          <Empty message="No transactions in the selected window. Raise the depth or lower the minimum value." />
        ) : (
          <>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              className="h-full w-full touch-none select-none"
              role="img"
              aria-label={`Wallet flow graph, ${filtered.nodes.length} nodes and ${filtered.edges.length} edges, ${depth} hops`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => {
                dragRef.current = null;
                setTooltip(null);
              }}
            >
              <defs>
                <marker
                  id="wallet-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--ghost)" />
                </marker>
                <marker
                  id="wallet-arrow-hazard"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--hazard)" />
                </marker>
              </defs>

              <g transform={`translate(${transform.x} ${transform.y}) scale(${transform.k})`}>
                {filtered.edges.map((edge) => {
                  const source = positionById.get(edge.source);
                  const target = positionById.get(edge.target);
                  if (!source || !target) return null;
                  const risky = Number(edge.risk_score || 0) >= 70;
                  return (
                    <line
                      key={`${edge.source}-${edge.target}`}
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke={risky ? "var(--hazard)" : "var(--ghost)"}
                      strokeOpacity={edgeOpacity(edge, highlight)}
                      strokeWidth={edgeWidth(edge.tx_count)}
                      markerEnd={risky ? "url(#wallet-arrow-hazard)" : "url(#wallet-arrow)"}
                    >
                      <title>
                        {`${shortAddress(edge.source)} → ${shortAddress(edge.target)} · ${edge.tx_count} tx · ${Number(
                          edge.total_value_eth || 0,
                        ).toFixed(4)} ETH`}
                      </title>
                    </line>
                  );
                })}

                {layout.nodes.map((position) => {
                  const node = nodeById.get(position.id);
                  if (!node) return null;
                  const stroke = nodeStroke(node);
                  const dimmed = highlight && highlight.size > 0 && !highlight.has(node.id);
                  const showLabel = layout.labels.has(node.id);
                  return (
                    <g
                      key={node.id}
                      role="button"
                      tabIndex={node.is_root ? -1 : 0}
                      aria-label={`${node.label || shortAddress(node.id)} · risk ${Number(
                        node.risk_score || 0,
                      ).toFixed(1)} · ${node.hop} hop${Number(node.hop) === 1 ? "" : "s"}${
                        node.invalid_address ? " · invalid address" : ""
                      }`}
                      opacity={dimmed ? 0.18 : 1}
                      className="cursor-pointer outline-none"
                      onClick={(event) => {
                        event.stopPropagation();
                        openNode(node);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openNode(node);
                        }
                      }}
                      onMouseEnter={(event) => showTooltip(node, event)}
                      onMouseMove={(event) => showTooltip(node, event)}
                      onMouseLeave={() => setTooltip(null)}
                      onFocus={() => {
                        setFocusedId(node.id);
                      }}
                      onBlur={() => setFocusedId(null)}
                    >
                      {node.is_blacklisted && (
                        <circle
                          cx={position.x}
                          cy={position.y}
                          r={position.r + 5}
                          fill="none"
                          stroke="var(--hazard)"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                        />
                      )}
                      <circle
                        cx={position.x}
                        cy={position.y}
                        r={position.r}
                        fill="var(--canvas)"
                        stroke={stroke}
                        strokeWidth={focusedId === node.id ? 3 : node.is_root ? 2.5 : 1.5}
                        strokeDasharray={node.is_sink ? "2 3" : undefined}
                      />
                      {node.is_root && (
                        <circle
                          cx={position.x}
                          cy={position.y}
                          r={position.r - 6}
                          fill="none"
                          stroke="var(--phosphor)"
                          strokeOpacity={0.35}
                          strokeWidth={1}
                        />
                      )}
                      {!node.is_root && position.r >= 12 && (
                        <text
                          x={position.x}
                          y={position.y + 3}
                          textAnchor="middle"
                          fontSize={8}
                          fontFamily="var(--font-mono)"
                          style={{ fill: dimmed ? "var(--ghost)" : "var(--dim)", pointerEvents: "none" }}
                        >
                          {Math.round(Number(node.risk_score || 0))}
                        </text>
                      )}
                      {showLabel && (
                        <text
                          x={position.x}
                          y={position.y + position.r + 11}
                          textAnchor="middle"
                          fontSize={9}
                          fontFamily="var(--font-mono)"
                          style={{ fill: dimmed ? "var(--ghost)" : "var(--dim)", pointerEvents: "none" }}
                        >
                          {(node.label || shortAddress(node.id, 6, 4)).slice(0, 20)}
                        </text>
                      )}
                      <title>
                        {`${node.label || node.id}\nRisk ${Number(node.risk_score || 0).toFixed(1)} · ${
                          node.entity_type
                        }\nIn ${Number(node.in_value_eth || 0).toFixed(4)} ETH · Out ${Number(
                          node.out_value_eth || 0,
                        ).toFixed(4)} ETH\n${node.tx_count} tx · hop ${node.hop}${
                          node.is_blacklisted ? " · BLACKLISTED" : ""
                        }${node.is_sink ? " · SINK" : ""}${node.invalid_address ? " · INVALID" : ""}`}
                      </title>
                    </g>
                  );
                })}
              </g>
            </svg>

            {tooltip && (
              <div
                className="pointer-events-none absolute z-10 w-56 border border-frame bg-canvas/95 p-2 font-mono text-[0.58rem] leading-relaxed text-dim"
                style={{ left: tooltip.left, top: tooltip.top }}
              >
                <p className="break-all text-phosphor">{tooltip.node.label || tooltip.node.id}</p>
                <p className="break-all text-ghost">{tooltip.node.id}</p>
                <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5">
                  <span className="text-ghost">Entity</span>
                  <span className="text-right">{tooltip.node.entity_type}</span>
                  <span className="text-ghost">Risk</span>
                  <span className="text-right text-hazard">
                    {Number(tooltip.node.risk_score || 0).toFixed(1)}
                  </span>
                  <span className="text-ghost">In / Out</span>
                  <span className="text-right">
                    {Number(tooltip.node.in_value_eth || 0).toFixed(4)} /{" "}
                    {Number(tooltip.node.out_value_eth || 0).toFixed(4)} ETH
                  </span>
                  <span className="text-ghost">TX / Hop</span>
                  <span className="text-right">
                    {tooltip.node.tx_count} / {tooltip.node.hop}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {tooltip.node.is_blacklisted && <Badge variant="critical">Blacklist</Badge>}
                  {tooltip.node.is_sink && <Badge variant="outline">Sink</Badge>}
                  {tooltip.node.invalid_address && <Badge variant="medium">Invalid</Badge>}
                  {tooltip.node.is_root && <Badge variant="outline">Target</Badge>}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.52rem] uppercase tracking-[0.06em] text-ghost">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 border border-hazard bg-canvas" /> Risk ≥ 70
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 border border-dim bg-canvas" /> Risk 50–69
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 border border-ghost bg-canvas" /> Risk &lt; 50
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 border border-dashed border-hazard" /> Blacklist
          </span>
          <span>Edge width = tx volume</span>
          <span>Arrow = direction</span>
        </div>
        <div className="flex items-center gap-3">
          {truncated && (
            <Badge variant="medium">
              Truncated · {network?.hidden_nodes ?? 0} hidden
            </Badge>
          )}
          <span>
            {filtered.nodes.length} nodes / {filtered.edges.length} edges
          </span>
          <span>Zoom {transform.k.toFixed(2)}×</span>
        </div>
      </div>
    </div>
  );
}

export default WalletFlowGraph;