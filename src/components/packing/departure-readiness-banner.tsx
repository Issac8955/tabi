"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, ClipboardCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { TripReadinessSummary } from "@/lib/trip-readiness";

interface DepartureReadinessBannerProps {
  tripId: string;
  readiness: TripReadinessSummary;
  compact?: boolean;
  onToggleAssignedToMe?: () => void;
  assignedToMeFilterActive?: boolean;
}

export function DepartureReadinessBanner({
  tripId,
  readiness,
  compact = false,
  onToggleAssignedToMe,
  assignedToMeFilterActive = false,
}: DepartureReadinessBannerProps) {
  const isReady =
    readiness.totalTodos > 0 &&
    readiness.completedTodos === readiness.totalTodos;

  return (
    <Card
      data-testid="departure-readiness-banner"
      className="overflow-hidden border-border bg-card print:hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2">
        <div className="flex items-center gap-2">
          {isReady ? (
            <CheckCircle2
              className="h-4 w-4 text-[color:var(--stamp-lodging)]"
              aria-hidden="true"
            />
          ) : (
            <ClipboardCheck
              className="h-4 w-4 text-foreground"
              aria-hidden="true"
            />
          )}
          <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            PRE-DEPARTURE READINESS
          </span>
        </div>

        <span
          data-testid="departure-readiness-percentage"
          className="font-mono text-xs font-bold text-foreground tabular-nums"
        >
          {readiness.totalTodos === 0
            ? "尚無行前待辦"
            : `${readiness.percentage}% Ready（${readiness.completedTodos}/${readiness.totalTodos}）`}
        </span>
      </div>

      <div className="space-y-2.5 bg-surface px-4 py-3">
        <div
          aria-hidden="true"
          className="h-2 w-full overflow-hidden rounded-sm border border-border bg-card"
        >
          <div
            style={{
              width: `${readiness.totalTodos === 0 ? 0 : readiness.percentage}%`,
              backgroundColor: isReady
                ? "var(--stamp-lodging)"
                : "var(--stamp-flight)",
            }}
            className="h-full transition-[width]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground tabular-nums">
            {readiness.dueOrOverdueCount > 0 ? (
              <span
                style={{
                  color:
                    readiness.overdueCount > 0
                      ? "var(--stamp-attraction)"
                      : "var(--stamp-food)",
                  borderColor:
                    readiness.overdueCount > 0
                      ? "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)"
                      : "color-mix(in srgb, var(--stamp-food) 45%, transparent)",
                  backgroundColor:
                    readiness.overdueCount > 0
                      ? "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)"
                      : "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                }}
                className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-semibold"
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                <span>
                  尚餘 {readiness.dueOrOverdueCount} 項到期任務
                  {readiness.overdueCount > 0
                    ? `（含 ${readiness.overdueCount} 項已逾期）`
                    : ""}
                </span>
              </span>
            ) : (
              <span>
                {readiness.totalTodos === 0
                  ? "可至打包與待辦頁新增團隊行前任務並指派負責人"
                  : readiness.remainingTodos === 0
                    ? "所有行前待辦已完成，準備登機出發"
                    : `尚餘 ${readiness.remainingTodos} 項待辦任務`}
              </span>
            )}

            {readiness.assignedToMeIncompleteCount > 0 ? (
              <span className="rounded-sm border border-border bg-card px-2 py-0.5 text-[11px] text-foreground">
                指派給我：{readiness.assignedToMeIncompleteCount} 項待完成
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleAssignedToMe ? (
              <Button
                type="button"
                size="sm"
                variant={assignedToMeFilterActive ? "default" : "outline"}
                data-testid="filter-assigned-to-me"
                onClick={onToggleAssignedToMe}
                className="min-h-[44px] gap-1.5 px-3 text-xs"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  只看指派給我（{readiness.assignedToMeIncompleteCount}）
                </span>
              </Button>
            ) : null}

            {compact ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="min-h-[44px] bg-card px-3 text-xs"
              >
                <Link href={`/trips/${tripId}/packing`}>
                  前往行前待辦與打包
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </Card>
  );
}
