"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeftRight, Copy, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { copyTripDayAction, swapTripDaysAction } from "@/actions/itinerary";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addDaysToIsoDate } from "@/lib/date";
import type { TripDayRecord } from "@/services/trips";

export type DayOpsMode = "swap" | "copy";

interface DayOpsDialogProps {
  open: boolean;
  mode: DayOpsMode;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripVersion: number;
  tripStartDate: string;
  days: TripDayRecord[];
  sourceDay: TripDayRecord | null;
  onCompleted: () => void;
}

export function DayOpsDialog({
  open,
  mode,
  onOpenChange,
  tripId,
  tripVersion,
  tripStartDate,
  days,
  sourceDay,
  onCompleted,
}: DayOpsDialogProps) {
  const candidateDays = days.filter((d) => d.id !== sourceDay?.id);
  const [targetDayId, setTargetDayId] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open && sourceDay) {
      const next = days.find((d) => d.id !== sourceDay.id);
      setTargetDayId(next?.id ?? "");
    }
  }, [open, sourceDay, days]);

  if (!sourceDay) {
    return null;
  }

  const isSwap = mode === "swap";
  const sourceLabel = `DAY ${String(sourceDay.dayNumber).padStart(2, "0")}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sourceDay || !targetDayId) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = isSwap
        ? await swapTripDaysAction(tripId, {
            sourceDayId: sourceDay.id,
            targetDayId,
            expectedTripVersion: tripVersion,
          })
        : await copyTripDayAction(tripId, {
            sourceDayId: sourceDay.id,
            targetDayId,
            expectedTripVersion: tripVersion,
          });

      if (!result.ok) {
        toast.error(result.message);
        if (result.code === "CONFLICT") {
          onOpenChange(false);
          onCompleted();
        }
        return;
      }

      const targetDay = days.find((d) => d.id === targetDayId);
      const targetLabel = targetDay
        ? `DAY ${String(targetDay.dayNumber).padStart(2, "0")}`
        : "目標日";

      if (isSwap) {
        toast.success(`已對調 ${sourceLabel} 與 ${targetLabel} 的單日行程`);
      } else {
        toast.success(`已將 ${sourceLabel} 單日行程附加複製至 ${targetLabel}`);
      }

      onOpenChange(false);
      onCompleted();
    } catch {
      toast.error(
        isSwap ? "整日對調時發生異常，請稍後再試。" : "複製單日行程時發生異常，請稍後再試。",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isSwap ? (
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isSwap
                ? `整日對調（${sourceLabel}）`
                : `複製 ${sourceLabel} 行程至…`}
            </span>
          </DialogTitle>
          <DialogDescription>
            {isSwap
              ? `將 ${sourceLabel} 與目標天的所有單日主行程及 Plan B 備案互換日期。`
              : `以非破壞性附加模式，將 ${sourceLabel} 的單日行程複製到目標天數末尾。`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="day-ops-target">
              {isSwap ? "選擇要對調的目標天數" : "選擇複製目標天數"}
            </Label>
            <Select
              disabled={isSubmitting || candidateDays.length === 0}
              value={targetDayId}
              onValueChange={setTargetDayId}
            >
              <SelectTrigger id="day-ops-target">
                <SelectValue placeholder="請選擇目標天數" />
              </SelectTrigger>
              <SelectContent>
                {candidateDays.map((day) => {
                  const dateStr = addDaysToIsoDate(
                    tripStartDate,
                    day.dayNumber - 1,
                  );
                  return (
                    <SelectItem key={day.id} value={day.id}>
                      DAY {String(day.dayNumber).padStart(2, "0")}（{dateStr}）
                      {day.title ? ` · ${day.title}` : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-start gap-2 rounded-sm border border-border bg-card px-3 py-2.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
            <span>
              跨日住宿／過夜航班橫幅將維持原日期不動，僅針對單日項目與當日 Plan B 備案進行
              {isSwap ? "對調" : "複製"}。
            </span>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !targetDayId}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{isSwap ? "確認整日對調" : "確認複製至目標日"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
