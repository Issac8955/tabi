import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tripPins } from "@/db/schema";
import {
  createTripPinSchema,
  updateTripPinSchema,
  type CreateTripPinInput,
  type ParsedTripPinInput,
  type UpdateTripPinInput,
} from "@/lib/validations/pin";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type TripPinRecord = typeof tripPins.$inferSelect;

function parsePinInput(
  schema: typeof createTripPinSchema | typeof updateTripPinSchema,
  rawInput: unknown,
): ParsedTripPinInput {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "地標資料格式無效",
    );
  }
  return parsed.data;
}

export async function listTripPins(
  userId: string,
  tripId: string,
): Promise<TripPinRecord[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  return db
    .select()
    .from(tripPins)
    .where(eq(tripPins.tripId, tripId))
    .orderBy(asc(tripPins.createdAt), asc(tripPins.label));
}

export async function createTripPin(
  userId: string,
  tripId: string,
  rawInput: CreateTripPinInput,
): Promise<TripPinRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parsePinInput(createTripPinSchema, rawInput);
  const db = getDb();

  const [created] = await db
    .insert(tripPins)
    .values({
      tripId,
      label: input.label,
      category: input.category,
      lat: input.lat,
      lng: input.lng,
      note: input.note,
    })
    .returning();

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "新增常駐地標失敗");
  }

  return created;
}

export async function updateTripPin(
  userId: string,
  tripId: string,
  pinId: string,
  rawInput: UpdateTripPinInput,
): Promise<TripPinRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parsePinInput(updateTripPinSchema, rawInput);
  const db = getDb();

  const [updated] = await db
    .update(tripPins)
    .set({
      label: input.label,
      category: input.category,
      lat: input.lat,
      lng: input.lng,
      note: input.note,
      updatedAt: new Date(),
    })
    .where(and(eq(tripPins.id, pinId), eq(tripPins.tripId, tripId)))
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "找不到指定的常駐地標");
  }

  return updated;
}

export async function deleteTripPin(
  userId: string,
  tripId: string,
  pinId: string,
): Promise<{ deletedPinId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  const [deleted] = await db
    .delete(tripPins)
    .where(and(eq(tripPins.id, pinId), eq(tripPins.tripId, tripId)))
    .returning({ id: tripPins.id });

  if (!deleted) {
    throw new AppError("NOT_FOUND", "找不到指定的常駐地標");
  }

  return { deletedPinId: deleted.id };
}
