import { z } from "zod";
import type { DaySnapshotItemData } from "@/db/schema";

export const DAY_SNAPSHOT_MAX_RETENTION = 3;

export const createDaySnapshotSchema = z.object({
  label: z
    .string()
    .trim()
    .max(120, "快照備註不可超過 120 個字元")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type CreateDaySnapshotInput = z.input<typeof createDaySnapshotSchema>;

export interface SnapshotDiffMoveToPlanBItem {
  id: string;
  title: string;
  startTime: string | null;
}

export interface SnapshotDiffRestoreItem {
  originalItemId: string;
  title: string;
  startTime: string | null;
  sortOrder: number;
  willChangeSchedule: boolean;
}

export interface SnapshotDiffRecreateItem {
  originalItemId: string;
  title: string;
  startTime: string | null;
}

export interface DaySnapshotDiffSummary {
  itemsToMoveToPlanB: SnapshotDiffMoveToPlanBItem[];
  itemsToRestore: SnapshotDiffRestoreItem[];
  itemsToRecreate: SnapshotDiffRecreateItem[];
}

export interface CurrentDayScheduleItemLike {
  id: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  sortOrder: number;
  isTimeLocked: boolean;
  tripDayId: string | null;
  isPlanB: boolean;
}

/**
 * Pure diff preview comparing the live day schedule against a saved snapshot.
 */
export function computeDaySnapshotDiff(params: {
  dayId: string;
  currentDayMainItems: CurrentDayScheduleItemLike[];
  snapshotItems: DaySnapshotItemData[];
  existingTripItemsById: Map<string, CurrentDayScheduleItemLike>;
}): DaySnapshotDiffSummary {
  const { dayId, currentDayMainItems, snapshotItems, existingTripItemsById } =
    params;

  const snapshotIdSet = new Set(snapshotItems.map((s) => s.originalItemId));

  const itemsToMoveToPlanB: SnapshotDiffMoveToPlanBItem[] = currentDayMainItems
    .filter((item) => !snapshotIdSet.has(item.id))
    .map((item) => ({
      id: item.id,
      title: item.title,
      startTime: item.startTime,
    }));

  const itemsToRestore: SnapshotDiffRestoreItem[] = [];
  const itemsToRecreate: SnapshotDiffRecreateItem[] = [];

  for (const snapItem of snapshotItems) {
    const existing = existingTripItemsById.get(snapItem.originalItemId);
    if (!existing) {
      itemsToRecreate.push({
        originalItemId: snapItem.originalItemId,
        title: snapItem.title,
        startTime: snapItem.startTime,
      });
      continue;
    }

    const willChangeSchedule =
      existing.tripDayId !== dayId ||
      existing.isPlanB ||
      existing.startTime !== snapItem.startTime ||
      existing.endTime !== snapItem.endTime ||
      existing.sortOrder !== snapItem.sortOrder ||
      existing.isTimeLocked !== snapItem.isTimeLocked ||
      existing.title !== snapItem.title;

    itemsToRestore.push({
      originalItemId: snapItem.originalItemId,
      title: snapItem.title,
      startTime: snapItem.startTime,
      sortOrder: snapItem.sortOrder,
      willChangeSchedule,
    });
  }

  return {
    itemsToMoveToPlanB,
    itemsToRestore,
    itemsToRecreate,
  };
}
