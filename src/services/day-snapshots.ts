import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  tripDaySnapshots,
  tripDays,
  trips,
  user,
  type DaySnapshotItemData,
} from "@/db/schema";
import {
  computeDaySnapshotDiff,
  createDaySnapshotSchema,
  DAY_SNAPSHOT_MAX_RETENTION,
  type CreateDaySnapshotInput,
  type DaySnapshotDiffSummary,
} from "@/lib/day-snapshots";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";
import type { TripDayRecord } from "./trips";

export interface DaySnapshotDetail {
  id: string;
  tripId: string;
  dayKey: string;
  dayNumber: number;
  label: string | null;
  itemCount: number;
  snapshotData: DaySnapshotItemData[];
  diff: DaySnapshotDiffSummary;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
}

export interface RestoreDaySnapshotResult {
  restoredDayId: string;
  dayNumber: number;
  movedToPlanBItems: Array<{ id: string; title: string }>;
  restoredCount: number;
  recreatedCount: number;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

export async function resolveTripDayByKey(
  tx: DbExecutor,
  tripId: string,
  dayKey: string,
): Promise<TripDayRecord> {
  const condition = /^\d+$/.test(dayKey)
    ? and(eq(tripDays.tripId, tripId), eq(tripDays.dayNumber, Number(dayKey)))
    : and(eq(tripDays.tripId, tripId), eq(tripDays.id, dayKey));

  const [day] = await tx.select().from(tripDays).where(condition).limit(1);
  if (!day) {
    throw new AppError("NOT_FOUND", "找不到指定的行程天數");
  }
  return day;
}

function toSnapshotItemData(
  item: typeof itineraryItems.$inferSelect,
): DaySnapshotItemData {
  return {
    originalItemId: item.id,
    title: item.title,
    category: item.category,
    bookingStatus: item.bookingStatus,
    startTime: item.startTime,
    endTime: item.endTime,
    locationName: item.locationName,
    address: item.address,
    localName: item.localName,
    localAddress: item.localAddress,
    localPhone: item.localPhone,
    mapUrl: item.mapUrl,
    lat: item.lat,
    lng: item.lng,
    transitMeta: item.transitMeta,
    sortOrder: item.sortOrder,
    isTimeLocked: item.isTimeLocked,
    notes: item.notes,
  };
}

async function listDayMainScheduledItems(
  tx: DbExecutor,
  tripId: string,
  dayId: string,
): Promise<Array<typeof itineraryItems.$inferSelect>> {
  return tx
    .select()
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.tripId, tripId),
        eq(itineraryItems.tripDayId, dayId),
        eq(itineraryItems.status, "scheduled"),
        eq(itineraryItems.isPlanB, false),
        isNull(itineraryItems.spanEndDayId),
      ),
    )
    .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));
}

async function loadSnapshotsWithDiffs(
  tx: DbExecutor,
  tripId: string,
  day: TripDayRecord,
): Promise<DaySnapshotDetail[]> {
  const [snapshotRows, currentDayMainItems, allTripItems] = await Promise.all([
    tx
      .select({
        snapshot: tripDaySnapshots,
        createdByName: user.name,
      })
      .from(tripDaySnapshots)
      .innerJoin(user, eq(tripDaySnapshots.createdBy, user.id))
      .where(
        and(
          eq(tripDaySnapshots.tripId, tripId),
          eq(tripDaySnapshots.dayKey, day.id),
        ),
      )
      .orderBy(desc(tripDaySnapshots.createdAt), desc(tripDaySnapshots.id))
      .limit(DAY_SNAPSHOT_MAX_RETENTION),
    listDayMainScheduledItems(tx, tripId, day.id),
    tx
      .select({
        id: itineraryItems.id,
        title: itineraryItems.title,
        startTime: itineraryItems.startTime,
        endTime: itineraryItems.endTime,
        sortOrder: itineraryItems.sortOrder,
        isTimeLocked: itineraryItems.isTimeLocked,
        tripDayId: itineraryItems.tripDayId,
        isPlanB: itineraryItems.isPlanB,
      })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId)),
  ]);

  const existingTripItemsById = new Map(allTripItems.map((i) => [i.id, i]));

  return snapshotRows.map(({ snapshot, createdByName }) => ({
    id: snapshot.id,
    tripId: snapshot.tripId,
    dayKey: snapshot.dayKey,
    dayNumber: day.dayNumber,
    label: snapshot.label ?? null,
    itemCount: snapshot.snapshotData.length,
    snapshotData: snapshot.snapshotData,
    diff: computeDaySnapshotDiff({
      dayId: day.id,
      currentDayMainItems,
      snapshotItems: snapshot.snapshotData,
      existingTripItemsById,
    }),
    createdBy: snapshot.createdBy,
    createdByName,
    createdAt: snapshot.createdAt,
  }));
}

export async function listDaySnapshots(
  userId: string,
  tripId: string,
  dayKey: string,
): Promise<DaySnapshotDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();
  const day = await resolveTripDayByKey(db, tripId, dayKey);
  return loadSnapshotsWithDiffs(db, tripId, day);
}

export async function createDaySnapshot(
  userId: string,
  tripId: string,
  dayKey: string,
  rawInput: CreateDaySnapshotInput = {},
): Promise<DaySnapshotDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = createDaySnapshotSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "快照備註格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const day = await resolveTripDayByKey(tx, tripId, dayKey);
    const currentMainItems = await listDayMainScheduledItems(
      tx,
      tripId,
      day.id,
    );
    const snapshotData = currentMainItems.map(toSnapshotItemData);

    const [created] = await tx
      .insert(tripDaySnapshots)
      .values({
        tripId,
        dayKey: day.id,
        label: input.label ?? null,
        snapshotData,
        createdBy: userId,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立單日快照失敗");
    }

    // Enforce FIFO retention cap of 3 snapshots per (tripId, dayKey).
    const orderedIds = await tx
      .select({ id: tripDaySnapshots.id })
      .from(tripDaySnapshots)
      .where(
        and(
          eq(tripDaySnapshots.tripId, tripId),
          eq(tripDaySnapshots.dayKey, day.id),
        ),
      )
      .orderBy(desc(tripDaySnapshots.createdAt), desc(tripDaySnapshots.id));

    const overflowIds = orderedIds
      .slice(DAY_SNAPSHOT_MAX_RETENTION)
      .map((row) => row.id);
    if (overflowIds.length > 0) {
      await tx
        .delete(tripDaySnapshots)
        .where(inArray(tripDaySnapshots.id, overflowIds));
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "day.snapshot_created",
      entityType: "item",
      entitySummary: `建立 Day ${day.dayNumber} 行程快照${created.label ? `「${created.label}」` : ""}`,
    });

    const list = await loadSnapshotsWithDiffs(tx, tripId, day);
    const detail = list.find((s) => s.id === created.id);
    if (!detail) {
      throw new AppError("INTERNAL_ERROR", "讀取新建快照失敗");
    }
    return detail;
  });
}

export async function restoreDaySnapshot(
  userId: string,
  tripId: string,
  dayKey: string,
  snapshotId: string,
): Promise<RestoreDaySnapshotResult> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const day = await resolveTripDayByKey(tx, tripId, dayKey);

    const [snapshot] = await tx
      .select()
      .from(tripDaySnapshots)
      .where(
        and(
          eq(tripDaySnapshots.id, snapshotId),
          eq(tripDaySnapshots.tripId, tripId),
          eq(tripDaySnapshots.dayKey, day.id),
        ),
      )
      .limit(1);

    if (!snapshot) {
      throw new AppError("NOT_FOUND", "找不到指定的單日行程快照");
    }

    const currentMainItems = await listDayMainScheduledItems(
      tx,
      tripId,
      day.id,
    );

    const [maxPlanBSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${itineraryItems.sortOrder}), -1)::int`,
      })
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          eq(itineraryItems.tripDayId, day.id),
          eq(itineraryItems.status, "scheduled"),
          eq(itineraryItems.isPlanB, true),
          isNull(itineraryItems.spanEndDayId),
        ),
      );

    let nextPlanBSortOrder = (maxPlanBSortRow?.maxSort ?? -1) + 1;
    const snapshotOriginalIds = snapshot.snapshotData.map(
      (item) => item.originalItemId,
    );
    const snapshotIdSet = new Set(snapshotOriginalIds);
    const now = new Date();

    // ADR-6 Plan B protection: post-snapshot items are NEVER deleted.
    // Move them to this day's Plan B drawer so linked expenses, notes, comments, and arrival stamps stay intact.
    const movedToPlanBItems: Array<{ id: string; title: string }> = [];
    for (const currentItem of currentMainItems) {
      if (snapshotIdSet.has(currentItem.id)) {
        continue;
      }

      await tx
        .update(itineraryItems)
        .set({
          isPlanB: true,
          sortOrder: nextPlanBSortOrder,
          updatedAt: now,
        })
        .where(
          and(
            eq(itineraryItems.id, currentItem.id),
            eq(itineraryItems.tripId, tripId),
          ),
        );

      nextPlanBSortOrder += 1;
      movedToPlanBItems.push({
        id: currentItem.id,
        title: currentItem.title,
      });
    }

    const existingSnapshotRows =
      snapshotOriginalIds.length > 0
        ? await tx
            .select({ id: itineraryItems.id })
            .from(itineraryItems)
            .where(
              and(
                eq(itineraryItems.tripId, tripId),
                inArray(itineraryItems.id, snapshotOriginalIds),
              ),
            )
        : [];
    const existingIdSet = new Set(existingSnapshotRows.map((row) => row.id));

    let restoredCount = 0;
    let recreatedCount = 0;

    for (const snapItem of snapshot.snapshotData) {
      if (existingIdSet.has(snapItem.originalItemId)) {
        await tx
          .update(itineraryItems)
          .set({
            tripDayId: day.id,
            spanEndDayId: null,
            status: "scheduled",
            isPlanB: false,
            bookingStatus: snapItem.bookingStatus,
            isTimeLocked: snapItem.isTimeLocked,
            category: snapItem.category,
            title: snapItem.title,
            startTime: snapItem.startTime,
            endTime: snapItem.endTime,
            locationName: snapItem.locationName,
            address: snapItem.address,
            localName: snapItem.localName,
            localAddress: snapItem.localAddress,
            localPhone: snapItem.localPhone,
            mapUrl: snapItem.mapUrl,
            lat: snapItem.lat,
            lng: snapItem.lng,
            transitMeta: snapItem.transitMeta,
            sortOrder: snapItem.sortOrder,
            notes: snapItem.notes,
            updatedAt: now,
          })
          .where(
            and(
              eq(itineraryItems.id, snapItem.originalItemId),
              eq(itineraryItems.tripId, tripId),
            ),
          );
        restoredCount += 1;
      } else {
        await tx.insert(itineraryItems).values({
          tripId,
          tripDayId: day.id,
          spanEndDayId: null,
          status: "scheduled",
          bookingStatus: snapItem.bookingStatus,
          isPlanB: false,
          isTimeLocked: snapItem.isTimeLocked,
          category: snapItem.category,
          title: snapItem.title,
          startTime: snapItem.startTime,
          endTime: snapItem.endTime,
          locationName: snapItem.locationName,
          address: snapItem.address,
          localName: snapItem.localName,
          localAddress: snapItem.localAddress,
          localPhone: snapItem.localPhone,
          mapUrl: snapItem.mapUrl,
          lat: snapItem.lat,
          lng: snapItem.lng,
          transitMeta: snapItem.transitMeta,
          sortOrder: snapItem.sortOrder,
          notes: snapItem.notes,
        });
        recreatedCount += 1;
      }
    }

    await tx
      .update(trips)
      .set({
        version: sql`${trips.version} + 1`,
        updatedAt: now,
      })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "day.snapshot_restored",
      entityType: "item",
      entitySummary: `還原 Day ${day.dayNumber} 行程快照${movedToPlanBItems.length > 0 ? `（${movedToPlanBItems.length} 項新項目已保留於 Plan B）` : ""}`,
    });

    return {
      restoredDayId: day.id,
      dayNumber: day.dayNumber,
      movedToPlanBItems,
      restoredCount,
      recreatedCount,
    };
  });
}

export async function deleteDaySnapshot(
  userId: string,
  tripId: string,
  dayKey: string,
  snapshotId: string,
): Promise<{ deletedSnapshotId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const day = await resolveTripDayByKey(tx, tripId, dayKey);
    const deleted = await tx
      .delete(tripDaySnapshots)
      .where(
        and(
          eq(tripDaySnapshots.id, snapshotId),
          eq(tripDaySnapshots.tripId, tripId),
          eq(tripDaySnapshots.dayKey, day.id),
        ),
      )
      .returning({ id: tripDaySnapshots.id });

    if (deleted.length === 0) {
      throw new AppError("NOT_FOUND", "找不到指定的單日行程快照");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return { deletedSnapshotId: snapshotId };
  });
}
