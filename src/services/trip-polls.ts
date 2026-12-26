import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  tripDays,
  tripPollOptions,
  tripPolls,
  tripPollVotes,
  trips,
  user,
  type TripPollStatus,
} from "@/db/schema";
import {
  createTripPollSchema,
  promoteTripPollSchema,
  updateTripPollSchema,
  voteTripPollSchema,
  type CreateTripPollInput,
  type PromoteTripPollInput,
  type UpdateTripPollInput,
  type VoteTripPollInput,
} from "@/lib/validations/polls";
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

export interface TripPollOptionDetail {
  id: string;
  pollId: string;
  title: string;
  note: string | null;
  wishlistItemId: string | null;
  sortOrder: number;
  voteCount: number;
  voterUserIds: string[];
  hasVoted: boolean;
}

export interface TripPollDetail {
  id: string;
  tripId: string;
  createdBy: string;
  createdByName: string;
  question: string;
  allowMultiple: boolean;
  status: TripPollStatus;
  isExpired: boolean;
  closesAt: Date | null;
  promotedOptionId: string | null;
  promotedItemId: string | null;
  totalVotes: number;
  options: TripPollOptionDetail[];
  createdAt: Date;
  updatedAt: Date;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

async function hydratePolls(
  tx: DbExecutor,
  userId: string,
  pollRows: Array<{
    poll: typeof tripPolls.$inferSelect;
    createdByName: string;
  }>,
  now: Date = new Date(),
): Promise<TripPollDetail[]> {
  if (pollRows.length === 0) {
    return [];
  }

  const pollIds = pollRows.map((r) => r.poll.id);
  const [optionRows, voteRows] = await Promise.all([
    tx
      .select()
      .from(tripPollOptions)
      .where(inArray(tripPollOptions.pollId, pollIds))
      .orderBy(asc(tripPollOptions.sortOrder), asc(tripPollOptions.id)),
    tx
      .select()
      .from(tripPollVotes)
      .where(inArray(tripPollVotes.pollId, pollIds)),
  ]);

  const votesByOptionId = new Map<string, string[]>();
  const votersByPollId = new Map<string, number>();

  for (const vote of voteRows) {
    const existing = votesByOptionId.get(vote.optionId) ?? [];
    existing.push(vote.userId);
    votesByOptionId.set(vote.optionId, existing);
    votersByPollId.set(vote.pollId, (votersByPollId.get(vote.pollId) ?? 0) + 1);
  }

  const optionsByPollId = new Map<string, TripPollOptionDetail[]>();
  for (const option of optionRows) {
    const voterUserIds = votesByOptionId.get(option.id) ?? [];
    const list = optionsByPollId.get(option.pollId) ?? [];
    list.push({
      id: option.id,
      pollId: option.pollId,
      title: option.title,
      note: option.note,
      wishlistItemId: option.wishlistItemId,
      sortOrder: option.sortOrder,
      voteCount: voterUserIds.length,
      voterUserIds,
      hasVoted: voterUserIds.includes(userId),
    });
    optionsByPollId.set(option.pollId, list);
  }

  return pollRows.map(({ poll, createdByName }) => {
    const isExpired = Boolean(
      poll.status === "open" &&
        poll.closesAt &&
        poll.closesAt.getTime() <= now.getTime(),
    );

    return {
      id: poll.id,
      tripId: poll.tripId,
      createdBy: poll.createdBy,
      createdByName,
      question: poll.question,
      allowMultiple: poll.allowMultiple,
      status: poll.status,
      isExpired,
      closesAt: poll.closesAt ?? null,
      promotedOptionId: poll.promotedOptionId ?? null,
      promotedItemId: poll.promotedItemId ?? null,
      totalVotes: votersByPollId.get(poll.id) ?? 0,
      options: optionsByPollId.get(poll.id) ?? [],
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt,
    };
  });
}

async function loadSinglePollDetail(
  tx: DbExecutor,
  userId: string,
  tripId: string,
  pollId: string,
): Promise<TripPollDetail> {
  const [row] = await tx
    .select({
      poll: tripPolls,
      createdByName: user.name,
    })
    .from(tripPolls)
    .innerJoin(user, eq(tripPolls.createdBy, user.id))
    .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的投票");
  }

  const hydrated = await hydratePolls(tx, userId, [row]);
  return hydrated[0]!;
}

export async function listTripPolls(
  userId: string,
  tripId: string,
): Promise<TripPollDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const pollRows = await db
    .select({
      poll: tripPolls,
      createdByName: user.name,
    })
    .from(tripPolls)
    .innerJoin(user, eq(tripPolls.createdBy, user.id))
    .where(eq(tripPolls.tripId, tripId))
    .orderBy(desc(tripPolls.createdAt), desc(tripPolls.id));

  return hydratePolls(db, userId, pollRows);
}

export async function createTripPoll(
  userId: string,
  tripId: string,
  rawInput: CreateTripPollInput,
  options?: NotificationDispatchOptions,
): Promise<TripPollDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = createTripPollSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "投票資料格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const poll = await db.transaction(async (tx) => {
    const wishlistIds = Array.from(
      new Set(
        input.options
          .map((opt) => opt.wishlistItemId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    if (wishlistIds.length > 0) {
      const ownedItems = await tx
        .select({ id: itineraryItems.id })
        .from(itineraryItems)
        .where(
          and(
            eq(itineraryItems.tripId, tripId),
            inArray(itineraryItems.id, wishlistIds),
          ),
        );
      if (ownedItems.length !== wishlistIds.length) {
        throw new AppError("VALIDATION_ERROR", "關聯的靈感清單項目不屬於此旅程");
      }
    }

    const [createdPoll] = await tx
      .insert(tripPolls)
      .values({
        tripId,
        createdBy: userId,
        question: input.question,
        allowMultiple: input.allowMultiple,
        status: "open",
        closesAt: input.closesAt ?? null,
      })
      .returning();

    if (!createdPoll) {
      throw new AppError("INTERNAL_ERROR", "建立決策投票失敗");
    }

    await tx.insert(tripPollOptions).values(
      input.options.map((opt, idx) => ({
        pollId: createdPoll.id,
        title: opt.title,
        note: opt.note ?? null,
        wishlistItemId: opt.wishlistItemId ?? null,
        sortOrder: idx,
      })),
    );

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "poll.created",
      entityType: "item",
      entitySummary: `發起決策投票「${createdPoll.question}」`,
    });

    const detail = await loadSinglePollDetail(tx, userId, tripId, createdPoll.id);
    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "poll_created",
      tripId,
      tripTitle: ctx.tripTitle,
      actorName: detail.createdByName ?? ctx.actorName,
      pollQuestion: createdPoll.question,
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    return detail;
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return poll;
}

export async function voteTripPoll(
  userId: string,
  tripId: string,
  pollId: string,
  rawInput: VoteTripPollInput,
): Promise<TripPollDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = voteTripPollSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "投票參數格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [poll] = await tx
      .select()
      .from(tripPolls)
      .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)))
      .limit(1);

    if (!poll) {
      throw new AppError("NOT_FOUND", "找不到指定的投票");
    }

    const now = new Date();
    if (
      poll.status !== "open" ||
      (poll.closesAt && poll.closesAt.getTime() <= now.getTime())
    ) {
      throw new AppError("CONFLICT", "此投票已關閉或已截止，無法繼續投票");
    }

    const [option] = await tx
      .select()
      .from(tripPollOptions)
      .where(
        and(
          eq(tripPollOptions.id, input.optionId),
          eq(tripPollOptions.pollId, pollId),
        ),
      )
      .limit(1);

    if (!option) {
      throw new AppError("NOT_FOUND", "找不到指定的投票選項");
    }

    const [existingVote] = await tx
      .select()
      .from(tripPollVotes)
      .where(
        and(
          eq(tripPollVotes.pollId, pollId),
          eq(tripPollVotes.optionId, option.id),
          eq(tripPollVotes.userId, userId),
        ),
      )
      .limit(1);

    if (existingVote) {
      await tx
        .delete(tripPollVotes)
        .where(eq(tripPollVotes.id, existingVote.id));
    } else {
      if (!poll.allowMultiple) {
        await tx
          .delete(tripPollVotes)
          .where(
            and(
              eq(tripPollVotes.pollId, pollId),
              eq(tripPollVotes.userId, userId),
            ),
          );
      }

      await tx.insert(tripPollVotes).values({
        pollId,
        optionId: option.id,
        userId,
      });
    }

    return loadSinglePollDetail(tx, userId, tripId, pollId);
  });
}

export async function updateTripPoll(
  userId: string,
  tripId: string,
  pollId: string,
  rawInput: UpdateTripPollInput,
): Promise<TripPollDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateTripPollSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "投票更新格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripPolls)
      .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的投票");
    }

    if (existing.status === "resolved") {
      throw new AppError("CONFLICT", "已採用排入行程的投票無法變更狀態");
    }

    await tx
      .update(tripPolls)
      .set({
        ...(input.question !== undefined ? { question: input.question } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.closesAt !== undefined ? { closesAt: input.closesAt } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)));

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return loadSinglePollDetail(tx, userId, tripId, pollId);
  });
}

export async function deleteTripPoll(
  userId: string,
  tripId: string,
  pollId: string,
): Promise<{ deletedPollId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(tripPolls)
      .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)))
      .returning({ id: tripPolls.id });

    if (deleted.length === 0) {
      throw new AppError("NOT_FOUND", "找不到指定的投票");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return { deletedPollId: pollId };
  });
}

export async function promoteTripPollOption(
  userId: string,
  tripId: string,
  pollId: string,
  rawInput: PromoteTripPollInput,
  options?: NotificationDispatchOptions,
): Promise<{
  poll: TripPollDetail;
  item: typeof itineraryItems.$inferSelect;
  dayNumber: number;
}> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = promoteTripPollSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "採用選項排入行程參數無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const result = await db.transaction(async (tx) => {
    const [existingPoll] = await tx
      .select()
      .from(tripPolls)
      .where(and(eq(tripPolls.id, pollId), eq(tripPolls.tripId, tripId)))
      .limit(1);

    if (!existingPoll) {
      throw new AppError("NOT_FOUND", "找不到指定的投票");
    }

    const [option] = await tx
      .select()
      .from(tripPollOptions)
      .where(
        and(
          eq(tripPollOptions.id, input.optionId),
          eq(tripPollOptions.pollId, pollId),
        ),
      )
      .limit(1);

    if (!option) {
      throw new AppError("NOT_FOUND", "找不到指定的投票選項");
    }

    const targetDayCondition = /^\d+$/.test(input.targetDay)
      ? and(
          eq(tripDays.tripId, tripId),
          eq(tripDays.dayNumber, Number(input.targetDay)),
        )
      : and(eq(tripDays.tripId, tripId), eq(tripDays.id, input.targetDay));

    const [targetDay] = await tx
      .select()
      .from(tripDays)
      .where(targetDayCondition)
      .limit(1);

    if (!targetDay) {
      throw new AppError("NOT_FOUND", "找不到指定的目標行程天數");
    }

    // Atomic conditional lock guarantees concurrent promote calls cannot double-schedule.
    const [lockedPoll] = await tx
      .update(tripPolls)
      .set({
        status: "resolved",
        promotedOptionId: option.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tripPolls.id, pollId),
          eq(tripPolls.tripId, tripId),
          eq(tripPolls.status, "open"),
        ),
      )
      .returning();

    if (!lockedPoll) {
      throw new AppError("CONFLICT", "此投票已結束或已被採用排入行程");
    }

    let linkedWishlist: typeof itineraryItems.$inferSelect | null = null;
    if (option.wishlistItemId) {
      const [row] = await tx
        .select()
        .from(itineraryItems)
        .where(
          and(
            eq(itineraryItems.id, option.wishlistItemId),
            eq(itineraryItems.tripId, tripId),
          ),
        )
        .limit(1);
      linkedWishlist = row ?? null;
    }

    const [maxSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${itineraryItems.sortOrder}), -1)::int`,
      })
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          eq(itineraryItems.tripDayId, targetDay.id),
          eq(itineraryItems.status, "scheduled"),
          eq(itineraryItems.isPlanB, false),
          isNull(itineraryItems.spanEndDayId),
        ),
      );

    const nextSortOrder = (maxSortRow?.maxSort ?? -1) + 1;

    const [createdItem] = await tx
      .insert(itineraryItems)
      .values({
        tripId,
        tripDayId: targetDay.id,
        spanEndDayId: null,
        status: "scheduled",
        bookingStatus: linkedWishlist?.bookingStatus ?? "unbooked",
        isPlanB: false,
        isTimeLocked: false,
        category: linkedWishlist?.category ?? "attraction",
        title: option.title,
        startTime: input.startTime ?? linkedWishlist?.startTime ?? null,
        endTime: linkedWishlist?.endTime ?? null,
        locationName: linkedWishlist?.locationName ?? null,
        address: linkedWishlist?.address ?? null,
        localName: linkedWishlist?.localName ?? null,
        localAddress: linkedWishlist?.localAddress ?? null,
        localPhone: linkedWishlist?.localPhone ?? null,
        mapUrl: linkedWishlist?.mapUrl ?? null,
        lat: linkedWishlist?.lat ?? null,
        lng: linkedWishlist?.lng ?? null,
        transitMeta: linkedWishlist?.transitMeta ?? null,
        sortOrder: nextSortOrder,
        notes: option.note ?? linkedWishlist?.notes ?? null,
      })
      .returning();

    if (!createdItem) {
      throw new AppError("INTERNAL_ERROR", "排入行程項目失敗");
    }

    await tx
      .update(tripPolls)
      .set({
        promotedItemId: createdItem.id,
        updatedAt: new Date(),
      })
      .where(eq(tripPolls.id, pollId));

    await tx
      .update(trips)
      .set({
        version: sql`${trips.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "poll.promoted",
      entityType: "item",
      entitySummary: `採用投票選項「${option.title}」並排入 Day ${targetDay.dayNumber}`,
    });

    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "poll_promoted",
      tripId,
      tripTitle: ctx.tripTitle,
      actorName: ctx.actorName,
      optionTitle: option.title,
      dayNumber: targetDay.dayNumber,
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    const poll = await loadSinglePollDetail(tx, userId, tripId, pollId);
    return {
      poll,
      item: createdItem,
      dayNumber: targetDay.dayNumber,
    };
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return result;
}
