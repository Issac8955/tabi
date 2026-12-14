"use client";

import { useEffect, useRef } from "react";
import { CalendarDays, Lightbulb } from "lucide-react";
import { addDaysToIsoDate } from "@/lib/date";
import {
  formatShortMonthDay,
  type ItineraryTopView,
} from "@/lib/itinerary-nav";
import { cn } from "@/lib/utils";
import type { TripDayRecord } from "@/services/trips";

interface ItineraryNavBarProps {
  topView: ItineraryTopView;
  focusedDayNumber: number | null;
  days: TripDayRecord[];
  tripStartDate: string;
  todayDayNumber: number | null;
  wishlistCount: number;
  onSelectView: (view: "timeline" | "wishlist") => void;
  onSelectDay: (dayNumber: number | null) => void;
}

export function ItineraryNavBar({
  topView,
  focusedDayNumber,
  days,
  tripStartDate,
  todayDayNumber,
  wishlistCount,
  onSelectView,
  onSelectDay,
}: ItineraryNavBarProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasInitializedScrollRef = useRef(false);

  const activeDayKey =
    focusedDayNumber === null ? "all" : `day-${focusedDayNumber}`;

  useEffect(() => {
    if (topView !== "timeline" || days.length === 0) {
      return;
    }

    const scroller = scrollerRef.current;
    const activeEl = tabRefs.current[activeDayKey];
    const isInitial = !hasInitializedScrollRef.current;
    hasInitializedScrollRef.current = true;

    if (!scroller || !activeEl) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const scrollerRect = scroller.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    const rawTargetLeft =
      scroller.scrollLeft +
      (elRect.left - scrollerRect.left) -
      (scrollerRect.width - elRect.width) / 2;
    const maxScrollLeft = Math.max(
      0,
      scroller.scrollWidth - scroller.clientWidth,
    );
    const clampedLeft = Math.min(Math.max(0, rawTargetLeft), maxScrollLeft);

    if (typeof scroller.scrollTo === "function") {
      scroller.scrollTo({
        left: clampedLeft,
        behavior: isInitial || prefersReducedMotion ? "auto" : "smooth",
      });
    } else {
      scroller.scrollLeft = clampedLeft;
    }
  }, [activeDayKey, days.length, topView]);

  return (
    <div
      data-testid="itinerary-sticky-nav"
      style={{ top: "var(--tabi-trip-nav-height, 0px)" }}
      className="sticky z-20 w-full min-w-0 max-w-full space-y-2 rounded-md border border-border bg-card p-2 print:hidden"
    >
      {/* Top-level Segmented Control: [行程時間軸] / [靈感池 · N] */}
      <div
        role="tablist"
        aria-label="行程與靈感池切換"
        data-testid="itinerary-view-switcher"
        className="grid w-full grid-cols-2 gap-1 rounded-md border border-border bg-secondary/70 p-1 sm:inline-grid sm:w-auto sm:min-w-[300px]"
      >
        <button
          type="button"
          role="tab"
          data-testid="view-tab-timeline"
          aria-selected={topView === "timeline"}
          onClick={() => onSelectView("timeline")}
          className={cn(
            "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border px-3 py-2 text-xs transition-colors",
            topView === "timeline"
              ? "border-border bg-surface font-semibold text-foreground"
              : "border-transparent font-medium text-muted-foreground hover:text-foreground",
          )}
        >
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>行程時間軸</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="view-tab-wishlist"
          aria-selected={topView === "wishlist"}
          onClick={() => onSelectView("wishlist")}
          className={cn(
            "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border px-3 py-2 text-xs transition-colors",
            topView === "wishlist"
              ? "border-border bg-surface font-semibold text-foreground"
              : "border-transparent font-medium text-muted-foreground hover:text-foreground",
          )}
        >
          <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>靈感池</span>
          <span
            data-testid="wishlist-count-badge"
            className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] leading-none text-foreground tabular-nums"
          >
            {wishlistCount}
          </span>
        </button>
      </div>

      {/* Sticky Horizontal Notebook Day Index Bar */}
      {topView === "timeline" && days.length > 0 ? (
        <nav
          aria-label="行程日期索引"
          data-testid="sticky-day-index-bar"
          className="flex w-full min-w-0 items-center"
        >
          <div
            ref={scrollerRef}
            className="tabi-tabs-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
          >
            <button
              type="button"
              ref={(el) => {
                tabRefs.current.all = el;
              }}
              data-testid="day-index-all"
              aria-pressed={focusedDayNumber === null}
              onClick={() => onSelectDay(null)}
              className={cn(
                "flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center rounded-sm border px-2.5 py-1 transition-colors",
                focusedDayNumber === null
                  ? "border-foreground bg-primary font-semibold text-primary-foreground"
                  : "border-border bg-surface text-foreground hover:border-foreground/50",
              )}
            >
              <span className="text-xs leading-tight">全覽</span>
              <span
                className={cn(
                  "font-mono text-[10px] leading-tight tabular-nums",
                  focusedDayNumber === null
                    ? "text-primary-foreground/80"
                    : "text-muted-foreground",
                )}
              >
                {days.length}天
              </span>
            </button>

            {days.map((day) => {
              const isSelected = focusedDayNumber === day.dayNumber;
              const isToday = todayDayNumber === day.dayNumber;
              const calendarDate = addDaysToIsoDate(
                tripStartDate,
                day.dayNumber - 1,
              );
              const shortDate = formatShortMonthDay(calendarDate);

              return (
                <button
                  key={day.id}
                  type="button"
                  ref={(el) => {
                    tabRefs.current[`day-${day.dayNumber}`] = el;
                  }}
                  data-testid={`day-index-day-${day.dayNumber}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectDay(day.dayNumber)}
                  className={cn(
                    "relative flex min-h-[44px] min-w-[54px] shrink-0 flex-col items-center justify-center rounded-sm border px-2.5 py-1 transition-colors",
                    isSelected
                      ? "border-foreground bg-primary font-semibold text-primary-foreground"
                      : "border-border bg-surface text-foreground hover:border-foreground/50",
                  )}
                >
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-xs leading-tight font-semibold tabular-nums">
                      D{day.dayNumber}
                    </span>
                    {isToday ? (
                      <span
                        data-testid="day-index-today-badge"
                        style={
                          isSelected
                            ? undefined
                            : {
                                color: "var(--stamp-food)",
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-food) 45%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                              }
                        }
                        className={cn(
                          "rounded-sm border px-1 py-0.25 font-mono text-[9px] leading-none font-semibold",
                          isSelected &&
                            "border-primary-foreground/40 bg-primary-foreground/15 text-primary-foreground",
                        )}
                      >
                        今日
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={cn(
                      "font-mono text-[10px] leading-tight tabular-nums",
                      isSelected
                        ? "text-primary-foreground/80"
                        : "text-muted-foreground",
                    )}
                  >
                    {shortDate}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
