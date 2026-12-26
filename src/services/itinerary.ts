import { createId } from "@paralleldrive/cuid2";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  itineraryItemVotes,
  tripDays,
  trips,
  type TripRole,
} from "@/db/schema";
import {
  computeRippleScheduleShift,
  type DayTimeOverlap,
} from "@/lib/schedule-shift";
import {
  batchCreateItineraryItemsSchema,
  copyTripDaySchema,
  createItineraryItemSchema,
  moveItineraryItemSchema,
  patchItineraryItemOpsSchema,
  reorderItineraryItemSchema,
  shiftTripDayScheduleSchema,
  swapTripDaysSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
  type BatchCreateItineraryItemsInput,
  type CopyTripDayInput,
  type CreateItineraryItemInput,
  type MoveItineraryItemInput,
  type ParsedItineraryItemInput,
  type ParsedUpdateItineraryItemInput,
  type PatchItineraryItemOpsInput,
  type ReorderItineraryItemInput,
  type ShiftTripDayScheduleInput,
  type SwapTripDaysInput,
  type UpdateItineraryItemInput,
  type UpdateTripDayInput,
} from "@/lib/validations/itinerary";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import {
  buildSanitizedNotificationContent,
  emitTripNotifications,
  loadNotificationContext,
  notifyPendingPushSafely,
  type NotificationDispatchOptions,
} from "./notifications";
import { requireTripRole } from "./permissions";
import type { PendingPushItem } from "./push";
import type { TripDayRecord, TripRecord } from "./trips";

export type ItineraryItemRecord = typeof itineraryItems.$inferSelect;

export type ItineraryItemWithVotes = ItineraryItemRecord & {
  voteCount: number;
  hasVoted: boolean;
};

export interface TripItineraryData {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemWithVotes[];
  role: TripRole;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

function parseWithSchema<T>(
  schema: {
    safeParse: (raw: unknown) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ message?: string }> } };
  },
  rawInput: unknown,
  fallbackMessage: string,
): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? fallbackMessage,
    );
  }
  return parsed.data;
}

async function assertTripDayOwned(
  tx: DbExecutor,
  tripId: string,
  tripDayId: string,
): Promise<TripDayRecord> {
  const [day] = await tx
    .select()
    .from(tripDays)
    .where(and(eq(tripDays.id, tripDayId), eq(tripDays.tripId, tripId)))
    .limit(1);

  if (!day) {
    throw new AppError("NOT_FOUND", "找不到指定的旅程天數");
  }

  return day;
}

async function validateSpanEndDay(
  tx: DbExecutor,
  tripId: string,
  startDay: TripDayRecord | null,
  spanEndDayId: string | null,
): Promise<TripDayRecord | null> {
  if (!spanEndDayId) {
    return null;
  }

  if (!startDay) {
    throw new AppError("VALIDATION_ERROR", "靈感清單項目不可設為跨日行程");
  }

  const endDay = await assertTripDayOwned(tx, tripId, spanEndDayId);
  if (endDay.dayNumber <= startDay.dayNumber) {
    throw new AppError("VALIDATION_ERROR", "跨日結束天數必須晚於開始天數");
  }

  return endDay;
}

async function getOwnedItemOrThrow(
  tx: DbExecutor,
  tripId: string,
  itemId: string,
): Promise<ItineraryItemRecord> {
  const [item] = await tx
    .select()
    .from(itineraryItems)
    .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
    .limit(1);

  if (!item) {
    throw new AppError("NOT_FOUND", "找不到指定的行程項目");
  }

  return item;
}

async function listContainerItems(
  tx: DbExecutor,
  tripId: string,
  tripDayId: string | null,
  isPlanB: boolean = false,
): Promise<ItineraryItemRecord[]> {
  if (tripDayId === null) {
    return tx
      .select()
      .from(itineraryItems)
      .where(and(eq(itineraryItems.tripId, tripId), isNull(itineraryItems.tripDayId)))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));
  }

  return tx
    .select()
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.tripId, tripId),
        eq(itineraryItems.tripDayId, tripDayId),
        eq(itineraryItems.isPlanB, isPlanB),
        isNull(itineraryItems.spanEndDayId),
      ),
    )
    .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));
}

async function persistContainerOrder(
  tx: DbExecutor,
  orderedItems: ItineraryItemRecord[],
): Promise<void> {
  const updates: Array<{ id: string; sortOrder: number }> = [];
  for (let index = 0; index < orderedItems.length; index += 1) {
    const item = orderedItems[index]!;
    if (item.sortOrder !== index) {
      updates.push({ id: item.id, sortOrder: index });
    }
  }

  if (updates.length === 0) {
    return;
  }

  const now = new Date();
  if (updates.length === 1) {
    const single = updates[0]!;
    await tx
      .update(itineraryItems)
      .set({ sortOrder: single.sortOrder, updatedAt: now })
      .where(eq(itineraryItems.id, single.id));
    return;
  }

  const caseClauses = updates.map(
    (u) => sql`WHEN ${itineraryItems.id} = ${u.id} THEN ${u.sortOrder}::int`,
  );
  const ids = updates.map((u) => u.id);

  await tx
    .update(itineraryItems)
    .set({
      sortOrder: sql`CASE ${sql.join(caseClauses, sql` `)} ELSE ${itineraryItems.sortOrder} END`,
      updatedAt: now,
    })
    .where(inArray(itineraryItems.id, ids));
}

function findChronologicalInsertIndex(
  siblings: ItineraryItemRecord[],
  startTime: string | null,
): number {
  if (!startTime) {
    return siblings.length;
  }

  const index = siblings.findIndex(
    (sibling) => sibling.startTime === null || sibling.startTime > startTime,
  );
  return index === -1 ? siblings.length : index;
}

async function touchTripUpdatedAt(tx: DbExecutor, tripId: string): Promise<void> {
  await tx
    .update(trips)
    .set({ updatedAt: new Date() })
    .where(eq(trips.id, tripId));
}

async function bumpTripVersionOrThrowConflict(
  tx: DbExecutor,
  tripId: string,
  expectedTripVersion?: number,
): Promise<TripRecord> {
  const whereCondition =
    expectedTripVersion !== undefined
      ? and(eq(trips.id, tripId), eq(trips.version, expectedTripVersion))
      : eq(trips.id, tripId);

  const [updated] = await tx
    .update(trips)
    .set({
      version: sql`${trips.version} + 1`,
      updatedAt: new Date(),
    })
    .where(whereCondition)
    .returning();

  if (updated) {
    return updated;
  }

  const [latest] = await tx
    .select()
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);

  if (!latest) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  throw new AppError(
    "CONFLICT",
    "另一位旅伴剛調整了旅程設定或行程順序，請先載入最新版或選擇覆蓋",
    { details: { latest } },
  );
}

export async function getTripItinerary(
  userId: string,
  tripId: string,
): Promise<TripItineraryData> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [[trip], days, items, votes] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber)),
    db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
    db
      .select({
        itemId: itineraryItemVotes.itemId,
        userId: itineraryItemVotes.userId,
      })
      .from(itineraryItemVotes)
      .where(eq(itineraryItemVotes.tripId, tripId)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const voteCountByItemId = new Map<string, number>();
  const votedItemIds = new Set<string>();

  for (const vote of votes) {
    voteCountByItemId.set(
      vote.itemId,
      (voteCountByItemId.get(vote.itemId) ?? 0) + 1,
    );
    if (vote.userId === userId) {
      votedItemIds.add(vote.itemId);
    }
  }

  return {
    trip,
    days,
    items: items.map((item) => ({
      ...item,
      voteCount: voteCountByItemId.get(item.id) ?? 0,
      hasVoted: votedItemIds.has(item.id),
    })),
    role: membership.role,
  };
}

export async function updateTripDay(
  userId: string,
  tripId: string,
  tripDayId: string,
  rawInput: UpdateTripDayInput,
): Promise<TripDayRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateTripDaySchema,
    rawInput,
    "當日資訊格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await assertTripDayOwned(tx, tripId, tripDayId);

    const [updatedDay] = await tx
      .update(tripDays)
      .set({
        title: input.title,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(tripDays.id, tripDayId), eq(tripDays.tripId, tripId)))
      .returning();

    if (!updatedDay) {
      throw new AppError("NOT_FOUND", "找不到指定的旅程天數");
    }

    await touchTripUpdatedAt(tx, tripId);
    return updatedDay;
  });
}

export async function createItineraryItem(
  userId: string,
  tripId: string,
  rawInput: CreateItineraryItemInput,
): Promise<ItineraryItemRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input: ParsedItineraryItemInput = parseWithSchema(
    createItineraryItemSchema,
    rawInput,
    "行程項目格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const startDay = input.tripDayId
      ? await assertTripDayOwned(tx, tripId, input.tripDayId)
      : null;

    await validateSpanEndDay(tx, tripId, startDay, input.spanEndDayId);

    const isSpanItem = input.spanEndDayId !== null;
    const siblings = isSpanItem
      ? []
      : await listContainerItems(tx, tripId, input.tripDayId, input.isPlanB);
    const insertIndex = isSpanItem
      ? 0
      : findChronologicalInsertIndex(siblings, input.startTime);

    const [created] = await tx
      .insert(itineraryItems)
      .values({
        tripId,
        tripDayId: input.tripDayId,
        spanEndDayId: input.spanEndDayId,
        status: input.status,
        bookingStatus: input.bookingStatus,
        isPlanB: input.isPlanB,
        isTimeLocked: input.isTimeLocked,
        category: input.category,
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        locationName: input.locationName,
        address: input.address,
        localName: input.localName,
        localAddress: input.localAddress,
        localPhone: input.localPhone,
        mapUrl: input.mapUrl,
        lat: input.lat,
        lng: input.lng,
        transitMeta: input.transitMeta,
        sortOrder: insertIndex,
        notes: input.notes,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立行程項目失敗");
    }

    if (!isSpanItem) {
      const reordered = [...siblings];
      reordered.splice(insertIndex, 0, created);
      await persistContainerOrder(tx, reordered);
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.created",
      entityType: "item",
      entitySummary: `新增行程項目「${created.title}」`,
    });

    return {
      ...created,
      sortOrder: insertIndex,
    };
  });
}

export async function updateItineraryItem(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: UpdateItineraryItemInput,
  options?: NotificationDispatchOptions,
): Promise<ItineraryItemRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input: ParsedUpdateItineraryItemInput = parseWithSchema(
    updateItineraryItemSchema,
    rawInput,
    "行程項目格式無效",
  );
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const result = await db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);

    if (
      input.expectedVersion !== undefined &&
      existing.version !== input.expectedVersion
    ) {
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了此行程項目，請先檢視最新版或選擇覆蓋",
        { details: { latest: existing } },
      );
    }

    const startDay = input.tripDayId
      ? await assertTripDayOwned(tx, tripId, input.tripDayId)
      : null;

    await validateSpanEndDay(tx, tripId, startDay, input.spanEndDayId);

    const wasSpanItem = existing.spanEndDayId !== null;
    const isNowSpanItem = input.spanEndDayId !== null;
    const isPartitionChanged =
      existing.tripDayId !== input.tripDayId ||
      existing.isPlanB !== input.isPlanB ||
      wasSpanItem !== isNowSpanItem;

    let nextSortOrder = isNowSpanItem ? 0 : existing.sortOrder;

    if (isPartitionChanged && !isNowSpanItem) {
      const targetSiblings = (
        await listContainerItems(tx, tripId, input.tripDayId, input.isPlanB)
      ).filter((item) => item.id !== existing.id);
      nextSortOrder = findChronologicalInsertIndex(
        targetSiblings,
        input.startTime,
      );
    }

    const updateWhere =
      input.expectedVersion !== undefined
        ? and(
            eq(itineraryItems.id, itemId),
            eq(itineraryItems.tripId, tripId),
            eq(itineraryItems.version, input.expectedVersion),
          )
        : and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId));

    const [updated] = await tx
      .update(itineraryItems)
      .set({
        tripDayId: input.tripDayId,
        spanEndDayId: input.spanEndDayId,
        status: input.status,
        bookingStatus: input.bookingStatus,
        isPlanB: input.isPlanB,
        isTimeLocked: input.isTimeLocked,
        category: input.category,
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        locationName: input.locationName,
        address: input.address,
        localName: input.localName,
        localAddress: input.localAddress,
        localPhone: input.localPhone,
        mapUrl: input.mapUrl,
        lat: input.lat,
        lng: input.lng,
        transitMeta: input.transitMeta,
        sortOrder: nextSortOrder,
        notes: input.notes,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: new Date(),
      })
      .where(updateWhere)
      .returning();

    if (!updated) {
      const [latest] = await tx
        .select()
        .from(itineraryItems)
        .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
        .limit(1);

      if (!latest) {
        throw new AppError("NOT_FOUND", "找不到指定的行程項目");
      }

      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了此行程項目，請先檢視最新版或選擇覆蓋",
        { details: { latest } },
      );
    }

    if (isPartitionChanged) {
      if (!wasSpanItem) {
        const oldSiblings = await listContainerItems(
          tx,
          tripId,
          existing.tripDayId,
          existing.isPlanB,
        );
        await persistContainerOrder(tx, oldSiblings);
      }

      if (!isNowSpanItem) {
        const newSiblings = (
          await listContainerItems(tx, tripId, input.tripDayId, input.isPlanB)
        ).filter((item) => item.id !== updated.id);
        newSiblings.splice(nextSortOrder, 0, updated);
        await persistContainerOrder(tx, newSiblings);
      }
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.updated",
      entityType: "item",
      entitySummary: `更新行程項目「${updated.title}」`,
    });

    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "itinerary_updated",
      tripId,
      tripTitle: ctx.tripTitle,
      actorName: ctx.actorName,
      itemTitle: updated.title,
      action: "updated",
      dayNumber: startDay?.dayNumber ?? null,
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    return {
      ...updated,
      sortOrder: nextSortOrder,
    };
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return result;
}

export async function deleteItineraryItem(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ deletedItemId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);

    await tx
      .delete(itineraryItems)
      .where(
        and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)),
      );

    if (existing.spanEndDayId === null) {
      const remaining = await listContainerItems(
        tx,
        tripId,
        existing.tripDayId,
        existing.isPlanB,
      );
      await persistContainerOrder(tx, remaining);
    }
    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.deleted",
      entityType: "item",
      entitySummary: `刪除行程項目「${existing.title}」`,
    });

    return { deletedItemId: itemId };
  });
}

export async function reorderItineraryItem(
  userId: string,
  tripId: string,
  rawInput: ReorderItineraryItemInput,
): Promise<ItineraryItemRecord[]> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    reorderItineraryItemSchema,
    rawInput,
    "排序參數無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await bumpTripVersionOrThrowConflict(tx, tripId, input.expectedTripVersion);

    const target = await getOwnedItemOrThrow(tx, tripId, input.itemId);
    if (target.spanEndDayId !== null) {
      throw new AppError("VALIDATION_ERROR", "跨日項目不可調整單日排序");
    }

    const siblings = await listContainerItems(
      tx,
      tripId,
      target.tripDayId,
      target.isPlanB,
    );

    const currentIndex = siblings.findIndex((item) => item.id === target.id);
    if (currentIndex === -1) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    const swapIndex =
      input.direction === "up" ? currentIndex - 1 : currentIndex + 1;

    if (swapIndex >= 0 && swapIndex < siblings.length) {
      const reordered = [...siblings];
      const currentItem = reordered[currentIndex]!;
      const swapItem = reordered[swapIndex]!;
      reordered[currentIndex] = swapItem;
      reordered[swapIndex] = currentItem;
      await persistContainerOrder(tx, reordered);
      await recordTripActivity(tx, {
        tripId,
        actorUserId: userId,
        actionType: "item.reordered",
        entityType: "item",
        entitySummary: `調整行程「${target.title}」排序`,
      });
    }

    return tx
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));
  });
}

export async function moveAndReorderItineraryItem(
  userId: string,
  tripId: string,
  rawInput: MoveItineraryItemInput,
): Promise<ItineraryItemRecord[]> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    moveItineraryItemSchema,
    rawInput,
    "拖拉排序參數無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await bumpTripVersionOrThrowConflict(tx, tripId, input.expectedTripVersion);

    const existing = await getOwnedItemOrThrow(tx, tripId, input.itemId);

    if (existing.spanEndDayId !== null) {
      throw new AppError(
        "VALIDATION_ERROR",
        "跨日住宿／航班項目不可透過拖拉移動天數或移入靈感清單",
      );
    }

    if (existing.isPlanB) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Plan B 備案請使用「轉正」或「與主行程互換」功能調整",
      );
    }

    let targetDayNumber: number | null = null;
    if (input.targetTripDayId !== null) {
      const targetDay = await assertTripDayOwned(tx, tripId, input.targetTripDayId);
      targetDayNumber = targetDay.dayNumber;
    }

    const sourceDayId = existing.tripDayId;
    const targetDayId = input.targetTripDayId;
    const targetStatus = targetDayId === null ? "wishlist" : "scheduled";

    if (sourceDayId === targetDayId) {
      const siblings = await listContainerItems(tx, tripId, sourceDayId, false);
      const remaining = siblings.filter((item) => item.id !== existing.id);
      const insertIndex = Math.max(
        0,
        Math.min(input.targetIndex, remaining.length),
      );
      remaining.splice(insertIndex, 0, existing);
      await persistContainerOrder(tx, remaining);
    } else {
      const [moved] = await tx
        .update(itineraryItems)
        .set({
          tripDayId: targetDayId,
          status: targetStatus,
          isPlanB: false,
          version: sql`${itineraryItems.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(eq(itineraryItems.id, existing.id), eq(itineraryItems.tripId, tripId)),
        )
        .returning();

      if (!moved) {
        throw new AppError("NOT_FOUND", "找不到指定的行程項目");
      }

      const sourceSiblings = await listContainerItems(
        tx,
        tripId,
        sourceDayId,
        false,
      );
      await persistContainerOrder(tx, sourceSiblings);

      const targetSiblings = (
        await listContainerItems(tx, tripId, targetDayId, false)
      ).filter((item) => item.id !== moved.id);
      const insertIndex = Math.max(
        0,
        Math.min(input.targetIndex, targetSiblings.length),
      );
      targetSiblings.splice(insertIndex, 0, moved);
      await persistContainerOrder(tx, targetSiblings);
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.moved",
      entityType: "item",
      entitySummary:
        targetDayNumber !== null
          ? `移動「${existing.title}」至 Day ${targetDayNumber}`
          : `將「${existing.title}」移回靈感清單`,
    });

    return tx
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));
  });
}

export async function promotePlanBItem(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ item: ItineraryItemRecord }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);
    if (
      existing.status !== "scheduled" ||
      !existing.tripDayId ||
      !existing.isPlanB ||
      existing.spanEndDayId !== null
    ) {
      throw new AppError("VALIDATION_ERROR", "僅可將當日 Plan B 備案轉正為主行程");
    }

    const mainSiblings = await listContainerItems(
      tx,
      tripId,
      existing.tripDayId,
      false,
    );
    const nextSortOrder = mainSiblings.length;

    const [promoted] = await tx
      .update(itineraryItems)
      .set({
        isPlanB: false,
        sortOrder: nextSortOrder,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(itineraryItems.id, existing.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!promoted) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    const remainingPlanB = await listContainerItems(
      tx,
      tripId,
      existing.tripDayId,
      true,
    );
    await persistContainerOrder(tx, remainingPlanB);
    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.plan_b_promoted",
      entityType: "item",
      entitySummary: `將 Plan B 備案「${promoted.title}」轉正為主行程`,
    });

    return { item: promoted };
  });
}

export async function demoteToPlanBItem(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ item: ItineraryItemRecord }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);
    if (
      existing.status !== "scheduled" ||
      !existing.tripDayId ||
      existing.isPlanB ||
      existing.spanEndDayId !== null
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "僅可將單日主行程項目移入當日 Plan B 備案池",
      );
    }

    const planBSiblings = await listContainerItems(
      tx,
      tripId,
      existing.tripDayId,
      true,
    );
    const nextSortOrder = planBSiblings.length;

    const [demoted] = await tx
      .update(itineraryItems)
      .set({
        isPlanB: true,
        sortOrder: nextSortOrder,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(itineraryItems.id, existing.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!demoted) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    const remainingMain = await listContainerItems(
      tx,
      tripId,
      existing.tripDayId,
      false,
    );
    await persistContainerOrder(tx, remainingMain);
    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.plan_b_demoted",
      entityType: "item",
      entitySummary: `將「${demoted.title}」移入 Plan B 備案`,
    });

    return { item: demoted };
  });
}

export async function swapWithPlanBItem(
  userId: string,
  tripId: string,
  planBItemId: string,
  mainItemId: string,
): Promise<{
  promotedItem: ItineraryItemRecord;
  demotedItem: ItineraryItemRecord;
}> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const planBItem = await getOwnedItemOrThrow(tx, tripId, planBItemId);
    const mainItem = await getOwnedItemOrThrow(tx, tripId, mainItemId);

    if (planBItem.id === mainItem.id) {
      throw new AppError("VALIDATION_ERROR", "不可與同一個行程項目互換");
    }

    if (
      planBItem.status !== "scheduled" ||
      !planBItem.tripDayId ||
      !planBItem.isPlanB ||
      planBItem.spanEndDayId !== null
    ) {
      throw new AppError("VALIDATION_ERROR", "來源項目必須為當日 Plan B 備案");
    }

    if (
      mainItem.status !== "scheduled" ||
      !mainItem.tripDayId ||
      mainItem.isPlanB ||
      mainItem.spanEndDayId !== null
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "目標項目必須為同日主時間軸上的單日行程（跨日項目不可互換）",
      );
    }

    if (planBItem.tripDayId !== mainItem.tripDayId) {
      throw new AppError("VALIDATION_ERROR", "僅可與同一天的行程項目進行互換");
    }

    const now = new Date();

    const [promotedItem] = await tx
      .update(itineraryItems)
      .set({
        isPlanB: false,
        sortOrder: mainItem.sortOrder,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(itineraryItems.id, planBItem.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    const [demotedItem] = await tx
      .update(itineraryItems)
      .set({
        isPlanB: true,
        sortOrder: planBItem.sortOrder,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(itineraryItems.id, mainItem.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!promotedItem || !demotedItem) {
      throw new AppError("INTERNAL_ERROR", "互換 Plan B 項目失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.plan_b_swapped",
      entityType: "item",
      entitySummary: `互換主行程「${mainItem.title}」與備案「${planBItem.title}」`,
    });

    return { promotedItem, demotedItem };
  });
}

export async function swapTripDays(
  userId: string,
  tripId: string,
  rawInput: SwapTripDaysInput,
): Promise<{ sourceDayId: string; targetDayId: string; movedCount: number }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    swapTripDaysSchema,
    rawInput,
    "整日對調參數無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await bumpTripVersionOrThrowConflict(tx, tripId, input.expectedTripVersion);

    const sourceDay = await assertTripDayOwned(tx, tripId, input.sourceDayId);
    const targetDay = await assertTripDayOwned(tx, tripId, input.targetDayId);

    const now = new Date();
    const swapped = await tx
      .update(itineraryItems)
      .set({
        tripDayId: sql`CASE WHEN ${itineraryItems.tripDayId} = ${input.sourceDayId} THEN ${input.targetDayId} ELSE ${input.sourceDayId} END`,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          eq(itineraryItems.status, "scheduled"),
          isNull(itineraryItems.spanEndDayId),
          inArray(itineraryItems.tripDayId, [
            input.sourceDayId,
            input.targetDayId,
          ]),
        ),
      )
      .returning({ id: itineraryItems.id });

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "days.swapped",
      entityType: "trip",
      entitySummary: `整日對調 Day ${sourceDay.dayNumber} 與 Day ${targetDay.dayNumber}`,
    });

    return {
      sourceDayId: input.sourceDayId,
      targetDayId: input.targetDayId,
      movedCount: swapped.length,
    };
  });
}

export async function copyTripDay(
  userId: string,
  tripId: string,
  rawInput: CopyTripDayInput,
): Promise<{
  sourceDayId: string;
  targetDayId: string;
  copiedItems: ItineraryItemRecord[];
}> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    copyTripDaySchema,
    rawInput,
    "單日複製參數無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await bumpTripVersionOrThrowConflict(tx, tripId, input.expectedTripVersion);

    const sourceDay = await assertTripDayOwned(tx, tripId, input.sourceDayId);
    const targetDay = await assertTripDayOwned(tx, tripId, input.targetDayId);

    const sourceSingleDayItems = await tx
      .select()
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          eq(itineraryItems.status, "scheduled"),
          eq(itineraryItems.tripDayId, input.sourceDayId),
          isNull(itineraryItems.spanEndDayId),
        ),
      )
      .orderBy(
        asc(itineraryItems.isPlanB),
        asc(itineraryItems.sortOrder),
        asc(itineraryItems.createdAt),
      );

    if (sourceSingleDayItems.length === 0) {
      return {
        sourceDayId: input.sourceDayId,
        targetDayId: input.targetDayId,
        copiedItems: [],
      };
    }

    const [targetMainItems, targetPlanBItems] = await Promise.all([
      listContainerItems(tx, tripId, input.targetDayId, false),
      listContainerItems(tx, tripId, input.targetDayId, true),
    ]);

    let nextMainSortOrder = targetMainItems.length;
    let nextPlanBSortOrder = targetPlanBItems.length;

    const valuesToInsert = sourceSingleDayItems.map((item) => {
      const sortOrder = item.isPlanB ? nextPlanBSortOrder++ : nextMainSortOrder++;
      return {
        id: createId(),
        tripId,
        tripDayId: input.targetDayId,
        spanEndDayId: null,
        status: "scheduled" as const,
        bookingStatus: item.bookingStatus,
        isPlanB: item.isPlanB,
        category: item.category,
        title: item.title,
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
        sortOrder,
        notes: item.notes,
      };
    });

    const copiedItems = await tx
      .insert(itineraryItems)
      .values(valuesToInsert)
      .returning();

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "days.copied",
      entityType: "trip",
      entitySummary: `複製 Day ${sourceDay.dayNumber} 共 ${copiedItems.length} 筆行程至 Day ${targetDay.dayNumber}`,
    });

    return {
      sourceDayId: input.sourceDayId,
      targetDayId: input.targetDayId,
      copiedItems,
    };
  });
}

export async function toggleWishlistVote(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ itemId: string; voted: boolean; voteCount: number }> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const item = await getOwnedItemOrThrow(tx, tripId, itemId);

    if (item.status !== "wishlist") {
      throw new AppError(
        "VALIDATION_ERROR",
        "僅可對靈感清單內的項目進行投票",
      );
    }

    const [existingVote] = await tx
      .select({ id: itineraryItemVotes.id })
      .from(itineraryItemVotes)
      .where(
        and(
          eq(itineraryItemVotes.itemId, itemId),
          eq(itineraryItemVotes.userId, userId),
        ),
      )
      .limit(1);

    let voted = false;
    if (existingVote) {
      await tx
        .delete(itineraryItemVotes)
        .where(eq(itineraryItemVotes.id, existingVote.id));
      voted = false;
    } else {
      await tx.insert(itineraryItemVotes).values({
        tripId,
        itemId,
        userId,
      });
      voted = true;
    }

    const [voteCountRow] = await tx
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(itineraryItemVotes)
      .where(eq(itineraryItemVotes.itemId, itemId));

    await touchTripUpdatedAt(tx, tripId);

    return {
      itemId,
      voted,
      voteCount: voteCountRow?.count ?? 0,
    };
  });
}

export async function batchCreateItineraryItems(
  userId: string,
  tripId: string,
  rawInput: BatchCreateItineraryItemsInput,
): Promise<{ items: ItineraryItemRecord[] }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    batchCreateItineraryItemsSchema,
    rawInput,
    "批次匯入行程格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await assertTripDayOwned(tx, tripId, input.tripDayId);
    const existingMain = await listContainerItems(
      tx,
      tripId,
      input.tripDayId,
      false,
    );
    let nextSortOrder = existingMain.length;

    const valuesToInsert = input.items.map((item) => ({
      id: createId(),
      tripId,
      tripDayId: input.tripDayId,
      spanEndDayId: null,
      status: "scheduled" as const,
      bookingStatus: "unbooked" as const,
      isPlanB: false,
      category: item.category,
      title: item.title,
      startTime: item.startTime,
      endTime: item.endTime,
      locationName: item.locationName,
      address: item.address,
      localName: null,
      localAddress: null,
      localPhone: null,
      mapUrl: item.mapUrl,
      lat: item.lat,
      lng: item.lng,
      transitMeta: null,
      sortOrder: nextSortOrder++,
      notes: item.notes,
    }));

    const createdItems = await tx
      .insert(itineraryItems)
      .values(valuesToInsert)
      .returning();

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.batch_created",
      entityType: "item",
      entitySummary: `批次匯入 ${createdItems.length} 筆行程項目`,
    });

    return { items: createdItems };
  });
}

export async function updateItineraryItemOnTripOps(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: PatchItineraryItemOpsInput,
): Promise<ItineraryItemRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    patchItineraryItemOpsSchema,
    rawInput,
    "現場操作參數格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);

    if (
      input.expectedVersion !== undefined &&
      existing.version !== input.expectedVersion
    ) {
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了此行程項目，請重新整理後再試",
        { details: { latest: existing } },
      );
    }

    const now = new Date();
    let nextArrivedAt = existing.arrivedAt;
    if (input.arrivedAt !== undefined) {
      nextArrivedAt = input.arrivedAt ? new Date(input.arrivedAt) : null;
    } else if (input.arrived !== undefined) {
      nextArrivedAt = input.arrived ? now : null;
    }

    const nextIsTimeLocked =
      input.isTimeLocked !== undefined
        ? input.isTimeLocked
        : existing.isTimeLocked;

    const whereClause =
      input.expectedVersion !== undefined
        ? and(
            eq(itineraryItems.id, itemId),
            eq(itineraryItems.tripId, tripId),
            eq(itineraryItems.version, input.expectedVersion),
          )
        : and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId));

    const [updated] = await tx
      .update(itineraryItems)
      .set({
        isTimeLocked: nextIsTimeLocked,
        arrivedAt: nextArrivedAt,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: now,
      })
      .where(whereClause)
      .returning();

    if (!updated) {
      const [latest] = await tx
        .select()
        .from(itineraryItems)
        .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
        .limit(1);
      if (!latest) {
        throw new AppError("NOT_FOUND", "找不到指定的行程項目");
      }
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了此行程項目，請重新整理後再試",
        { details: { latest } },
      );
    }

    await touchTripUpdatedAt(tx, tripId);

    const summaries: string[] = [];
    if (
      input.arrived !== undefined ||
      input.arrivedAt !== undefined
    ) {
      summaries.push(
        nextArrivedAt
          ? `為「${updated.title}」蓋上到達打卡印章`
          : `取消「${updated.title}」的到達打卡印章`,
      );
    }
    if (input.isTimeLocked !== undefined) {
      summaries.push(
        nextIsTimeLocked
          ? `鎖定「${updated.title}」時段（順延時跳過）`
          : `解除「${updated.title}」時段鎖定`,
      );
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType:
        input.arrived !== undefined || input.arrivedAt !== undefined
          ? "item.arrived_updated"
          : "item.time_lock_updated",
      entityType: "item",
      entitySummary: summaries.join("；") || `更新「${updated.title}」現場狀態`,
    });

    return updated;
  });
}

export interface ShiftTripDayScheduleResult {
  trip: TripRecord;
  day: TripDayRecord;
  items: ItineraryItemRecord[];
  updatedItems: ItineraryItemRecord[];
  skippedLockedIds: string[];
  cappedItemIds: string[];
  cappedAtEndOfDay: boolean;
  overlaps: DayTimeOverlap[];
}

export interface ShiftTripDayScheduleInTxParams {
  userId: string;
  tripId: string;
  dayIdOrNumber: string | number;
  startItemId: string;
  deltaMinutes: number;
  expectedTripVersion?: number;
  expectedItemVersions?: Record<string, number>;
  activityActionType?: string;
  activitySummaryOverride?: string;
}

/**
 * Reusable ADR-3 Ripple Schedule Shift executor designed to run inside an
 * existing Drizzle transaction (e.g. direct day shift or atomic transit backup shift).
 */
export async function shiftTripDayScheduleInTx(
  tx: DbExecutor,
  params: ShiftTripDayScheduleInTxParams,
): Promise<ShiftTripDayScheduleResult> {
  const { tripId, dayIdOrNumber } = params;
  const [trip] = await tx
    .select()
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  if (
    params.expectedTripVersion !== undefined &&
    trip.version !== params.expectedTripVersion
  ) {
    throw new AppError(
      "CONFLICT",
      "另一位旅伴剛更新了旅程或行程時間，請先檢視最新版後再重新順延",
      { details: { latestTrip: trip } },
    );
  }

  const dayQueryCondition =
    typeof dayIdOrNumber === "number" || /^\d+$/.test(String(dayIdOrNumber))
      ? and(
          eq(tripDays.tripId, tripId),
          eq(tripDays.dayNumber, Number(dayIdOrNumber)),
        )
      : and(
          eq(tripDays.tripId, tripId),
          eq(tripDays.id, String(dayIdOrNumber)),
        );

  const [day] = await tx
    .select()
    .from(tripDays)
    .where(dayQueryCondition)
    .limit(1);

  if (!day) {
    throw new AppError("NOT_FOUND", "找不到指定的旅程天數");
  }

  const dayItems = await listContainerItems(tx, tripId, day.id, false);
  const startItemExists = dayItems.some((it) => it.id === params.startItemId);
  if (!startItemExists) {
    throw new AppError("NOT_FOUND", "找不到指定的起始順延行程項目");
  }

  if (params.expectedItemVersions) {
    const versionById = new Map(dayItems.map((it) => [it.id, it.version]));
    for (const [id, expectedVer] of Object.entries(
      params.expectedItemVersions,
    )) {
      const currentVer = versionById.get(id);
      if (currentVer === undefined || currentVer !== expectedVer) {
        throw new AppError(
          "CONFLICT",
          "當日部分行程剛被其他旅伴修改，請重新預覽順延時間表",
          { details: { latestItems: dayItems } },
        );
      }
    }
  }

  const shiftResult = computeRippleScheduleShift(
    dayItems,
    params.startItemId,
    params.deltaMinutes,
  );

  const now = new Date();
  const updatedItems: ItineraryItemRecord[] = [];

  for (const changed of shiftResult.changedItems) {
    const [updated] = await tx
      .update(itineraryItems)
      .set({
        startTime: changed.startTime,
        endTime: changed.endTime,
        version: sql`${itineraryItems.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(itineraryItems.id, changed.id),
          eq(itineraryItems.tripId, tripId),
          eq(itineraryItems.version, changed.version),
        ),
      )
      .returning();

    if (!updated) {
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛修改了行程時間，本次順延已安全取消",
      );
    }
    updatedItems.push(updated);
  }

  const [updatedTrip] = await tx
    .update(trips)
    .set({
      version: sql`${trips.version} + 1`,
      updatedAt: now,
    })
    .where(
      params.expectedTripVersion !== undefined
        ? and(
            eq(trips.id, tripId),
            eq(trips.version, params.expectedTripVersion),
          )
        : eq(trips.id, tripId),
    )
    .returning();

  if (!updatedTrip) {
    throw new AppError(
      "CONFLICT",
      "旅程版本已更新，本次順延已安全取消",
    );
  }

  const signLabel =
    params.deltaMinutes > 0
      ? `+${params.deltaMinutes}`
      : `${params.deltaMinutes}`;
  await recordTripActivity(tx, {
    tripId,
    actorUserId: params.userId,
    actionType: params.activityActionType ?? "day.shifted",
    entityType: "item",
    entitySummary:
      params.activitySummaryOverride ??
      `Day ${day.dayNumber} 行程順延 ${signLabel} 分鐘（更新 ${updatedItems.length} 項，跳過鎖定 ${shiftResult.skippedLockedIds.length} 項）`,
  });

  const finalDayItems = await listContainerItems(tx, tripId, day.id, false);

  return {
    trip: updatedTrip,
    day,
    items: finalDayItems,
    updatedItems,
    skippedLockedIds: shiftResult.skippedLockedIds,
    cappedItemIds: shiftResult.cappedItemIds,
    cappedAtEndOfDay: shiftResult.cappedAtEndOfDay,
    overlaps: shiftResult.overlaps,
  };
}

export async function shiftTripDaySchedule(
  userId: string,
  tripId: string,
  dayIdOrNumber: string | number,
  rawInput: ShiftTripDayScheduleInput,
  options?: NotificationDispatchOptions,
): Promise<ShiftTripDayScheduleResult> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    shiftTripDayScheduleSchema,
    rawInput,
    "行程順延參數格式無效",
  );
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const result = await db.transaction(async (tx) => {
    const shifted = await shiftTripDayScheduleInTx(tx, {
      userId,
      tripId,
      dayIdOrNumber,
      startItemId: input.startItemId,
      deltaMinutes: input.deltaMinutes,
      expectedTripVersion: input.expectedTripVersion,
      expectedItemVersions: input.expectedItemVersions,
    });

    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "itinerary_updated",
      tripId,
      tripTitle: shifted.trip.title ?? ctx.tripTitle,
      actorName: ctx.actorName,
      action: "shifted",
      dayNumber: shifted.day.dayNumber,
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    return shifted;
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return result;
}
