"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Clock, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { shiftTripDayScheduleAction } from "@/actions/itinerary";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { computeRippleScheduleShift } from "@/lib/schedule-shift";
import type { ItineraryItemRecord } from "@/services/itinerary";

interface RippleShiftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripVersion: number;
  dayNumber: number;
  dayId: string;
  dayItems: ItineraryItemRecord[];
  onShifted: (updatedItems: ItineraryItemRecord[], newTripVersion: number) => void;
}

const PRESET_DELTAS = [15, 30, 60] as const;

export function RippleShiftDialog({
  open,
  onOpenChange,
  tripId,
  tripVersion,
  dayNumber,
  dayId,
  dayItems,
  onShifted,
}: RippleShiftDialogProps) {
  const timedOrMainItems = useMemo(
    () =>
      [...dayItems]
        .filter(
          (it) =>
            it.status === "scheduled" &&
            !it.isPlanB &&
            (it.spanEndDayId === null || it.spanEndDayId === undefined),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [dayItems],
  );

  const [startItemId, setStartItemId] = useState<string>(
    () => timedOrMainItems.find((it) => !it.isTimeLocked)?.id ?? timedOrMainItems[0]?.id ?? "",
  );
  const [deltaMinutes, setDeltaMinutes] = useState<number>(30);
  const [isApplying, setIsApplying] = useState(false);

  const effectiveStartId = timedOrMainItems.some((it) => it.id === startItemId)
    ? startItemId
    : (timedOrMainItems[0]?.id ?? "");

  const preview = useMemo(
    () =>
      computeRippleScheduleShift(
        timedOrMainItems,
        effectiveStartId,
        deltaMinutes,
      ),
    [timedOrMainItems, effectiveStartId, deltaMinutes],
  );

  async function handleApply() {
    if (!effectiveStartId) {
      toast.error("請選擇起始順延的行程項目");
      return;
    }
    if (deltaMinutes === 0) {
      toast.error("調整分鐘數不可為 0");
      return;
    }

    setIsApplying(true);
    try {
      const expectedItemVersions: Record<string, number> = {};
      for (const item of timedOrMainItems) {
        expectedItemVersions[item.id] = item.version;
      }

      const result = await shiftTripDayScheduleAction(tripId, dayId, {
        startItemId: effectiveStartId,
        deltaMinutes,
        expectedTripVersion: tripVersion,
        expectedItemVersions,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        `Day ${dayNumber} 已順延 ${deltaMinutes > 0 ? `+${deltaMinutes}` : deltaMinutes} 分鐘`,
      );
      onShifted(result.data.items, result.data.trip.version);
      onOpenChange(false);
    } catch {
      toast.error("套用行程順延時發生異常，請稍後再試。");
    } finally {
      setIsApplying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ripple-shift-dialog"
        className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>DAY {String(dayNumber).padStart(2, "0")} 延誤順延時間軸</span>
          </DialogTitle>
          <DialogDescription>
            會自動跳過標記「時間鎖定」的班次與預約項目並繼續順延後續行程，並於 23:59 截停（絕不跨日回繞）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="shift-start-item">從哪一站開始順延</Label>
            <Select
              disabled={isApplying}
              value={effectiveStartId}
              onValueChange={setStartItemId}
            >
              <SelectTrigger id="shift-start-item">
                <SelectValue placeholder="選擇起始項目" />
              </SelectTrigger>
              <SelectContent>
                {timedOrMainItems.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.startTime ?? "彈性"} · {item.title}
                    {item.isTimeLocked ? "（已鎖定）" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="shift-delta-input">順延／提前分鐘數</Label>
            <div className="flex flex-wrap items-center gap-2">
              {PRESET_DELTAS.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  data-testid={`shift-preset-${preset}`}
                  variant={deltaMinutes === preset ? "default" : "outline"}
                  disabled={isApplying}
                  onClick={() => setDeltaMinutes(preset)}
                  className="font-mono tabular-nums"
                >
                  +{preset}m
                </Button>
              ))}
              <Input
                id="shift-delta-input"
                data-testid="shift-delta-input"
                type="number"
                min={-720}
                max={720}
                disabled={isApplying}
                value={String(deltaMinutes)}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) {
                    setDeltaMinutes(parsed);
                  }
                }}
                className="h-9 w-24 font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          {preview.cappedAtEndOfDay ? (
            <div
              data-testid="shift-capped-warning"
              style={{
                color: "var(--stamp-attraction)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
              }}
              className="flex items-start gap-2 rounded-sm border px-3 py-2 text-xs"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                部分行程順延後已觸及當日上限 23:59，系統已自動截停於 23:59（不會跨日回繞），請視需要調整。
              </span>
            </div>
          ) : null}

          {preview.overlaps.length > 0 ? (
            <div
              data-testid="shift-overlap-warning"
              className="space-y-1 rounded-sm border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>偵測到與鎖定／其他行程時間重疊：</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {preview.overlaps.map((ov, idx) => (
                  <li key={idx}>{ov.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Before / After Preview Table */}
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              PREVIEW · 前後時間對比預覽
            </p>
            <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-sm border border-border bg-card p-2.5">
              {preview.previews.map((row) => (
                <div
                  key={row.item.id}
                  data-testid={`shift-preview-row-${row.item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border/70 bg-surface px-2.5 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {row.skippedLocked ? (
                      <span
                        data-testid="shift-skipped-locked-badge"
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
                          {row.previousEndTime ? `–${row.previousEndTime}` : ""}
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
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isApplying}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            data-testid="shift-apply-btn"
            disabled={isApplying || preview.changedItems.length === 0}
            onClick={handleApply}
          >
            {isApplying ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>套用順延（{preview.changedItems.length} 項）</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
