"use client";

import React, { useMemo } from 'react';
import { Shield, ArrowRight, Link2, ExternalLink } from 'lucide-react';

interface Connection {
  address: string;
  direction: 'incoming' | 'outgoing';
  tx_count: number;
  total_value_eth: number;
  risk_score: number;
  account_status: string;
}

interface WalletNetworkGraphProps {
  centerAddress: string;
  connections: Connection[];
  onNodeClick?: (address: string) => void;
}

const WalletNetworkGraph: React.FC<WalletNetworkGraphProps> = ({
  centerAddress,
  connections = [],
  onNodeClick
}) => {
  const nodes = useMemo(() => {
    const centerNode = {
      id: centerAddress,
      x: 250,
      y: 250,
      isCenter: true,
      risk: 0,
      label: 'Target',
      direction: 'outgoing' as const,
      count: 0,
      value: 0
    };

    const outerNodes = connections.map((conn, i) => {
      const angle = (i / connections.length) * 2 * Math.PI;
      const radius = 180;
      return {
        id: conn.address,
        x: 250 + radius * Math.cos(angle),
        y: 250 + radius * Math.sin(angle),
        isCenter: false,
        risk: conn.risk_score,
        direction: conn.direction,
        value: conn.total_value_eth,
        count: conn.tx_count
      };
    });

    return [centerNode, ...outerNodes];
  }, [centerAddress, connections]);

  const getRiskColor = (score: number) => {
    if (score >= 80) return 'var(--hazard)';
    if (score >= 50) return 'var(--hazard-dim)';
    if (score >= 20) return 'var(--phosphor)';
    return 'var(--ghost)';
  };

  if (!connections || connections.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-dim font-mono">
        <Link2 className="h-12 w-12 mb-4 opacity-40" />
        <p className="text-center text-xs uppercase">NO CONNECTIONS FOUND</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[500px] flex items-center justify-center">
      <svg viewBox="0 0 500 500" className="w-full h-full max-w-[600px]">
        {}
        {nodes.filter(n => !n.isCenter).map((node, i) => (
          <line
            key={`line-${i}`}
            x1="250"
            y1="250"
            x2={node.x}
            y2={node.y}
            stroke={node.risk && node.risk > 50 ? 'var(--hazard)' : 'var(--ghost)'}
            strokeWidth={1 + Math.min(('count' in node ? (node as any).count || 0 : 0) / 5, 4)}
            strokeDasharray={node.direction === 'incoming' ? '4 2' : '0'}
          />
        ))}

        {}
        {nodes.map((node, i) => (
          <g
            key={`node-${i}`}
            className="cursor-pointer"
            onClick={() => onNodeClick?.(node.id)}
          >
            <circle
              cx={node.x}
              cy={node.y}
              r={node.isCenter ? 30 : 20}
              fill="var(--canvas)"
              stroke={getRiskColor(node.risk || 0)}
              strokeWidth="2"
            />
            {node.isCenter ? (
              <Shield
                x={node.x - 12}
                y={node.y - 12}
                size={24}
                className="text-dim"
              />
            ) : (
              <text
                x={node.x}
                y={node.y + 35}
                textAnchor="middle"
                className="text-[10px] fill-text-muted font-mono"
              >
                {node.id.substring(0, 6)}...
              </text>
            )}

            {}
            {!node.isCenter && node.risk && node.risk > 0 && (
              <circle
                cx={node.x + 15}
                cy={node.y - 15}
                r="8"
                fill={getRiskColor(node.risk)}
              />
            )}
          </g>
        ))}
      </svg>

      {}
      <div className="absolute bottom-4 left-4 flex flex-col gap-2 text-[10px] font-black uppercase tracking-wider text-dim">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-hazard-glass" /> High Risk (&gt;80)
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-dim" /> Low Risk
        </div>
        <div className="flex items-center gap-2">
          <div className="w-1 h-1 bg-hair mr-1" /> --- Incoming Flow
        </div>
      </div>
    </div>
  );
};

export default WalletNetworkGraph;
