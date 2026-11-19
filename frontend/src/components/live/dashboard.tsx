"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useToast } from "@/lib/toast-context";
import { demoUser } from "@/lib/demo";
import { cn } from "@/lib/utils";
import { getPanel, getPanelInfo } from "./panel-registry";
import Sidebar from "../navigation/sidebar";
import { useDashboardData } from "./fetch-helpers";
import { TOTAL_FEATURES } from "@/lib/features";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

function parseActiveFeature(searchParams: URLSearchParams | null): number {
  const raw = searchParams?.get("feature");
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed < TOTAL_FEATURES ? parsed : 0;
}

export default function LiveDashboard() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const user = demoUser();
  const { notify } = useToast();

  const [currentChain, setCurrentChain] = useState<string>("ethereum");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [activeFeature, setActiveFeature] = useState(() => parseActiveFeature(searchParams));
  const [isHeaderVisible, setIsHeaderVisible] = useState<boolean>(true);
  const headerRef = useRef<HTMLElement | null>(null);
  const lastScrollTopRef = useRef<number>(0);
  const accumulatedDeltaRef = useRef<number>(0);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const activeOrgSlug = searchParams.get("org");

  useEffect(() => {
    setActiveFeature(parseActiveFeature(searchParams));
  }, [searchParams]);

  useEffect(() => {
    setIsHeaderVisible(true);
  }, [activeFeature]);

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

  const handleMainScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    const current = e.currentTarget.scrollTop;
    const diff = current - lastScrollTopRef.current;
    lastScrollTopRef.current = current;

    if (current <= 25) {
      setIsHeaderVisible(true);
      accumulatedDeltaRef.current = 0;
      return;
    }

    if ((accumulatedDeltaRef.current > 0 && diff < 0) || (accumulatedDeltaRef.current < 0 && diff > 0)) {
      accumulatedDeltaRef.current = 0;
    }
    accumulatedDeltaRef.current += diff;

    if (accumulatedDeltaRef.current > 60) {
      setIsHeaderVisible(false);
    } else if (accumulatedDeltaRef.current < -30) {
      setIsHeaderVisible(true);
    }
  }, []);

  const handleHeaderWheel = useCallback((e: React.WheelEvent<HTMLElement>) => {
    if (e.deltaY > 15 && mainScrollRef.current) {
      mainScrollRef.current.scrollTop += e.deltaY;
    }
  }, []);

  const toggleHeader = useCallback(() => {
    setIsHeaderVisible(prev => !prev);
  }, []);

  const data = useDashboardData(currentChain, { notify });

  const refresh = useCallback(() => {
    data.loadLiveData("manual");
  }, [data]);

  const panelInfo = getPanelInfo(activeFeature);
  const panel = getPanel(activeFeature, data);

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-canvas text-phosphor font-sans relative">
      <div className="flex-1 flex overflow-hidden w-full relative">

        <Sidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          activeFeature={activeFeature}
          onSelectFeature={onSelectFeature}
          alertCount={data.totalAlertCount}
          caseCount={data.totalCaseCount}
          notificationCount={data.notificationEvents.length}
        />

        <main
          ref={mainScrollRef}
          onScroll={handleMainScroll}
          className="flex-1 min-w-0 h-full overflow-y-auto px-3.5 py-2.5 sm:px-4 sm:py-3 pb-3 sm:pb-4 flex flex-col gap-2.5 lg:gap-3"
        >
          {data.error ? (
            <div className="bg-hazard-glass/10 rounded-none p-3 text-xs text-hazard">
              Live data error: {data.error}
            </div>
          ) : null}

          <div className="flex-1 min-h-0 flex flex-col gap-2.5 2xl:gap-3.5">
            <div className="shrink-0">
              <h2 className="text-sm font-bold text-phosphor tracking-tight">{panelInfo.title}</h2>
              <p className="text-[11px] text-ghost mt-0.5">{panelInfo.subtitle}</p>
            </div>
            {panel}
          </div>
        </main>
      </div>
    </div>
  );
}