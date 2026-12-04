import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  itineraryItemVotes,
  tripDays,
  trips,
  type TripRole,
} from "@/db/schema";
import {
  createItineraryItemSchema,
  moveItineraryItemSchema,
  reorderItineraryItemSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
  type CreateItineraryItemInput,
  type MoveItineraryItemInput,
  type ParsedItineraryItemInput,
  type ReorderItineraryItemInput,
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
  schema: { safeParse: (raw: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message?: string }> } } },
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
): Promise<ItineraryItemRecord[]> {
  const dayFilter =
    tripDayId === null
      ? isNull(itineraryItems.tripDayId)
      : eq(itineraryItems.tripDayId, tripDayId);

  return tx
    .select()
    .from(itineraryItems)
    .where(and(eq(itineraryItems.tripId, tripId), dayFilter))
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
    if (input.tripDayId) {
      await assertTripDayOwned(tx, tripId, input.tripDayId);
    }

    const siblings = await listContainerItems(tx, tripId, input.tripDayId);
    const insertIndex = findChronologicalInsertIndex(siblings, input.startTime);

    const [created] = await tx
      .insert(itineraryItems)
      .values({
        tripId,
        tripDayId: input.tripDayId,
        status: input.status,
        category: input.category,
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        locationName: input.locationName,
        address: input.address,
        localAddress: input.localAddress,
        mapUrl: input.mapUrl,
        lat: input.lat,
        lng: input.lng,
        sortOrder: insertIndex,
        notes: input.notes,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立行程項目失敗");
    }

    const reordered = [...siblings];
    reordered.splice(insertIndex, 0, created);
    await persistContainerOrder(tx, reordered);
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

    if (input.tripDayId) {
      await assertTripDayOwned(tx, tripId, input.tripDayId);
    }

    const isContainerChanged = existing.tripDayId !== input.tripDayId;
    let nextSortOrder = existing.sortOrder;

    if (isContainerChanged) {
      const targetSiblings = await listContainerItems(
        tx,
        tripId,
        input.tripDayId,
      );
      nextSortOrder = findChronologicalInsertIndex(
        targetSiblings,
        input.startTime,
      );
    }

    const [updated] = await tx
      .update(itineraryItems)
      .set({
        tripDayId: input.tripDayId,
        status: input.status,
        category: input.category,
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        locationName: input.locationName,
        address: input.address,
        localAddress: input.localAddress,
        mapUrl: input.mapUrl,
        lat: input.lat,
        lng: input.lng,
        sortOrder: nextSortOrder,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
      .returning();

    if (!updated) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    if (isContainerChanged) {
      const oldSiblings = await listContainerItems(
        tx,
        tripId,
        existing.tripDayId,
      );
      await persistContainerOrder(tx, oldSiblings);

      const newSiblings = (
        await listContainerItems(tx, tripId, input.tripDayId)
      ).filter((item) => item.id !== updated.id);
      newSiblings.splice(nextSortOrder, 0, updated);
      await persistContainerOrder(tx, newSiblings);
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

    const remaining = await listContainerItems(tx, tripId, existing.tripDayId);
    await persistContainerOrder(tx, remaining);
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
    const siblings = await listContainerItems(tx, tripId, target.tripDayId);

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

    if (input.targetTripDayId !== null) {
      await assertTripDayOwned(tx, tripId, input.targetTripDayId);
    }

    const sourceDayId = existing.tripDayId;
    const targetDayId = input.targetTripDayId;
    const targetStatus = targetDayId === null ? "wishlist" : "scheduled";

    if (sourceDayId === targetDayId) {
      const siblings = await listContainerItems(tx, tripId, sourceDayId);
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
          updatedAt: new Date(),
        })
        .where(
          and(eq(itineraryItems.id, existing.id), eq(itineraryItems.tripId, tripId)),
        )
        .returning();

      if (!moved) {
        throw new AppError("NOT_FOUND", "找不到指定的行程項目");
      }

      const sourceSiblings = await listContainerItems(tx, tripId, sourceDayId);
      await persistContainerOrder(tx, sourceSiblings);

      const targetSiblings = (
        await listContainerItems(tx, tripId, targetDayId)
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
