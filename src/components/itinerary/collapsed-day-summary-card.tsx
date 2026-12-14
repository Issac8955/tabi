"use client";

import { ChevronRight, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { CollapsedDaySummary } from "@/lib/itinerary-nav";
import type { TripDayRecord } from "@/services/trips";

interface CollapsedDaySummaryCardProps {
  day: TripDayRecord;
  summary: CollapsedDaySummary;
  isToday: boolean;
  onExpand: () => void;
  onFocusDay: () => void;
}

export function CollapsedDaySummaryCard({
  day,
  summary,
  isToday,
  onExpand,
  onFocusDay,
}: CollapsedDaySummaryCardProps) {
  return (
    <Card
      data-testid={`day-collapsed-summary-${day.dayNumber}`}
      className="flex min-w-0 items-stretch overflow-hidden border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={false}
        data-testid={`day-collapse-toggle-${day.dayNumber}`}
        onClick={onExpand}
        className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-secondary/40"
      >
        <ChevronRight
          className="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
            <span className="font-semibold text-foreground">
              {summary.dayLabel}
            </span>
            <span className="text-muted-foreground">· {summary.dateLabel}</span>
            <span className="text-muted-foreground">
              · {summary.stopCountLabel}
            </span>

            {isToday ? (
              <span
                style={{
                  color: "var(--stamp-food)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-food) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold"
              >
                今日
              </span>
            ) : null}

            {summary.allArrived ? (
              <span
                style={{
                  color: "var(--stamp-lodging)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-lodging) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold"
              >
                全數到達
              </span>
            ) : summary.arrivedCount > 0 ? (
              <span
                style={{
                  color: "var(--stamp-lodging)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-lodging) 40%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-lodging) 10%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium"
              >
                已達 {summary.arrivedCount}/{summary.stopCount}
              </span>
            ) : null}

            {summary.lockedCount > 0 ? (
              <span
                style={{
                  color: "var(--stamp-transit)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                }}
                className="inline-flex items-center gap-0.5 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium"
              >
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                <span>鎖定 {summary.lockedCount}</span>
              </span>
            ) : null}
          </div>

          <p className="truncate text-xs text-muted-foreground">
            {day.title ? `${day.title} · ` : ""}
            {summary.previewText}
          </p>
        </div>
      </button>

      <button
        type="button"
        data-testid={`day-focus-from-collapsed-${day.dayNumber}`}
        aria-label={`專注檢視 Day ${day.dayNumber}`}
        onClick={onFocusDay}
        className="flex min-h-[44px] min-w-[48px] shrink-0 flex-col items-center justify-center border-l border-dashed border-border bg-surface/60 px-2.5 font-mono text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
      >
        <span>D{day.dayNumber}</span>
        <span className="font-sans text-[10px] font-normal">專注</span>
      </button>
    </Card>
  );
}
