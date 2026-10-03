"use client";

import { useQuery } from "@tanstack/react-query";
import {
  History,
  Ban,
  TrendingUp,
  Calendar,
  AlertOctagon,
  ArrowRight,
  Clock,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  fetchBlockedTransfers,
  fetchFlowStats,
  type BlockedTransfer,
  type FlowStats,
} from "../../../lib/api";
import { formatAddress, getRiskColor, formatDate } from "../../../lib/utils";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  AreaChart,
} from "recharts";

export default function AdminHistory() {
  // Fetch blocked transfers
  const { data: blockedData, isLoading: blockedLoading } = useQuery<{
    blocked_transfers: BlockedTransfer[];
    statistics: Record<string, unknown>;
  }>({
    queryKey: ["blockedTransfers"],
    queryFn: () => fetchBlockedTransfers(),
    refetchInterval: 30000,
  });

  const blockedTransfers = blockedData?.blocked_transfers || [];

  // Fetch flow stats
  const { data: flowStats, isLoading: flowLoading } = useQuery<FlowStats[]>({
    queryKey: ["flowStats"],
    queryFn: () => fetchFlowStats(),
  });

  // Calculate summary stats
  const totalBlocked = blockedTransfers?.length || 0;
  const totalBlockedValue = blockedTransfers?.reduce(
    (sum, t) => sum + (t.amount_eth || 0),
    0
  ) || 0;
  const avgRiskScore =
    totalBlocked > 0
      ? blockedTransfers!.reduce((sum, t) => sum + t.risk_score, 0) / totalBlocked
      : 0;

  // Custom tooltip for chart
  const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ color: string; name: string; value: number }>; label?: string }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-bg-elevated border border-border-weak rounded-none p-3 ">
          <p className="text-text-primary font-medium mb-2">{label}</p>
          {payload.map((entry, index: number) => (
            <p
              key={index}
              className="text-sm"
              style={{ color: entry.color }}
            >
              {entry.name}: {entry.value.toFixed(2)} ETH
            </p>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">
          Transaction History
        </h1>
        <p className="text-text-muted mt-1">
          Blocked transfers and money flow analytics
        </p>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <Ban className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {totalBlocked}
              </p>
              <p className="text-sm text-text-muted">Total Blocked</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <AlertOctagon className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {totalBlockedValue.toFixed(4)}
              </p>
              <p className="text-sm text-text-muted">ETH Protected</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-weak bg-bg-elevated">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="p-3 rounded-none bg-bg-elevated border border-border-weak">
              <TrendingUp className="h-6 w-6 text-text-muted" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-text-primary">
                {avgRiskScore.toFixed(1)}
              </p>
              <p className="text-sm text-text-muted">Avg Risk Score</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Flow Chart */}
      <Card className="border-border-weak bg-bg-elevated">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-text-primary">
            <TrendingUp className="h-5 w-5 text-text-muted" />
            Money Flow Analysis
          </CardTitle>
          <CardDescription className="text-text-muted">
            Daily inflow and outflow volume across monitored wallets
          </CardDescription>
        </CardHeader>
        <CardContent>
          {flowLoading ? (
            <div className="h-80 flex items-center justify-center">
              <div className=" rounded-none h-8 w-8 border-b-2 border-border-weak" />
            </div>
          ) : flowStats && flowStats.length > 0 ? (
            <ResponsiveContainer width="100%" height={350}>
              <AreaChart data={flowStats}>
                <defs>
                  <linearGradient id="inflowGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4AF626" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#4AF626" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="outflowGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E61919" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#E61919" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#525262"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  stroke="#64748b"
                  tick={{ fill: "#525262", fontSize: 12 }}
                  axisLine={{ stroke: "#525262" }}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: "#525262", fontSize: 12 }}
                  axisLine={{ stroke: "#525262" }}
                  tickFormatter={(value) => `${value} ETH`}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="inflow"
                  name="Inflow"
                  stroke="#4AF626"
                  strokeWidth={2}
                  fill="url(#inflowGradient)"
                />
                <Area
                  type="monotone"
                  dataKey="outflow"
                  name="Outflow"
                  stroke="#E61919"
                  strokeWidth={2}
                  fill="url(#outflowGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-80 flex items-center justify-center text-text-muted">
              <div className="text-center">
                <Calendar className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No flow data available</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Blocked Transfers Table */}
      <Card className="border-border-weak bg-bg-elevated">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-text-primary">
            <History className="h-5 w-5 text-text-muted" />
            Blocked Transfers History
          </CardTitle>
          <CardDescription className="text-text-muted">
            All transfers that were blocked by the AI protection system
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className="border-border-weak">
                <TableHead className="text-text-secondary">Time</TableHead>
                <TableHead className="text-text-secondary">From</TableHead>
                <TableHead></TableHead>
                <TableHead className="text-text-secondary">To</TableHead>
                <TableHead className="text-text-secondary">Amount</TableHead>
                <TableHead className="text-text-secondary">Risk Score</TableHead>
                <TableHead className="text-text-secondary">Block Reason</TableHead>
                <TableHead className="text-text-secondary">Warnings</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {blockedLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8">
                    <div className=" rounded-none h-6 w-6 border-b-2 border-border-weak mx-auto" />
                  </TableCell>
                </TableRow>
              ) : blockedTransfers?.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="text-center py-12 text-text-muted"
                  >
                    <Ban className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>No blocked transfers found</p>
                    <p className="text-sm mt-1">
                      Blocked transfers will appear here when detected
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                blockedTransfers?.map((transfer) => (
                  <TableRow key={transfer.id} className="border-border-weak">
                    <TableCell>
                      <div className="flex items-center gap-2 text-text-muted">
                        <Clock className="h-4 w-4" />
                        <span className="text-sm">
                          {formatDate(transfer.blocked_at)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-sm text-text-secondary">
                      {formatAddress(transfer.sender_address)}
                    </TableCell>
                    <TableCell>
                      <ArrowRight className="h-4 w-4 text-text-muted" />
                    </TableCell>
                    <TableCell className="font-mono text-sm text-text-secondary">
                      {formatAddress(transfer.receiver_address)}
                    </TableCell>
                    <TableCell>
                      <span className="font-medium text-text-primary">
                        {transfer.amount_eth?.toFixed(4) || '0.0000'} ETH
                      </span>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`font-semibold ${getRiskColor(transfer.risk_score)}`}
                      >
                        {transfer.risk_score.toFixed(0)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="destructive">
                        {transfer.block_reason.replace(/_/g, " ")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3].map((i) => (
                          <div
                            key={i}
                            className={`w-2 h-2 rounded-none ${i <= transfer.user_warning_count
                              ? "bg-bg-primary"
                              : "bg-bg-elevated"
                              }`}
                          />
                        ))}
                        <span className="text-xs text-text-primary ml-1">
                          {transfer.user_warning_count}/3
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}


