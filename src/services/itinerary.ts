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
  batchCreateItineraryItemsSchema,
  copyTripDaySchema,
  createItineraryItemSchema,
  moveItineraryItemSchema,
  reorderItineraryItemSchema,
  swapTripDaysSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
  type BatchCreateItineraryItemsInput,
  type CopyTripDayInput,
  type CreateItineraryItemInput,
  type MoveItineraryItemInput,
  type ParsedItineraryItemInput,
  type ReorderItineraryItemInput,
  type SwapTripDaysInput,
  type UpdateItineraryItemInput,
  type UpdateTripDayInput,
} from "@/lib/validations/itinerary";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";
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
  const now = new Date();
  for (let index = 0; index < orderedItems.length; index += 1) {
    const item = orderedItems[index]!;
    if (item.sortOrder !== index) {
      await tx
        .update(itineraryItems)
        .set({ sortOrder: index, updatedAt: now })
        .where(eq(itineraryItems.id, item.id));
    }
  }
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

export async function getTripItinerary(
  userId: string,
  tripId: string,
): Promise<TripItineraryData> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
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
): Promise<ItineraryItemRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input: ParsedItineraryItemInput = parseWithSchema(
    updateItineraryItemSchema,
    rawInput,
    "行程項目格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const existing = await getOwnedItemOrThrow(tx, tripId, itemId);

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

    const [updated] = await tx
      .update(itineraryItems)
      .set({
        tripDayId: input.tripDayId,
        spanEndDayId: input.spanEndDayId,
        status: input.status,
        bookingStatus: input.bookingStatus,
        isPlanB: input.isPlanB,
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
        updatedAt: new Date(),
      })
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!updated) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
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

    return {
      ...updated,
      sortOrder: nextSortOrder,
    };
  });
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
      await touchTripUpdatedAt(tx, tripId);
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

    if (input.targetTripDayId !== null) {
      await assertTripDayOwned(tx, tripId, input.targetTripDayId);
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

    await touchTripUpdatedAt(tx, tripId);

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
        updatedAt: now,
      })
      .where(and(eq(itineraryItems.id, planBItem.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    const [demotedItem] = await tx
      .update(itineraryItems)
      .set({
        isPlanB: true,
        sortOrder: planBItem.sortOrder,
        updatedAt: now,
      })
      .where(and(eq(itineraryItems.id, mainItem.id), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!promotedItem || !demotedItem) {
      throw new AppError("INTERNAL_ERROR", "互換 Plan B 項目失敗");
    }

    await touchTripUpdatedAt(tx, tripId);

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
    await assertTripDayOwned(tx, tripId, input.sourceDayId);
    await assertTripDayOwned(tx, tripId, input.targetDayId);

    const now = new Date();
    const swapped = await tx
      .update(itineraryItems)
      .set({
        tripDayId: sql`CASE WHEN ${itineraryItems.tripDayId} = ${input.sourceDayId} THEN ${input.targetDayId} ELSE ${input.sourceDayId} END`,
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

    await touchTripUpdatedAt(tx, tripId);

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
    await assertTripDayOwned(tx, tripId, input.sourceDayId);
    await assertTripDayOwned(tx, tripId, input.targetDayId);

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

    await touchTripUpdatedAt(tx, tripId);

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

    const remainingVotes = await tx
      .select({ id: itineraryItemVotes.id })
      .from(itineraryItemVotes)
      .where(eq(itineraryItemVotes.itemId, itemId));

    await touchTripUpdatedAt(tx, tripId);

    return {
      itemId,
      voted,
      voteCount: remainingVotes.length,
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

    return { items: createdItems };
  });
}
