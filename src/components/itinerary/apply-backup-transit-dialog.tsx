"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { computeRippleScheduleShift } from "@/lib/schedule-shift";
import { computeBackupDelayMinutes } from "@/lib/transit-assistant";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type {
  ApplyBackupTransitLegResult,
  TripTransitLegRecord,
} from "@/services/transit-legs";

interface ApplyBackupTransitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripVersion: number;
  leg: TripTransitLegRecord | null;
  dayItems: ItineraryItemRecord[];
  onApplied: (result: ApplyBackupTransitLegResult) => void;
}

export function ApplyBackupTransitDialog({
  open,
  onOpenChange,
  tripId,
  tripVersion,
  leg,
  dayItems,
  onApplied,
}: ApplyBackupTransitDialogProps) {
  const [shiftFollowing, setShiftFollowing] = useState(true);
  const [isApplying, setIsApplying] = useState(false);

  const deltaMinutes = useMemo(
    () => (leg ? computeBackupDelayMinutes(leg) : null),
    [leg],
  );

  const preview = useMemo(() => {
    if (!leg || deltaMinutes === null || deltaMinutes <= 0) {
      return null;
    }
    return computeRippleScheduleShift(dayItems, leg.toItemId, deltaMinutes);
  }, [leg, dayItems, deltaMinutes]);

  if (!leg) {
    return null;
  }

  const nextDep = leg.backupDepartureTime ?? leg.plannedDepartureTime;
  const nextArr = leg.backupArrivalTime ?? leg.plannedArrivalTime;
  const hasValidDelta = deltaMinutes !== null && deltaMinutes > 0;

  async function handleConfirm() {
    if (!leg || !hasValidDelta) {
      toast.error("此班次尚未設定有效的備用下一班時間");
      return;
    }

    setIsApplying(true);
    try {
      const expectedItemVersions: Record<string, number> = {};
      for (const item of dayItems) {
        expectedItemVersions[item.id] = item.version;
      }

      const res = await fetch(
        `/api/trips/${tripId}/transit-legs/${leg.id}/apply-backup`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedTripVersion: tripVersion,
            expectedItemVersions,
            shiftFollowing,
          }),
        },
      );

      const json = (await res.json()) as {
        ok?: boolean;
        data?: ApplyBackupTransitLegResult;
        message?: string;
      };

      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "套用備用班次失敗，請稍後再試");
        return;
      }

      toast.success(
        json.data.shifted
          ? `已改搭下一班，並順延後續行程 +${json.data.deltaMinutes} 分鐘`
          : `已切換至備用下一班（+${json.data.deltaMinutes} 分鐘）`,
      );
      onApplied(json.data);
      onOpenChange(false);
    } catch {
      toast.error("套用備用班次時發生異常，請稍後再試");
    } finally {
      setIsApplying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="apply-backup-transit-dialog"
        className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>確認改搭下一班</DialogTitle>
          <DialogDescription>
            {hasValidDelta
              ? `班次預計延後 +${deltaMinutes} 分鐘；系統會於單一交易內切換班次並連動延誤順延（自動跳過時間鎖定項目、於 23:59 截停）。`
              : "目前備用班次時間未晚於預定班次，無法執行順延。"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Backup Leg Switch Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-card px-3 py-2.5 font-mono text-xs tabular-nums">
            <span className="text-muted-foreground line-through">
              {leg.plannedDepartureTime ?? "--:--"} →{" "}
              {leg.plannedArrivalTime ?? "--:--"}
            </span>
            <ArrowRight
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="font-semibold text-foreground">
              {nextDep ?? "--:--"} → {nextArr ?? "--:--"}
            </span>
            {hasValidDelta ? (
              <span
                style={{
                  color: "var(--stamp-attraction)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 text-[11px] font-bold"
              >
                +{deltaMinutes} 分鐘
              </span>
            ) : null}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-sm border border-border bg-surface px-3 py-2.5 text-xs">
            <input
              type="checkbox"
              checked={shiftFollowing}
              disabled={isApplying}
              onChange={(e) => setShiftFollowing(e.target.checked)}
              className="h-4 w-4 accent-foreground"
            />
            <span className="font-medium text-foreground">
              同步順延抵達站與當日後續未鎖定行程（+{deltaMinutes ?? 0} 分鐘）
            </span>
          </label>

          {shiftFollowing && preview?.cappedAtEndOfDay ? (
            <div
              data-testid="backup-shift-capped-warning"
              style={{
                color: "var(--stamp-attraction)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
              }}
              className="flex items-start gap-2 rounded-sm border px-3 py-2 text-xs"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                部分後續行程順延後已達 23:59 上限，系統已自動截停（不會跨日回繞）。
              </span>
            </div>
          ) : null}

          {shiftFollowing && preview && preview.overlaps.length > 0 ? (
            <div
              data-testid="backup-shift-overlap-warning"
              className="space-y-1 rounded-sm border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>偵測到時間重疊警告：</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {preview.overlaps.map((ov, idx) => (
                  <li key={idx}>{ov.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {shiftFollowing && preview ? (
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                PREVIEW · 延誤順延前後對比
              </p>
              <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-sm border border-border bg-card p-2.5">
                {preview.previews.map((row) => (
                  <div
                    key={row.item.id}
                    data-testid={`backup-preview-row-${row.item.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border/70 bg-surface px-2.5 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      {row.skippedLocked ? (
                        <span
                          data-testid="backup-shift-skipped-locked-badge"
                          style={{
                            color: "var(--stamp-transit)",
                            borderColor:
                              "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                            backgroundColor:
                              "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        >
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>已跳過鎖定</span>
                        </span>
                      ) : null}
                      <span className="truncate font-medium text-foreground">
                        {row.item.title}
                      </span>
                    </div>

                    <div className="shrink-0 font-mono text-[11px] tabular-nums">
                      {row.changed ? (
                        <span>
                          <span className="text-muted-foreground line-through">
                            {row.previousStartTime}
                            {row.previousEndTime
                              ? `–${row.previousEndTime}`
                              : ""}
                          </span>{" "}
                          →{" "}
                          <strong className="text-foreground">
                            {row.nextStartTime}
                            {row.nextEndTime ? `–${row.nextEndTime}` : ""}
                          </strong>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          {row.previousStartTime ?? "彈性"}
                          {row.previousEndTime ? `–${row.previousEndTime}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isApplying}
            onClick={() => onOpenChange(false)}
            className="min-h-[44px]"
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={isApplying || !hasValidDelta}
            data-testid="backup-shift-confirm-btn"
            onClick={handleConfirm}
            className="min-h-[44px]"
          >
            {isApplying ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>
              {shiftFollowing && preview
                ? `確認改搭並順延（${preview.changedItems.length} 項）`
                : "僅切換備用班次"}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
