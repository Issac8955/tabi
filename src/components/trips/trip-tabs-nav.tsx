"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Download,
  History,
  Luggage,
  Printer,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Ticket,
} from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { ActivityLogDrawer } from "@/components/trips/activity-log-drawer";
import {
  EmergencyCardDialog,
  type EmergencyModalTab,
} from "@/components/trips/emergency-card-dialog";
import { TripSearchDialog } from "@/components/trips/trip-search-dialog";
import { Button } from "@/components/ui/button";
import type { EmergencyInfo, QuickLinkItem } from "@/db/schema";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { cn } from "@/lib/utils";

interface TripTabsNavProps {
  tripId: string;
  tripTitle: string;
  destination: string;
  canEdit: boolean;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[];
}

type TripTabKey =
  | "itinerary"
  | "today"
  | "expenses"
  | "shopping"
  | "tickets"
  | "packing"
  | "settings";

interface IndicatorState {
  left: number;
  width: number;
  ready: boolean;
  animate: boolean;
}

export function TripTabsNav({
  tripId,
  tripTitle,
  destination,
  canEdit,
  emergencyInfo,
  quickLinks,
}: TripTabsNavProps) {
  const pathname = usePathname();
  const isOnline = useOnlineStatus();
  const navRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<TripTabKey, HTMLAnchorElement | null>>({
    itinerary: null,
    today: null,
    expenses: null,
    shopping: null,
    tickets: null,
    packing: null,
    settings: null,
  });
  const hasInitializedRef = useRef(false);
  const prevActiveKeyRef = useRef<TripTabKey | null>(null);

  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyInitialTab, setEmergencyInitialTab] =
    useState<EmergencyModalTab>("emergency");
  const [activityLogOpen, setActivityLogOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const [indicator, setIndicator] = useState<IndicatorState>({
    left: 0,
    width: 0,
    ready: false,
    animate: false,
  });

  const isPrintRoute = pathname
    ? pathname === `/trips/${tripId}/print` ||
      pathname.startsWith(`/trips/${tripId}/print/`) ||
      pathname === `/trips/${tripId}/expenses/print`
    : false;

  const activeKey: TripTabKey =
    pathname === `/trips/${tripId}/today`
      ? "today"
      : pathname === `/trips/${tripId}/expenses`
        ? "expenses"
        : pathname === `/trips/${tripId}/shopping`
          ? "shopping"
          : pathname === `/trips/${tripId}/tickets`
            ? "tickets"
            : pathname === `/trips/${tripId}/packing`
              ? "packing"
              : pathname === `/trips/${tripId}/settings`
                ? "settings"
                : "itinerary";

  const tabs: Array<{
    key: TripTabKey;
    label: string;
    href: string;
    icon: typeof BookOpen;
  }> = [
    {
      key: "itinerary",
      label: "行程本",
      href: `/trips/${tripId}`,
      icon: BookOpen,
    },
    {
      key: "today",
      label: "今日視圖",
      href: `/trips/${tripId}/today`,
      icon: Compass,
    },
    {
      key: "expenses",
      label: "記帳分帳",
      href: `/trips/${tripId}/expenses`,
      icon: Receipt,
    },
    {
      key: "shopping",
      label: "購物代購",
      href: `/trips/${tripId}/shopping`,
      icon: ShoppingBag,
    },
    {
      key: "tickets",
      label: "票證庫",
      href: `/trips/${tripId}/tickets`,
      icon: Ticket,
    },
    {
      key: "packing",
      label: "準備",
      href: `/trips/${tripId}/packing`,
      icon: Luggage,
    },
    {
      key: "settings",
      label: canEdit ? "旅程設定" : "旅程資訊",
      href: `/trips/${tripId}/settings`,
      icon: Settings,
    },
  ];

  const syncIndicator = useCallback(
    (animate: boolean) => {
      if (isPrintRoute) {
        return;
      }

      const activeEl = tabRefs.current[activeKey];
      if (!activeEl) {
        return;
      }

      setIndicator({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        ready: true,
        animate,
      });
    },
    [activeKey, isPrintRoute],
  );

  useLayoutEffect(() => {
    if (isPrintRoute) {
      return;
    }

    const isRouteSwitch =
      hasInitializedRef.current && prevActiveKeyRef.current !== activeKey;
    hasInitializedRef.current = true;
    prevActiveKeyRef.current = activeKey;

    syncIndicator(isRouteSwitch);

    const scrollContainer = scrollContainerRef.current;
    const activeEl = tabRefs.current[activeKey];
    if (scrollContainer && activeEl) {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const containerRect = scrollContainer.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();
      const deltaLeft = elRect.left - containerRect.left;
      const deltaRight = elRect.right - containerRect.right;
      let nextLeft = scrollContainer.scrollLeft;

      if (deltaLeft < 0) {
        nextLeft += deltaLeft;
      } else if (deltaRight > 0) {
        nextLeft += deltaRight;
      }

      if (nextLeft !== scrollContainer.scrollLeft) {
        const maxLeft = Math.max(
          0,
          scrollContainer.scrollWidth - scrollContainer.clientWidth,
        );
        const clampedLeft = Math.min(Math.max(0, nextLeft), maxLeft);
        if (typeof scrollContainer.scrollTo === "function") {
          scrollContainer.scrollTo({
            left: clampedLeft,
            behavior:
              isRouteSwitch && !prefersReducedMotion ? "smooth" : "auto",
          });
        } else {
          scrollContainer.scrollLeft = clampedLeft;
        }
      }
    }

    const trackEl = trackRef.current;
    let observer: ResizeObserver | null = null;
    if (trackEl && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        syncIndicator(false);
      });
      observer.observe(trackEl);
    }

    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) {
          syncIndicator(false);
        }
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [activeKey, isPrintRoute, syncIndicator]);

  useLayoutEffect(() => {
    if (isPrintRoute || typeof document === "undefined") {
      return;
    }

    const navEl = navRef.current;
    if (!navEl) {
      return;
    }

    const updateNavHeight = () => {
      const height = Math.ceil(navEl.getBoundingClientRect().height);
      document.documentElement.style.setProperty(
        "--tabi-trip-nav-height",
        `${height}px`,
      );
    };

    updateNavHeight();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateNavHeight);
      observer.observe(navEl);
    }

    return () => {
      observer?.disconnect();
      document.documentElement.style.removeProperty("--tabi-trip-nav-height");
    };
  }, [isPrintRoute]);

  if (isPrintRoute) {
    return null;
  }

  return (
    <>
      <nav
        ref={navRef}
        aria-label="旅程分頁導覽"
        className="sticky top-0 z-30 border-b border-border bg-card print:hidden"
      >
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1.5 px-4 pt-2.5">
          {/* Top Utility Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 shrink-0 bg-surface px-2 text-xs sm:px-2.5"
            >
              <Link href="/trips">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">返回我的旅程</span>
                <span className="sm:hidden">旅程</span>
              </Link>
            </Button>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="trip-search-trigger"
                aria-label="搜尋旅程內容（Cmd+K）"
                onClick={() => setSearchOpen(true)}
                className="h-7 gap-1 bg-surface px-2 text-xs sm:px-2.5"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">搜尋</span>
                <kbd className="hidden rounded border border-border bg-card px-1 font-mono text-[10px] text-muted-foreground sm:inline">
                  ⌘K
                </kbd>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEmergencyInitialTab("emergency");
                  setEmergencyOpen(true);
                }}
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--stamp-food) 45%, var(--border))",
                  color: "var(--stamp-food)",
                }}
                className="h-7 gap-1 bg-surface px-2 text-xs font-medium sm:px-2.5"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>緊急小卡</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActivityLogOpen(true)}
                className="h-7 gap-1 bg-surface px-2 text-xs sm:px-2.5"
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>近期異動</span>
              </Button>

              <ThemeSwitcher compact />

              <NotificationBell compact />

              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 bg-surface px-2 text-xs sm:px-2.5"
              >
                <Link href={`/trips/${tripId}/print`}>
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">列印行程</span>
                  <span className="sm:hidden">列印</span>
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 bg-surface px-2 text-xs sm:px-2.5"
              >
                <a href={`/api/trips/${tripId}/export/ics`} download>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">匯出 .ics</span>
                  <span className="sm:hidden">.ics</span>
                </a>
              </Button>
            </div>
          </div>

          {/* Scrollable Tab Track with Relative Indicator Parent */}
          <div
            ref={scrollContainerRef}
            className="tabi-tabs-scroll overflow-x-auto"
          >
            <div
              ref={trackRef}
              className="relative inline-flex min-w-full items-center gap-1 sm:gap-2"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = tab.key === activeKey;
                return (
                  <Link
                    key={tab.key}
                    ref={(el) => {
                      tabRefs.current[tab.key] = el;
                    }}
                    href={tab.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-medium transition-colors sm:text-sm",
                      isActive
                        ? "font-semibold text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </Link>
                );
              })}

              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute bottom-0 left-0 h-[2px] bg-foreground",
                  indicator.animate
                    ? "transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
                    : "",
                )}
                style={{
                  width: `${indicator.width}px`,
                  transform: `translateX(${indicator.left}px)`,
                  opacity: indicator.ready ? 1 : 0,
                }}
              />
            </div>
          </div>
        </div>
      </nav>

      <EmergencyCardDialog
        open={emergencyOpen}
        onOpenChange={setEmergencyOpen}
        initialTab={emergencyInitialTab}
        tripId={tripId}
        tripTitle={tripTitle}
        destination={destination}
        canEdit={canEdit}
        isOnline={isOnline}
        emergencyInfo={emergencyInfo}
        quickLinks={quickLinks}
      />

      <ActivityLogDrawer
        tripId={tripId}
        open={activityLogOpen}
        onOpenChange={setActivityLogOpen}
      />

      <TripSearchDialog
        tripId={tripId}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onOpenEmergency={() => {
          setEmergencyInitialTab("emergency");
          setEmergencyOpen(true);
        }}
      />
    </>
  );
}
