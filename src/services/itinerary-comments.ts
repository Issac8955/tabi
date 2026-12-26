import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryComments,
  itineraryItems,
  tripDays,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import {
  createItineraryCommentSchema,
  type CreateItineraryCommentInput,
} from "@/lib/validations/comments";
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

export type ItineraryCommentRow = typeof itineraryComments.$inferSelect;

export interface ItineraryCommentDetail {
  id: string;
  tripId: string;
  itineraryItemId: string;
  authorId: string;
  authorName: string;
  content: string;
  mentionedUserIds: string[];
  mentionedUsers: Array<{ userId: string; name: string }>;
  createdAt: Date;
  updatedAt: Date;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

async function loadTripMemberNameMap(
  tx: DbExecutor,
  tripId: string,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      userId: tripMembers.userId,
      name: user.name,
    })
    .from(tripMembers)
    .innerJoin(user, eq(tripMembers.userId, user.id))
    .where(eq(tripMembers.tripId, tripId));

  return new Map(rows.map((r) => [r.userId, r.name]));
}

async function hydrateCommentDetails(
  tx: DbExecutor,
  tripId: string,
  rows: Array<{ comment: ItineraryCommentRow; authorName: string }>,
): Promise<ItineraryCommentDetail[]> {
  if (rows.length === 0) {
    return [];
  }

  const memberNameById = await loadTripMemberNameMap(tx, tripId);
  return rows.map(({ comment, authorName }) => ({
    id: comment.id,
    tripId: comment.tripId,
    itineraryItemId: comment.itineraryItemId,
    authorId: comment.authorId,
    authorName,
    content: comment.content,
    mentionedUserIds: comment.mentionedUserIds ?? [],
    mentionedUsers: (comment.mentionedUserIds ?? [])
      .map((uid) => {
        const name = memberNameById.get(uid);
        return name ? { userId: uid, name } : null;
      })
      .filter((u): u is { userId: string; name: string } => u !== null),
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  }));
}

export async function listTripCommentCounts(
  userId: string,
  tripId: string,
): Promise<Record<string, number>> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const rows = await db
    .select({
      itemId: itineraryComments.itineraryItemId,
      count: sql<number>`COUNT(*)::int`,
    })
    .from(itineraryComments)
    .where(eq(itineraryComments.tripId, tripId))
    .groupBy(itineraryComments.itineraryItemId);

  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.itemId] = row.count;
  }
  return counts;
}

export async function listItemComments(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<ItineraryCommentDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const [item] = await db
    .select({ id: itineraryItems.id })
    .from(itineraryItems)
    .where(
      and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)),
    )
    .limit(1);

  if (!item) {
    throw new AppError("NOT_FOUND", "找不到指定的行程項目");
  }

  const rows = await db
    .select({
      comment: itineraryComments,
      authorName: user.name,
    })
    .from(itineraryComments)
    .innerJoin(user, eq(itineraryComments.authorId, user.id))
    .where(
      and(
        eq(itineraryComments.tripId, tripId),
        eq(itineraryComments.itineraryItemId, itemId),
      ),
    )
    .orderBy(asc(itineraryComments.createdAt), asc(itineraryComments.id));

  return hydrateCommentDetails(db, tripId, rows);
}

export async function createItineraryComment(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: CreateItineraryCommentInput,
  options?: NotificationDispatchOptions,
): Promise<ItineraryCommentDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = createItineraryCommentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "留言內容格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const detail = await db.transaction(async (tx) => {
    const [item] = await tx
      .select({
        id: itineraryItems.id,
        title: itineraryItems.title,
        tripDayId: itineraryItems.tripDayId,
      })
      .from(itineraryItems)
      .where(
        and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)),
      )
      .limit(1);

    if (!item) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    if (input.mentionedUserIds.length > 0) {
      const validMembers = await tx
        .select({ userId: tripMembers.userId })
        .from(tripMembers)
        .where(
          and(
            eq(tripMembers.tripId, tripId),
            inArray(tripMembers.userId, input.mentionedUserIds),
          ),
        );

      const validIdSet = new Set(validMembers.map((m) => m.userId));
      const hasInvalidMention = input.mentionedUserIds.some(
        (id) => !validIdSet.has(id),
      );
      if (hasInvalidMention) {
        throw new AppError("VALIDATION_ERROR", "提及的使用者非此旅程成員");
      }
    }

    const [created] = await tx
      .insert(itineraryComments)
      .values({
        tripId,
        itineraryItemId: itemId,
        authorId: userId,
        content: input.content,
        mentionedUserIds: input.mentionedUserIds,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "新增留言失敗");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.comment_created",
      entityType: "item",
      entitySummary: `在「${item.title}」發表討論留言`,
    });

    const [row] = await tx
      .select({
        comment: itineraryComments,
        authorName: user.name,
      })
      .from(itineraryComments)
      .innerJoin(user, eq(itineraryComments.authorId, user.id))
      .where(eq(itineraryComments.id, created.id))
      .limit(1);

    if (!row) {
      throw new AppError("INTERNAL_ERROR", "讀取新建留言失敗");
    }

    const hydrated = await hydrateCommentDetails(tx, tripId, [row]);

    if (input.mentionedUserIds.length > 0) {
      const [ctx, dayRow] = await Promise.all([
        loadNotificationContext(tx, tripId, userId),
        item.tripDayId
          ? tx
              .select({ dayNumber: tripDays.dayNumber })
              .from(tripDays)
              .where(
                and(
                  eq(tripDays.id, item.tripDayId),
                  eq(tripDays.tripId, tripId),
                ),
              )
              .limit(1)
              .then((rows) => rows[0] ?? null)
          : Promise.resolve(null),
      ]);

      const content = buildSanitizedNotificationContent({
        type: "comment_mention",
        tripId,
        tripTitle: ctx.tripTitle,
        actorName: row.authorName ?? ctx.actorName,
        itemTitle: item.title,
        dayNumber: dayRow?.dayNumber ?? null,
      });
      const emitted = await emitTripNotifications({
        tripId,
        actorUserId: userId,
        ...content,
        recipientUserIds: input.mentionedUserIds,
        tx,
      });
      pendingPushItems = emitted.pendingPushItems;
    }

    return hydrated[0]!;
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return detail;
}

export async function deleteItineraryComment(
  userId: string,
  tripId: string,
  commentId: string,
): Promise<{ deletedCommentId: string; itineraryItemId: string }> {
  const membership = await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(itineraryComments)
      .where(
        and(
          eq(itineraryComments.id, commentId),
          eq(itineraryComments.tripId, tripId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的留言");
    }

    if (existing.authorId !== userId && membership.role !== "owner") {
      throw new AppError("FORBIDDEN", "僅留言作者或旅程擁有者可刪除此留言");
    }

    await tx
      .delete(itineraryComments)
      .where(
        and(
          eq(itineraryComments.id, commentId),
          eq(itineraryComments.tripId, tripId),
        ),
      );

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return {
      deletedCommentId: commentId,
      itineraryItemId: existing.itineraryItemId,
    };
  });
}
