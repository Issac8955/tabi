import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  tripTickets,
  trips,
  user,
  type ItineraryCategory,
  type TripRole,
} from "@/db/schema";
import {
  createTicketSchema,
  updateTicketSchema,
  type CreateTicketInput,
  type UpdateTicketInput,
} from "@/lib/validations/ticket";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";
import type { TripRecord } from "./trips";

export type TripTicketRow = typeof tripTickets.$inferSelect;

export interface TicketDetail extends TripTicketRow {
  itineraryItemTitle: string | null;
  createdByName: string;
}

export interface TicketItineraryOption {
  id: string;
  title: string;
  category: ItineraryCategory;
}

export interface TripTicketsOverview {
  trip: TripRecord;
  role: TripRole;
  currentUserId: string;
  itineraryItems: TicketItineraryOption[];
  tickets: TicketDetail[];
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

function parseWithSchema<T>(
  schema: {
    safeParse: (
      raw: unknown,
    ) =>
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

async function touchTripUpdatedAt(
  tx: DbExecutor,
  tripId: string,
): Promise<void> {
  await tx
    .update(trips)
    .set({ updatedAt: new Date() })
    .where(eq(trips.id, tripId));
}

async function assertItineraryItemOwned(
  tx: DbExecutor,
  tripId: string,
  itineraryItemId: string,
): Promise<void> {
  const [item] = await tx
    .select({ id: itineraryItems.id })
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.id, itineraryItemId),
        eq(itineraryItems.tripId, tripId),
      ),
    )
    .limit(1);

  if (!item) {
    throw new AppError("NOT_FOUND", "找不到指定的行程項目");
  }
}

async function loadTicketDetail(
  tx: DbExecutor,
  tripId: string,
  ticketId: string,
): Promise<TicketDetail> {
  const [row] = await tx
    .select({
      ticket: tripTickets,
      createdByName: user.name,
      itineraryItemTitle: itineraryItems.title,
    })
    .from(tripTickets)
    .innerJoin(user, eq(tripTickets.createdByUserId, user.id))
    .leftJoin(
      itineraryItems,
      eq(tripTickets.itineraryItemId, itineraryItems.id),
    )
    .where(and(eq(tripTickets.id, ticketId), eq(tripTickets.tripId, tripId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的票證紀錄");
  }

  return {
    ...row.ticket,
    createdByName: row.createdByName,
    itineraryItemTitle: row.itineraryItemTitle ?? null,
  };
}

export async function getTripTicketsOverview(
  userId: string,
  tripId: string,
): Promise<TripTicketsOverview> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [[trip], itemRows, ticketRows] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select({
        id: itineraryItems.id,
        title: itineraryItems.title,
        category: itineraryItems.category,
      })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
    db
      .select({
        ticket: tripTickets,
        createdByName: user.name,
        itineraryItemTitle: itineraryItems.title,
      })
      .from(tripTickets)
      .innerJoin(user, eq(tripTickets.createdByUserId, user.id))
      .leftJoin(
        itineraryItems,
        eq(tripTickets.itineraryItemId, itineraryItems.id),
      )
      .where(
        and(
          eq(tripTickets.tripId, tripId),
          or(
            eq(tripTickets.visibility, "shared"),
            eq(tripTickets.createdByUserId, userId),
          ),
        ),
      )
      .orderBy(
        sql`${tripTickets.eventDate} ASC NULLS LAST`,
        sql`${tripTickets.eventTime} ASC NULLS LAST`,
        desc(tripTickets.createdAt),
      ),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return {
    trip,
    role: membership.role,
    currentUserId: userId,
    itineraryItems: itemRows,
    tickets: ticketRows.map((row) => ({
      ...row.ticket,
      createdByName: row.createdByName,
      itineraryItemTitle: row.itineraryItemTitle ?? null,
    })),
  };
}

export async function createTicket(
  userId: string,
  tripId: string,
  rawInput: CreateTicketInput,
): Promise<TicketDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createTicketSchema,
    rawInput,
    "票證資料格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    if (input.itineraryItemId) {
      await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
    }

    const [created] = await tx
      .insert(tripTickets)
      .values({
        tripId,
        itineraryItemId: input.itineraryItemId,
        createdByUserId: userId,
        ticketType: input.ticketType,
        visibility: input.visibility,
        title: input.title,
        provider: input.provider,
        bookingReference: input.bookingReference,
        holderName: input.holderName,
        eventDate: input.eventDate,
        eventTime: input.eventTime,
        seatOrRefDetail: input.seatOrRefDetail,
        voucherUrl: input.voucherUrl,
        qrPayload: input.qrPayload,
        barcodeFormat: input.barcodeFormat,
        structuredMeta: input.structuredMeta,
        notes: input.notes,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立票證失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "ticket.created",
      entityType: "ticket",
      entitySummary: `新增共用票證「${created.title}」`,
      isPrivate: created.visibility === "private",
    });
    return loadTicketDetail(tx, tripId, created.id);
  });
}

export async function updateTicket(
  userId: string,
  tripId: string,
  ticketId: string,
  rawInput: UpdateTicketInput,
): Promise<TicketDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateTicketSchema,
    rawInput,
    "票證資料格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripTickets)
      .where(
        and(
          eq(tripTickets.id, ticketId),
          eq(tripTickets.tripId, tripId),
          or(
            eq(tripTickets.visibility, "shared"),
            eq(tripTickets.createdByUserId, userId),
          ),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的票證紀錄");
    }

    if (existing.createdByUserId !== userId && input.visibility === "private") {
      throw new AppError(
        "FORBIDDEN",
        "僅建立者本人可將票證設為私人憑證",
      );
    }

    if (input.itineraryItemId) {
      await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
    }

    await tx
      .update(tripTickets)
      .set({
        itineraryItemId: input.itineraryItemId,
        ticketType: input.ticketType,
        visibility: input.visibility,
        title: input.title,
        provider: input.provider,
        bookingReference: input.bookingReference,
        holderName: input.holderName,
        eventDate: input.eventDate,
        eventTime: input.eventTime,
        seatOrRefDetail: input.seatOrRefDetail,
        voucherUrl: input.voucherUrl,
        qrPayload: input.qrPayload,
        barcodeFormat: input.barcodeFormat,
        structuredMeta: input.structuredMeta,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(tripTickets.id, ticketId), eq(tripTickets.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "ticket.updated",
      entityType: "ticket",
      entitySummary: `更新共用票證「${input.title}」`,
      isPrivate:
        existing.visibility === "private" || input.visibility === "private",
    });
    return loadTicketDetail(tx, tripId, ticketId);
  });
}

export async function deleteTicket(
  userId: string,
  tripId: string,
  ticketId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(tripTickets)
      .where(
        and(
          eq(tripTickets.id, ticketId),
          eq(tripTickets.tripId, tripId),
          or(
            eq(tripTickets.visibility, "shared"),
            eq(tripTickets.createdByUserId, userId),
          ),
        ),
      )
      .returning({
        id: tripTickets.id,
        visibility: tripTickets.visibility,
        title: tripTickets.title,
      });

    if (!deleted) {
      throw new AppError("NOT_FOUND", "找不到指定的票證紀錄");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "ticket.deleted",
      entityType: "ticket",
      entitySummary: `刪除共用票證「${deleted.title}」`,
      isPrivate: deleted.visibility === "private",
    });
    return { deletedId: deleted.id };
  });
}
