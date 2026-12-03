"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";
import { getPanel, getPanelInfo } from "@/components/live/panel-registry";
import Sidebar from "@/components/navigation/sidebar";
import { useDashboardData } from "@/components/live/fetch-helpers";
import { getFeatureById } from "@/lib/features";
import GlobalAssistantWidget from "@/components/global-assistant-widget";
import { Button } from "@/components/ui/button";
import { Menu, RefreshCw, X } from "lucide-react";

function parseActiveFeature(searchParams: URLSearchParams | null): number {
  const raw = searchParams?.get("feature");
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && getFeatureById(parsed) ? parsed : 0;
}

export const dynamic = "force-dynamic";

function LiveDashboard() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { notify } = useToast();

  const [currentChain] = useState<string>("ethereum");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeFeature, setActiveFeature] = useState(() => parseActiveFeature(searchParams));

  useEffect(() => {
    setActiveFeature(parseActiveFeature(searchParams));
  }, [searchParams]);

  // Switching modules must start at the top. Without this the page keeps
  // the previous scroll position and a shorter module looks blank.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [activeFeature]);

  // A reading surface: drop the global CRT scanline/noise overlay while the
  // console is mounted so metrics and tables stay crisp, then restore it.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("no-grain");
    return () => root.classList.remove("no-grain");
  }, []);

  const onSelectFeature = useCallback(
    (id: number) => {
      setMobileNavOpen(false);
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

  const onLogout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Cookie removal is best-effort; the redirect still clears the UI.
    }
    router.replace("/login");
  }, [router]);

  const panelInfo = getPanelInfo(activeFeature);
  const panel = getPanel(activeFeature, data);
  const feature = getFeatureById(activeFeature);
  const isExternal = Boolean(feature?.href);

  return (
    <div className="console-page flex min-h-[100dvh] w-full bg-canvas font-sans text-phosphor">
      {mobileNavOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      <div
        className={cn(
          "fixed inset-y-0 left-0 z-40 h-[100dvh] transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-[100dvh] lg:translate-x-0",
          mobileNavOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          activeFeature={activeFeature}
          onSelectFeature={onSelectFeature}
          alertCount={data.totalAlertCount}
          caseCount={data.totalCaseCount}
          notificationCount={data.notificationEvents.length}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="min-w-0 flex-1">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
            <header className="console-header">
              <div className="flex min-w-0 items-start gap-3">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Open navigation"
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center border border-frame bg-panel text-dim transition-colors hover:text-phosphor lg:hidden"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="console-title">{panelInfo.title}</h1>
                  <p className="console-subtitle">{panelInfo.subtitle}</p>
                </div>
              </div>

              <div className="console-actions">
                <span className="console-chip">
                  <span className="console-dot" />
                  Live
                </span>
                <span className="console-chip capitalize">{currentChain}</span>
                <Button variant="outline" size="sm" onClick={refresh} disabled={data.isLoading}>
                  <RefreshCw className={cn("h-3.5 w-3.5", data.isLoading && "animate-spin")} />
                  Refresh
                </Button>
                <Button variant="outline" size="sm" onClick={onLogout}>
                  Log out
                </Button>
              </div>
            </header>

            {data.error && (
              <div className="flex items-start gap-2.5 border-l-2 border-hazard bg-hazard-glass px-4 py-3">
                <X className="mt-0.5 h-4 w-4 shrink-0 text-hazard" />
                <p className="text-[13px] leading-relaxed text-hazard">
                  Live data error: {data.error}
                </p>
              </div>
            )}

            <div className="panel-host">
              {panel}
              {isExternal && !panel && (
                <div className="flex flex-col items-center justify-center gap-3 border border-frame bg-panel px-6 py-16 text-center">
                  <p className="text-[13px] leading-relaxed text-dim">
                    This module is a dedicated application and does not render as an inline panel.
                  </p>
                  <a
                    href={feature?.href || "/reporting/dashboard"}
                    className="inline-flex items-center gap-2 border border-frame bg-elev px-4 py-2 text-[12.5px] text-dim transition-colors hover:text-phosphor"
                  >
                    Open {feature?.label || "module"}
                  </a>
                </div>
              )}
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
