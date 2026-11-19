"use client";

import { useEffect, useMemo, useState } from "react";
import type { NotificationItem } from "../dashboard-utils";
import { EmptyState, TablePager, SeverityPill } from "../dashboard-utils";

import { Zone, ZoneBody } from "@/components/ui/zone";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

export default function NotificationTable({ notifications }: { notifications: NotificationItem[] }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const pageSizeOptions = [8, 20, 50];

  const totalPages = Math.max(1, Math.ceil(notifications.length / pageSize));
  const pagedNotifications = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return notifications.slice(startIndex, startIndex + pageSize);
  }, [notifications, page, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  if (!notifications.length) {
    return (
      <Zone label="NOTIFICATIONS">
        <ZoneBody className="flex items-center justify-center"><EmptyState message="No notification events have been recorded yet." /></ZoneBody>
      </Zone>
    );
  }

  return (
    <Zone label="NOTIFICATIONS">
      <ZoneBody className="flex flex-col gap-[var(--zone-gap)]">
        <div className="flex-1 min-h-0 overflow-auto border border-frame rounded-none">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>CHANNEL</TableHead>
                <TableHead>RECIPIENT</TableHead>
                <TableHead>SEVERITY</TableHead>
                <TableHead>STATUS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedNotifications.map((notification) => (
                <tr key={notification.id} className="border-b border-hair hover:bg-elev/40 transition-colors">
                  <TableCell className="font-mono text-[0.65rem] uppercase tracking-wider text-ghost">{notification.channel}</TableCell>
                  <TableCell className="font-mono text-[0.65rem]">{notification.recipient}</TableCell>
                  <TableCell><SeverityPill severity={notification.severity} /></TableCell>
                  <TableCell className="font-mono text-[0.65rem] uppercase tracking-wider text-dim">{notification.status}</TableCell>
                </tr>
              ))}
            </TableBody>
          </Table>
        </div>
        <TablePager
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
          onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          itemCount={notifications.length}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </ZoneBody>
    </Zone>
  );
}