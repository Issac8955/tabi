import {
  detectDayTimeOverlaps,
  type AnalyzableItineraryItem,
  type DayTimeOverlap,
} from "@/lib/itinerary-analysis";

export type { DayTimeOverlap };

export interface ShiftableItineraryItem extends AnalyzableItineraryItem {
  isTimeLocked?: boolean;
}

export interface ShiftedItemPreview<T extends ShiftableItineraryItem> {
  item: T;
  previousStartTime: string | null;
  previousEndTime: string | null;
  nextStartTime: string | null;
  nextEndTime: string | null;
  changed: boolean;
  skippedLocked: boolean;
  cappedAtEndOfDay: boolean;
}

export interface RippleScheduleShiftResult<T extends ShiftableItineraryItem> {
  items: T[];
  previews: Array<ShiftedItemPreview<T>>;
  changedItems: T[];
  skippedLockedIds: string[];
  cappedItemIds: string[];
  cappedAtEndOfDay: boolean;
  overlaps: DayTimeOverlap[];
}

const MAX_MINUTES_IN_DAY = 23 * 60 + 59; // 1439 ("23:59")

export function parseHhMmToMinutes(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToHhMm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(MAX_MINUTES_IN_DAY, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Pure ADR-3 Ripple Schedule Shift calculator:
 * - Shifts active single-day main items from `startItemId` onward by `deltaMinutes`.
 * - Skips `isTimeLocked === true` items without modifying their times, continuing to subsequent unlocked items.
 * - Caps times strictly at `23:59` (never wrapping into `00:xx` across midnight).
 * - Computes resulting time-overlap warnings (including overlaps with skipped locked items).
 */
export function computeRippleScheduleShift<T extends ShiftableItineraryItem>(
  dayItems: readonly T[],
  startItemId: string,
  deltaMinutes: number,
): RippleScheduleShiftResult<T> {
  const sorted = [...dayItems]
    .filter(
      (item) =>
        item.status === "scheduled" &&
        !item.isPlanB &&
        (item.spanEndDayId === null || item.spanEndDayId === undefined),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const startIndex = sorted.findIndex((item) => item.id === startItemId);
  if (startIndex === -1 || deltaMinutes === 0) {
    const overlapAnalysis = detectDayTimeOverlaps(sorted);
    return {
      items: sorted,
      previews: sorted.map((item) => ({
        item,
        previousStartTime: item.startTime,
        previousEndTime: item.endTime,
        nextStartTime: item.startTime,
        nextEndTime: item.endTime,
        changed: false,
        skippedLocked: false,
        cappedAtEndOfDay: false,
      })),
      changedItems: [],
      skippedLockedIds: [],
      cappedItemIds: [],
      cappedAtEndOfDay: false,
      overlaps: overlapAnalysis.overlaps,
    };
  }

  const skippedLockedIds: string[] = [];
  const cappedItemIds: string[] = [];
  const changedItems: T[] = [];
  const previews: Array<ShiftedItemPreview<T>> = [];
  const shiftedItems: T[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i]!;
    if (i < startIndex) {
      shiftedItems.push(item);
      previews.push({
        item,
        previousStartTime: item.startTime,
        previousEndTime: item.endTime,
        nextStartTime: item.startTime,
        nextEndTime: item.endTime,
        changed: false,
        skippedLocked: false,
        cappedAtEndOfDay: false,
      });
      continue;
    }

    if (item.isTimeLocked) {
      skippedLockedIds.push(item.id);
      shiftedItems.push(item);
      previews.push({
        item,
        previousStartTime: item.startTime,
        previousEndTime: item.endTime,
        nextStartTime: item.startTime,
        nextEndTime: item.endTime,
        changed: false,
        skippedLocked: true,
        cappedAtEndOfDay: false,
      });
      continue;
    }

    const prevStartMin = parseHhMmToMinutes(item.startTime);
    const prevEndMin = parseHhMmToMinutes(item.endTime);

    if (prevStartMin === null) {
      // Untimed items keep null times unchanged.
      shiftedItems.push(item);
      previews.push({
        item,
        previousStartTime: item.startTime,
        previousEndTime: item.endTime,
        nextStartTime: item.startTime,
        nextEndTime: item.endTime,
        changed: false,
        skippedLocked: false,
        cappedAtEndOfDay: false,
      });
      continue;
    }

    const rawNextStart = prevStartMin + deltaMinutes;
    const clampedStart = Math.max(0, Math.min(MAX_MINUTES_IN_DAY, rawNextStart));
    let cappedHere = rawNextStart > MAX_MINUTES_IN_DAY;

    let nextEndTime: string | null = item.endTime;
    if (prevEndMin !== null) {
      const rawNextEnd = prevEndMin + deltaMinutes;
      if (rawNextEnd > MAX_MINUTES_IN_DAY) {
        cappedHere = true;
      }
      const clampedEnd = Math.max(
        clampedStart,
        Math.min(MAX_MINUTES_IN_DAY, rawNextEnd),
      );
      nextEndTime = formatMinutesToHhMm(clampedEnd);
    }

    const nextStartTime = formatMinutesToHhMm(clampedStart);
    const changed =
      nextStartTime !== item.startTime || nextEndTime !== item.endTime;

    if (cappedHere) {
      cappedItemIds.push(item.id);
    }

    const updatedItem: T = changed
      ? {
          ...item,
          startTime: nextStartTime,
          endTime: nextEndTime,
        }
      : item;

    if (changed) {
      changedItems.push(updatedItem);
    }

    shiftedItems.push(updatedItem);
    previews.push({
      item: updatedItem,
      previousStartTime: item.startTime,
      previousEndTime: item.endTime,
      nextStartTime,
      nextEndTime,
      changed,
      skippedLocked: false,
      cappedAtEndOfDay: cappedHere,
    });
  }

  const overlapAnalysis = detectDayTimeOverlaps(shiftedItems);

  return {
    items: shiftedItems,
    previews,
    changedItems,
    skippedLockedIds,
    cappedItemIds,
    cappedAtEndOfDay: cappedItemIds.length > 0,
    overlaps: overlapAnalysis.overlaps,
  };
}
