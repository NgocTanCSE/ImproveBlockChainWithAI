"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";
import { getPanel, getPanelInfo } from "@/components/live/panel-registry";
import Sidebar from "@/components/navigation/sidebar";
import { useDashboardData } from "@/components/live/fetch-helpers";
import { TOTAL_FEATURES, getFeatureById } from "@/lib/features";
import GlobalAssistantWidget from "@/components/global-assistant-widget";

function parseActiveFeature(searchParams: URLSearchParams | null): number {
  const raw = searchParams?.get("feature");
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed < TOTAL_FEATURES ? parsed : 0;
}

export const dynamic = "force-dynamic";

function LiveDashboard() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { notify } = useToast();

  const [currentChain] = useState<string>("ethereum");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [activeFeature, setActiveFeature] = useState(() => parseActiveFeature(searchParams));

  useEffect(() => {
    setActiveFeature(parseActiveFeature(searchParams));
  }, [searchParams]);

  const onSelectFeature = useCallback(
    (id: number) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("feature", String(id));
      params.delete("role");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [searchParams, pathname, router],
  );

  const data = useDashboardData(currentChain, { notify });

  const refresh = useCallback(() => {
    data.loadLiveData("manual");
  }, [data]);

  const panelInfo = getPanelInfo(activeFeature);
  const panel = getPanel(activeFeature, data);
  const feature = getFeatureById(activeFeature);
  const isExternal = Boolean(feature?.href);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-canvas text-phosphor font-sans">
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        activeFeature={activeFeature}
        onSelectFeature={onSelectFeature}
        alertCount={data.totalAlertCount}
        caseCount={data.totalCaseCount}
        notificationCount={data.notificationEvents.length}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2.5 sm:px-4 sm:py-3">
          {data.error && (
            <div className="mb-2.5 border border-hazard-hair bg-hazard-glass px-3 py-2">
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.06em] text-hazard">Live data error: {data.error}</p>
            </div>
          )}

          <div className="flex flex-1 flex-col gap-2.5 min-h-0">
            {!isExternal && (
              <div className="shrink-0">
                <h1 className="text-phosphor">{panelInfo.title}</h1>
                <p className="mt-0.5 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">{panelInfo.subtitle}</p>
              </div>
            )}
            <div className="flex-1 min-h-0 w-full">
              {panel}
            </div>
          </div>
        </main>
      </div>

      <GlobalAssistantWidget />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LiveDashboard />
    </Suspense>
  );
}
