"use client";

import { useEffect, useMemo, useState } from "react";
import type { AuditCompleteness, AuditGaps } from "../dashboard-utils";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";
import {
  EmptyState,
  MetricBlock,
  TablePager,
  formatCompact,
  formatPercent,
} from "../dashboard-utils";

export default function AuditPanel({
  auditCompleteness,
  auditGaps,
  onRefresh,
  isLoading = false,
}: {
  auditCompleteness: AuditCompleteness | null;
  auditGaps: AuditGaps | null;
  onRefresh?: () => void;
  isLoading?: boolean;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [checksPage, setChecksPage] = useState(1);
  const [missingPage, setMissingPage] = useState(1);
  const [checksPageSize, setChecksPageSize] = useState(5);
  const [missingPageSize, setMissingPageSize] = useState(5);

  const checksTotal = auditCompleteness?.checks.length ?? 0;
  const missingTotal = auditGaps?.missing_actions.length ?? 0;
  const checksTotalPages = Math.max(1, Math.ceil(checksTotal / checksPageSize));
  const missingTotalPages = Math.max(1, Math.ceil(missingTotal / missingPageSize));


  useEffect(() => {
    if (checksPage > checksTotalPages) setChecksPage(Math.max(1, checksTotalPages));
  }, [checksTotalPages, checksPage]);

  useEffect(() => {
    if (missingPage > missingTotalPages) setMissingPage(Math.max(1, missingTotalPages));
  }, [missingTotalPages, missingPage]);

  const checkedChecks = useMemo(() => {
    if (!auditCompleteness?.checks) return [];
    return auditCompleteness.checks.filter((c) =>
      c.action_type.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [auditCompleteness, searchTerm]);

  const checkedMissing = useMemo(() => {
    if (!auditGaps?.missing_actions) return [];
    return auditGaps.missing_actions.filter((m) =>
      m.action_type.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.owner_role.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.reason.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [auditGaps, searchTerm]);

  const pagedChecks = useMemo(() => {
    const startIndex = (checksPage - 1) * checksPageSize;
    return checkedChecks.slice(startIndex, startIndex + checksPageSize);
  }, [checkedChecks, checksPage, checksPageSize]);

  const pagedMissing = useMemo(() => {
    const startIndex = (missingPage - 1) * missingPageSize;
    return checkedMissing.slice(startIndex, startIndex + missingPageSize);
  }, [checkedMissing, missingPage, missingPageSize]);

  return (
    <Zone>
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
      <ZoneGrid cols={4} className="grid-cols-2 md:grid-cols-4">
        <ZoneCell><MetricBlock label="Completeness" value={formatPercent(auditCompleteness?.completeness_pct ?? 0)} helper="Audit coverage" tone="teal" /></ZoneCell>
        <ZoneCell><MetricBlock label="Required" value={formatCompact(auditCompleteness?.required_actions ?? 0)} helper="Required actions" tone="teal" /></ZoneCell>
        <ZoneCell><MetricBlock label="Present" value={formatCompact(auditCompleteness?.present_actions ?? 0)} helper="Captured actions" tone="teal" /></ZoneCell>
        <ZoneCell><MetricBlock label="Missing" value={formatCompact(auditGaps?.missing_count ?? 0)} helper="Outstanding gaps" tone="amber" /></ZoneCell>
      </ZoneGrid>

      <div className="flex items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setChecksPage(1);
              setMissingPage(1);
            }}
            placeholder="Search audit checks / missing actions"
            className="h-10 w-full rounded-none border border-hair bg-panel px-3 text-sm text-phosphor outline-none transition focus:border-hair"
          />
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={() => onRefresh()}
            className="h-10 rounded-none border border-hair bg-elev px-3 text-xs font-medium text-phosphor transition hover:border-hair/80"
          >
            Refresh
          </button>
        )}
      </div>

      <div className="grid min-h-0 flex-1 gap-6 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-3 [&>.table-pager]:mt-auto">
          <p className="text-sm font-semibold text-phosphor">Audit checks</p>
          <div className="min-h-0 overflow-x-auto">
            <table className="data-table [&_td]:whitespace-normal [&_th]:whitespace-normal">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Action</th>
                  <th className="px-4 py-3 text-left font-medium">Count</th>
                  <th className="px-4 py-3 text-left font-medium">Present</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && pagedChecks.length === 0 ? (
                  Array.from({ length: checksPageSize }).map((_, index) => (
                    <tr key={`skeleton-${index}`}>
                      <td colSpan={3} className="px-4 py-2"><span className="skeleton block h-6 w-full" /></td>
                    </tr>
                  ))
                ) : pagedChecks.length ? pagedChecks.map((check) => (
                  <tr key={check.action_type}>
                    <td className="px-4 py-3">{check.action_type}</td>
                    <td className="px-4 py-3">{check.count}</td>
                    <td className="px-4 py-3">{check.present ? "Yes" : "No"}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-sm text-phosphor">No audit checks found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {isLoading && checksTotal === 0 ? null : <TablePager
            page={checksPage}
            totalPages={checksTotalPages}
            onPrev={() => setChecksPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setChecksPage((prev) => Math.min(checksTotalPages, prev + 1))}
            itemCount={checkedChecks.length}
            pageSize={checksPageSize}
            pageSizeOptions={[5, 10, 25]}
            onPageSizeChange={(size) => {
              setChecksPageSize(size);
              setChecksPage(1);
            }}
          />}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col gap-3 [&>.table-pager]:mt-auto">
          <p className="text-sm font-semibold text-phosphor">Missing actions</p>
          <div className="min-h-0 overflow-x-auto">
            <table className="data-table [&_td]:whitespace-normal [&_th]:whitespace-normal">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Action</th>
                  <th className="hidden px-4 py-3 text-left font-medium sm:table-cell">Owner</th>
                  <th className="px-4 py-3 text-left font-medium">Reason</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && pagedMissing.length === 0 ? (
                  Array.from({ length: missingPageSize }).map((_, index) => (
                    <tr key={`skeleton-${index}`}>
                      <td colSpan={3} className="px-4 py-2"><span className="skeleton block h-6 w-full" /></td>
                    </tr>
                  ))
                ) : pagedMissing.length ? pagedMissing.map((item) => (
                  <tr key={`${item.action_type}-${item.reason}`}>
                    <td className="px-4 py-3">{item.action_type}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">{item.owner_role}</td>
                    <td className="px-4 py-3" style={{ whiteSpace: "normal" }}>{item.reason}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-sm text-phosphor">No missing actions.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {isLoading && missingTotal === 0 ? null : <TablePager
            page={missingPage}
            totalPages={missingTotalPages}
            onPrev={() => setMissingPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setMissingPage((prev) => Math.min(missingTotalPages, prev + 1))}
            itemCount={checkedMissing.length}
            pageSize={missingPageSize}
            pageSizeOptions={[5, 10, 25]}
            onPageSizeChange={(size) => {
              setMissingPageSize(size);
              setMissingPage(1);
            }}
          />}
        </div>
      </div>
    </ZoneBody>
    </Zone>
  );
}
