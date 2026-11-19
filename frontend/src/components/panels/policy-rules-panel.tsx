"use client";

import { fetchAPI } from "@/lib/api";

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PolicyRuleItem, ReportingSummary } from "../dashboard-utils";
import { EmptyState, MetricBlock, TablePager, formatCompact, formatPercent } from "../dashboard-utils";

import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search, RefreshCw, Plus, ShieldCheck, XCircle } from "lucide-react";
import { DetailDialog, DetailRow } from "@/components/ui/detail-dialog";

function formatEth(value: number): string {
  return `${value.toFixed(2)} ETH`;
}

export default function PolicyRulesPanel({
  policies,
  reportingSummary,
  contextQuery,
}: {
  policies: PolicyRuleItem[];
  reportingSummary: ReportingSummary | null;
  contextQuery: string;
}) {
  const { notify } = useToast();
  const [mutablePolicies, setMutablePolicies] = useState(policies);
  const [isMutating, setIsMutating] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"rule" | "priority" | "threshold" | "active">("priority");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const pageSizeOptions = [8, 20, 50];
  const [selectedPolicy, setSelectedPolicy] = useState<PolicyRuleItem | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newPolicy, setNewPolicy] = useState({
    rule_name: "",
    description: "",
    min_risk_score: 80,
    priority: 100,
  });

  useEffect(() => {
    setMutablePolicies(policies);
  }, [policies]);

  const filteredPolicies = useMemo(() => {
    return mutablePolicies.filter((policy) => {
      const matchesActive = activeFilter === "all" || (activeFilter === "active" ? policy.is_active : !policy.is_active);
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        policy.rule_name.toLowerCase().includes(keyword) ||
        (policy.description || "").toLowerCase().includes(keyword);
      return matchesActive && matchesKeyword;
    });
  }, [activeFilter, mutablePolicies, searchTerm]);

  async function handleEvaluate(policyId: string) {
    try {
      setIsMutating(true);
      const response = await fetchAPI(`/api/ops/compliance/policy-evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policy_id: policyId }),
      });
      if (!response.ok) throw new Error("Evaluation failed");
      notify(`Policy ${policyId} evaluation triggered.`, "success");
    } catch (err) {
      notify("Failed to trigger evaluation", "error");
    } finally {
      setIsMutating(false);
    }
  }

  const sortedPolicies = useMemo(() => {
    const sorted = [...filteredPolicies].sort((left, right) => {
      const multiplier = sortDir === "asc" ? 1 : -1;
      if (sortBy === "rule") return left.rule_name.localeCompare(right.rule_name) * multiplier;
      if (sortBy === "priority") return (left.priority - right.priority) * multiplier;
      if (sortBy === "threshold") return (left.min_risk_score - right.min_risk_score) * multiplier;
      return (Number(left.is_active) - Number(right.is_active)) * multiplier;
    });
    return sorted;
  }, [filteredPolicies, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedPolicies.length / pageSize));
  const pagedPolicies = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return sortedPolicies.slice(startIndex, startIndex + pageSize);
  }, [page, sortedPolicies, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function onSort(column: "rule" | "priority" | "threshold" | "active") {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(column);
    setSortDir(column === "rule" ? "asc" : "desc");
  }

  async function reloadPolicies() {
    const response = await fetchAPI("/api/ops/compliance/policy-rules");
    if (!response.ok) throw new Error("Failed to reload policies");
    const payload = await response.json();
    const data = payload?.data ?? payload;
    setMutablePolicies(data.items || []);
    notify("Policies refreshed", "info");
  }

  async function handleCreatePolicySubmit() {
    if (!newPolicy.rule_name.trim()) {
      notify("Rule name is required", "error");
      return;
    }

    setIsMutating(true);
    try {
      const response = await fetchAPI("/api/ops/compliance/policy-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_name: newPolicy.rule_name.trim(),
          description: newPolicy.description.trim() || null,
          min_risk_score: newPolicy.min_risk_score,
          priority: newPolicy.priority,
          is_active: true,
          block_blacklisted: true,
          block_suspended: true,
          notify_on_block: true,
        }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to create policy");
      }
      await reloadPolicies();
      notify("Policy created", "success");
      setIsModalOpen(false);
      setNewPolicy({ rule_name: "", description: "", min_risk_score: 80, priority: 100 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleTogglePolicy(policy: PolicyRuleItem) {
    setIsMutating(true);
    try {
      const response = await fetchAPI(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !policy.is_active }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to update policy");
      }

      setMutablePolicies((previous) =>
        previous.map((item) =>
          item.id === policy.id
            ? { ...item, is_active: !item.is_active, updated_at: new Date().toISOString() }
            : item
        )
      );
      notify(`Policy ${policy.rule_name} ${policy.is_active ? "disabled" : "enabled"}`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleDeletePolicy(policy: PolicyRuleItem) {
    const confirmed = window.confirm(`Xoa policy "${policy.rule_name}"?`);
    if (!confirmed) return;

    setIsMutating(true);
    try {
      const response = await fetchAPI(`/api/ops/compliance/policy-rules/${encodeURIComponent(policy.id)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to delete policy");
      }

      setMutablePolicies((previous) => previous.filter((item) => item.id !== policy.id));
      notify(`Policy ${policy.rule_name} deleted`, "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to delete policy";
      notify(message, "error");
    } finally {
      setIsMutating(false);
    }
  }

  const inactivePolicies = policies.filter((item) => !item.is_active).length;
  const avgThreshold = policies.length > 0 ? policies.reduce((sum, item) => sum + item.min_risk_score, 0) / Math.max(1, policies.length) + 0 : 0;
  const rulesWithNotify = policies.filter((item) => item.notify_on_block).length;

  return (
    <>
    <Zone label="POLICY RULES">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">

        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5"><MetricBlock label="Active rules" value={formatCompact(reportingSummary?.kpis?.policy_rules_active ?? mutablePolicies.filter((item) => item.is_active).length)} helper="Enforcement surface" tone="amber" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Total policies" value={formatCompact(policies.length)} helper="All policy records" tone="teal" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Avg threshold" value={`${avgThreshold.toFixed(1)}`} helper="Risk floor" tone="slate" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Blocked total" value={formatCompact(reportingSummary?.kpis?.blocked_total ?? 0)} helper="30-day impact" tone="rose" /></ZoneCell>
        </ZoneGrid>
        <ZoneGrid cols={4} className="hidden sm:grid">
          <ZoneCell className="p-2.5"><MetricBlock label="Notifications sent" value={formatCompact(reportingSummary?.kpis?.notifications_sent ?? 0)} helper="Delivery trail" tone="violet" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Audit events" value={formatCompact(reportingSummary?.kpis?.audit_events ?? 0)} helper="Evidence trail" tone="emerald" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Notify-on-block" value={formatCompact(rulesWithNotify)} helper="Governance enabled" tone="teal" /></ZoneCell>
          <ZoneCell className="p-2.5"><MetricBlock label="Inactive" value={formatCompact(inactivePolicies)} helper="Needs review" tone="amber" /></ZoneCell>
        </ZoneGrid>

        <div className="flex flex-wrap items-center gap-2">
          <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
            <Button type="button" onClick={() => setIsModalOpen(true)} variant="outline" size="sm">
              <Plus className="h-3 w-3" /> ADD POLICY
            </Button>
            <DialogContent className="border-hair bg-panel text-phosphor sm:max-w-[480px]">
              <DialogHeader>
                <DialogTitle className="text-xl font-semibold">CREATE NEW POLICY RULE</DialogTitle>
                <DialogDescription className="text-ghost font-mono text-[0.65rem] uppercase tracking-wider">
                  Define a new guardrail for automated transaction enforcement.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-5 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="rule_name" className="text-xs uppercase tracking-wider text-phosphor">Rule Name</Label>
                  <Input id="rule_name" placeholder="e.g. Block High Velocity Wallet" value={newPolicy.rule_name} onChange={(e) => setNewPolicy({ ...newPolicy, rule_name: e.target.value })} className="border-hair bg-elev" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="description" className="text-xs uppercase tracking-wider text-phosphor">Description (Optional)</Label>
                  <Input id="description" placeholder="Detailed rationale for this rule" value={newPolicy.description} onChange={(e) => setNewPolicy({ ...newPolicy, description: e.target.value })} className="border-hair bg-elev" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="min_risk" className="text-xs uppercase tracking-wider text-phosphor">Min Risk Score (0-100)</Label>
                    <Input id="min_risk" type="number" min="0" max="100" value={newPolicy.min_risk_score} onChange={(e) => setNewPolicy({ ...newPolicy, min_risk_score: Number(e.target.value) })} className="border-hair bg-elev" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="priority" className="text-xs uppercase tracking-wider text-phosphor">Priority</Label>
                    <Input id="priority" type="number" value={newPolicy.priority} onChange={(e) => setNewPolicy({ ...newPolicy, priority: Number(e.target.value) })} className="border-hair bg-elev" />
                  </div>
                </div>
              </div>
              <DialogFooter className="mt-2 flex items-center justify-end gap-2">
                <Button variant="outline" onClick={() => setIsModalOpen(false)}>CANCEL</Button>
                <Button disabled={isMutating} onClick={() => void handleCreatePolicySubmit()}>{isMutating ? "CREATING…" : "CREATE POLICY"}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <div className="relative min-w-[220px] flex-1">
            <Input value={searchTerm} onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }} placeholder="Search rule name or description" className="pl-7" />
            <Search className="absolute left-2.5 top-2.5 h-3 w-3 text-dim" />
          </div>
          <select value={activeFilter} onChange={(event) => { setActiveFilter(event.target.value); setPage(1); }} className="terminal-input w-auto">
            <option value="all">All policies</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
          <Button type="button" onClick={() => void reloadPolicies()} variant="ghost" size="sm">
            <RefreshCw className="h-3 w-3" /> REFRESH
          </Button>
        </div>

        <div className="overflow-hidden border border-frame rounded-none">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" onClick={() => onSort("rule")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">Rule</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("threshold")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">Threshold</button></TableHead>
                <TableHead><button type="button" onClick={() => onSort("priority")} className="hover:text-phosphor uppercase text-[0.625rem] tracking-wider">Priority</button></TableHead>
                <TableHead>NOTIFY</TableHead>
                <TableHead>ACTIVE</TableHead>
                <TableHead>ACTIONS</TableHead>
                <TableHead>DETAIL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedPolicies.map((policy) => (
                <tr key={policy.id} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[0.65rem]">{policy.rule_name}</TableCell>
                  <TableCell className="font-mono text-[0.65rem] text-right">{policy.min_risk_score}</TableCell>
                  <TableCell className="font-mono text-[0.65rem] text-right">{policy.priority}</TableCell>
                  <TableCell><Badge variant={policy.notify_on_block ? "live" : "medium"}>{policy.notify_on_block ? "YES" : "NO"}</Badge></TableCell>
                  <TableCell><Badge variant={policy.is_active ? "safe" : "medium"}>{policy.is_active ? "ENABLED" : "DISABLED"}</Badge></TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" disabled={isMutating} onClick={() => void handleTogglePolicy(policy)} variant="outline" size="sm">{policy.is_active ? "DISABLE" : "ENABLE"}</Button>
                      <Button type="button" disabled={isMutating} onClick={() => void handleDeletePolicy(policy)} variant="ghost" size="sm">DELETE</Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <button type="button" onClick={() => setSelectedPolicy(policy)} className="text-dim hover:text-hazard font-mono uppercase text-[0.65rem] tracking-wider">POLICY</button>
                  </TableCell>
                </tr>
              ))}
              {pagedPolicies.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-ghost">No policies match current filters.</TableCell></TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>

        <TablePager
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
          onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          itemCount={sortedPolicies.length}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </ZoneBody>
    </Zone>

      <DetailDialog
        open={selectedPolicy !== null}
        onClose={() => setSelectedPolicy(null)}
        title={selectedPolicy ? selectedPolicy.rule_name : "POLICY"}
        subtitle={selectedPolicy ? `${selectedPolicy.is_active ? "ENABLED" : "DISABLED"} · PRIORITY ${selectedPolicy.priority}` : undefined}
      >
        {selectedPolicy ? (
          <div>
            <DetailRow label="Rule" value={selectedPolicy.rule_name} />
            <DetailRow label="Description" value={selectedPolicy.description || "—"} />
            <DetailRow label="Min risk score" value={selectedPolicy.min_risk_score} hazard={selectedPolicy.min_risk_score >= 80} />
            <DetailRow label="Priority" value={selectedPolicy.priority} />
            <DetailRow label="Block blacklisted" value={selectedPolicy.block_blacklisted ? "YES" : "NO"} />
            <DetailRow label="Block suspended" value={selectedPolicy.block_suspended ? "YES" : "NO"} />
            <DetailRow label="Notify on block" value={selectedPolicy.notify_on_block ? "YES" : "NO"} />
            <DetailRow label="Active" value={selectedPolicy.is_active ? "YES" : "NO"} hazard={selectedPolicy.is_active} />
            <DetailRow label="Created" value={selectedPolicy.created_at || "—"} />
            <DetailRow label="Updated" value={selectedPolicy.updated_at || "—"} />
          </div>
        ) : null}
      </DetailDialog>
    </>
  );
}