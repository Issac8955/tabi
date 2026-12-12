import { and, asc, eq, or } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  itineraryNotes,
  trips,
  user,
  type ItineraryNoteVisibility,
} from "@/db/schema";
import {
  createItineraryNoteSchema,
  updateItineraryNoteSchema,
  type CreateItineraryNoteInput,
  type UpdateItineraryNoteInput,
} from "@/lib/validations/itinerary-note";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type ItineraryNoteRow = typeof itineraryNotes.$inferSelect;

export interface ItineraryNoteDetail {
  id: string;
  tripId: string;
  itineraryItemId: string;
  authorId: string;
  authorName: string;
  visibility: ItineraryNoteVisibility;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

async function loadNoteDetailById(
  tx: DbExecutor,
  tripId: string,
  noteId: string,
): Promise<ItineraryNoteDetail> {
  const [row] = await tx
    .select({
      note: itineraryNotes,
      authorName: user.name,
    })
    .from(itineraryNotes)
    .innerJoin(user, eq(itineraryNotes.authorId, user.id))
    .where(and(eq(itineraryNotes.id, noteId), eq(itineraryNotes.tripId, tripId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的隨手筆記");
  }

  return {
    ...row.note,
    authorName: row.authorName,
  };
}

export async function listTripVisibleItineraryNotes(
  userId: string,
  tripId: string,
): Promise<ItineraryNoteDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const rows = await db
    .select({
      note: itineraryNotes,
      authorName: user.name,
    })
    .from(itineraryNotes)
    .innerJoin(user, eq(itineraryNotes.authorId, user.id))
    .where(
      and(
        eq(itineraryNotes.tripId, tripId),
        or(
          eq(itineraryNotes.visibility, "shared"),
          eq(itineraryNotes.authorId, userId),
        ),
      ),
    )
    .orderBy(asc(itineraryNotes.createdAt), asc(itineraryNotes.id));

  return rows.map((row) => ({
    ...row.note,
    authorName: row.authorName,
  }));
}

export async function listItemItineraryNotes(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<ItineraryNoteDetail[]> {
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
      note: itineraryNotes,
      authorName: user.name,
    })
    .from(itineraryNotes)
    .innerJoin(user, eq(itineraryNotes.authorId, user.id))
    .where(
      and(
        eq(itineraryNotes.tripId, tripId),
        eq(itineraryNotes.itineraryItemId, itemId),
        or(
          eq(itineraryNotes.visibility, "shared"),
          eq(itineraryNotes.authorId, userId),
        ),
      ),
    )
    .orderBy(asc(itineraryNotes.createdAt), asc(itineraryNotes.id));

  return rows.map((row) => ({
    ...row.note,
    authorName: row.authorName,
  }));
}

export async function getItineraryNote(
  userId: string,
  tripId: string,
  noteId: string,
): Promise<ItineraryNoteDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();
  const detail = await loadNoteDetailById(db, tripId, noteId);

  // Strict Anti-IDOR: another user's private note returns 404 (never 403).
  if (detail.visibility === "private" && detail.authorId !== userId) {
    throw new AppError("NOT_FOUND", "找不到指定的隨手筆記");
  }

  return detail;
}

export async function createItineraryNote(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: CreateItineraryNoteInput,
): Promise<ItineraryNoteDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = createItineraryNoteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "隨手筆記格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [item] = await tx
      .select({ id: itineraryItems.id, title: itineraryItems.title })
      .from(itineraryItems)
      .where(
        and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)),
      )
      .limit(1);

    if (!item) {
      throw new AppError("NOT_FOUND", "找不到指定的行程項目");
    }

    const [created] = await tx
      .insert(itineraryNotes)
      .values({
        tripId,
        itineraryItemId: itemId,
        authorId: userId,
        visibility: input.visibility,
        content: input.content,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立隨手筆記失敗");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "item.note_created",
      entityType: "item",
      entitySummary: `為「${item.title}」新增共用隨手筆記`,
      isPrivate: created.visibility === "private",
    });

    return loadNoteDetailById(tx, tripId, created.id);
  });
}

export async function updateItineraryNote(
  userId: string,
  tripId: string,
  noteId: string,
  rawInput: UpdateItineraryNoteInput,
): Promise<ItineraryNoteDetail> {
  const membership = await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateItineraryNoteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "隨手筆記更新格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(itineraryNotes)
      .where(and(eq(itineraryNotes.id, noteId), eq(itineraryNotes.tripId, tripId)))
      .limit(1);

    // Strict Anti-IDOR: another user's private note returns 404 (never 403).
    if (
      !existing ||
      (existing.visibility === "private" && existing.authorId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的隨手筆記");
    }

    if (
      existing.visibility === "shared" &&
      existing.authorId !== userId &&
      membership.role !== "owner"
    ) {
      throw new AppError("FORBIDDEN", "僅筆記作者或旅程擁有者可編輯此共用筆記");
    }

    if (input.visibility !== undefined && existing.authorId !== userId) {
      throw new AppError("FORBIDDEN", "僅筆記作者可調整筆記的公開／私人狀態");
    }

    await tx
      .update(itineraryNotes)
      .set({
        ...(input.visibility !== undefined
          ? { visibility: input.visibility }
          : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(itineraryNotes.id, noteId), eq(itineraryNotes.tripId, tripId)));

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return loadNoteDetailById(tx, tripId, noteId);
  });
}

export async function deleteItineraryNote(
  userId: string,
  tripId: string,
  noteId: string,
): Promise<{ deletedNoteId: string }> {
  const membership = await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(itineraryNotes)
      .where(and(eq(itineraryNotes.id, noteId), eq(itineraryNotes.tripId, tripId)))
      .limit(1);

    // Strict Anti-IDOR: another user's private note returns 404 (never 403).
    if (
      !existing ||
      (existing.visibility === "private" && existing.authorId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的隨手筆記");
    }

    if (
      existing.visibility === "shared" &&
      existing.authorId !== userId &&
      membership.role !== "owner"
    ) {
      throw new AppError("FORBIDDEN", "僅筆記作者或旅程擁有者可刪除此共用筆記");
    }

    await tx
      .delete(itineraryNotes)
      .where(and(eq(itineraryNotes.id, noteId), eq(itineraryNotes.tripId, tripId)));

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return { deletedNoteId: noteId };
  });
}
