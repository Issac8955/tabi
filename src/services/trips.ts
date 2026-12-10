import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  itineraryItems,
  tripDays,
  tripExchangeRates,
  tripExpenses,
  tripMembers,
  trips,
  type EmergencyInfo,
  type QuickLinkItem,
  type TripRole,
} from "@/db/schema";
import { calculateTripDayCount } from "@/lib/date";
import { sanitizeLockedFxRates } from "@/lib/fx";
import { rateFloatToMicros } from "@/lib/money";
import {
  createTripSchema,
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
  updateTripEmergencyAndLinksSchema,
  updateTripFinanceSettingsSchema,
  updateTripSchema,
  type CreateTripInput,
  type ParsedTripInput,
  type ParsedUpdateTripInput,
  type UpdateTripInput,
} from "@/lib/validations/trip";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type TripRecord = typeof trips.$inferSelect;
export type TripDayRecord = typeof tripDays.$inferSelect;

export interface TripSummary {
  id: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  timezone: string;
  baseCurrency: string;
  centerLat: number | null;
  centerLng: number | null;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[] | null;
  lockedFxRates: Record<string, number> | null;
  budgetLimitMinor: number | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  role: TripRole;
  dayCount: number;
  scheduledCount: number;
  wishlistCount: number;
}

export interface TripWithDays {
  trip: TripRecord;
  days: TripDayRecord[];
  role: TripRole;
  stats: {
    scheduledCount: number;
    wishlistCount: number;
  };
  scheduledCountByDayNumber: Record<number, number>;
}

function parseTripInput(
  schema: typeof createTripSchema | typeof updateTripSchema,
  rawInput: unknown,
): ParsedTripInput {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message ?? "旅程輸入資料格式無效";
    throw new AppError("VALIDATION_ERROR", firstMessage);
  }
  return parsed.data;
}

export async function listUserTrips(userId: string): Promise<TripSummary[]> {
  const db = getDb();

  const rows = await db
    .select({
      trip: trips,
      role: tripMembers.role,
    })
    .from(tripMembers)
    .innerJoin(trips, eq(tripMembers.tripId, trips.id))
    .where(eq(tripMembers.userId, userId))
    .orderBy(asc(trips.startDate), desc(trips.createdAt));

  if (rows.length === 0) {
    return [];
  }

  const tripIds = rows.map((row) => row.trip.id);

  const [dayRows, itemRows] = await Promise.all([
    db
      .select({
        tripId: tripDays.tripId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(tripDays)
      .where(inArray(tripDays.tripId, tripIds))
      .groupBy(tripDays.tripId),
    db
      .select({
        tripId: itineraryItems.tripId,
        status: itineraryItems.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(itineraryItems)
      .where(inArray(itineraryItems.tripId, tripIds))
      .groupBy(itineraryItems.tripId, itineraryItems.status),
  ]);

  const dayCountByTrip = new Map<string, number>();
  for (const day of dayRows) {
    dayCountByTrip.set(day.tripId, Number(day.count));
  }

  const itemStatsByTrip = new Map<
    string,
    { scheduledCount: number; wishlistCount: number }
  >();
  for (const item of itemRows) {
    const current = itemStatsByTrip.get(item.tripId) ?? {
      scheduledCount: 0,
      wishlistCount: 0,
    };
    if (item.status === "scheduled") {
      current.scheduledCount += Number(item.count);
    } else {
      current.wishlistCount += Number(item.count);
    }
    itemStatsByTrip.set(item.tripId, current);
  }

  return rows.map(({ trip, role }) => {
    const stats = itemStatsByTrip.get(trip.id) ?? {
      scheduledCount: 0,
      wishlistCount: 0,
    };
    return {
      ...trip,
      role,
      dayCount:
        dayCountByTrip.get(trip.id) ??
        calculateTripDayCount(trip.startDate, trip.endDate),
      scheduledCount: stats.scheduledCount,
      wishlistCount: stats.wishlistCount,
    };
  });
}

export async function getTripWithDays(
  userId: string,
  tripId: string,
): Promise<TripWithDays> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  const [[trip], days, items] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber)),
    db
      .select({
        status: itineraryItems.status,
        tripDayId: itineraryItems.tripDayId,
      })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const dayNumberById = new Map(days.map((day) => [day.id, day.dayNumber]));
  const scheduledCountByDayNumber: Record<number, number> = {};
  let scheduledCount = 0;
  let wishlistCount = 0;

  for (const item of items) {
    if (item.status === "scheduled") {
      scheduledCount += 1;
      if (item.tripDayId) {
        const dayNumber = dayNumberById.get(item.tripDayId);
        if (dayNumber !== undefined) {
          scheduledCountByDayNumber[dayNumber] =
            (scheduledCountByDayNumber[dayNumber] ?? 0) + 1;
        }
      }
    } else {
      wishlistCount += 1;
    }
  }

  return {
    trip,
    days,
    role: membership.role,
    stats: { scheduledCount, wishlistCount },
    scheduledCountByDayNumber,
  };
}

export interface TripHeaderQuickInfo {
  tripId: string;
  tripTitle: string;
  destination: string;
  role: TripRole;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[];
}

export async function getTripHeaderQuickInfo(
  userId: string,
  tripId: string,
): Promise<TripHeaderQuickInfo> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  const [trip] = await db
    .select({
      id: trips.id,
      title: trips.title,
      destination: trips.destination,
      emergencyInfo: trips.emergencyInfo,
      quickLinks: trips.quickLinks,
    })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return {
    tripId: trip.id,
    tripTitle: trip.title,
    destination: trip.destination,
    role: membership.role,
    emergencyInfo: sanitizeEmergencyInfo(trip.emergencyInfo),
    quickLinks: sanitizeQuickLinks(trip.quickLinks),
  };
}

export async function updateTripEmergencyAndLinks(
  userId: string,
  tripId: string,
  rawInput: unknown,
): Promise<TripRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateTripEmergencyAndLinksSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "緊急資訊或常用連結格式無效",
    );
  }

  const db = getDb();
  const [updated] = await db
    .update(trips)
    .set({
      emergencyInfo: parsed.data.emergencyInfo,
      quickLinks: parsed.data.quickLinks,
      updatedAt: new Date(),
    })
    .where(eq(trips.id, tripId))
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return updated;
}

export async function updateTripFinanceSettings(
  userId: string,
  tripId: string,
  rawInput: unknown,
): Promise<TripRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateTripFinanceSettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "旅程財務設定格式無效",
    );
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: trips.id,
        baseCurrency: trips.baseCurrency,
        lockedFxRates: trips.lockedFxRates,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    const updateValues: Partial<typeof trips.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (parsed.data.lockedFxRates !== undefined) {
      const sanitized = sanitizeLockedFxRates(
        parsed.data.lockedFxRates,
        existing.baseCurrency,
      );
      updateValues.lockedFxRates = sanitized;

      await tx
        .delete(tripExchangeRates)
        .where(eq(tripExchangeRates.tripId, tripId));

      if (sanitized) {
        const rateRows = Object.entries(sanitized).map(([currency, rate]) => ({
          tripId,
          currency,
          rateToBaseMicros: rateFloatToMicros(rate),
        }));
        if (rateRows.length > 0) {
          await tx.insert(tripExchangeRates).values(rateRows);
        }
      }
    }

    if (parsed.data.budgetLimitMinor !== undefined) {
      updateValues.budgetLimitMinor = parsed.data.budgetLimitMinor;
    }

    const [updated] = await tx
      .update(trips)
      .set({
        ...updateValues,
        version: sql`${trips.version} + 1`,
      })
      .where(
        parsed.data.expectedTripVersion !== undefined
          ? and(
              eq(trips.id, tripId),
              eq(trips.version, parsed.data.expectedTripVersion),
            )
          : eq(trips.id, tripId),
      )
      .returning();

    if (!updated) {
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
        "另一位旅伴剛更新了旅程財務設定，請先檢視最新版或選擇覆蓋",
        { details: { latest } },
      );
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "trip.finance_updated",
      entityType: "trip",
      entitySummary: "更新旅程預算與鎖定匯率設定",
    });

    return updated;
  });
}

export async function createTrip(
  userId: string,
  rawInput: CreateTripInput,
): Promise<{ trip: TripRecord; days: TripDayRecord[] }> {
  const input = parseTripInput(createTripSchema, rawInput);
  const dayCount = calculateTripDayCount(input.startDate, input.endDate);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [trip] = await tx
      .insert(trips)
      .values({
        title: input.title,
        destination: input.destination,
        startDate: input.startDate,
        endDate: input.endDate,
        timezone: input.timezone,
        baseCurrency: input.baseCurrency,
        centerLat: input.centerLat,
        centerLng: input.centerLng,
      })
      .returning();

    if (!trip) {
      throw new AppError("INTERNAL_ERROR", "建立旅程失敗");
    }

    await tx.insert(tripMembers).values({
      tripId: trip.id,
      userId,
      role: "owner",
    });

    const dayValues = Array.from({ length: dayCount }, (_, index) => ({
      tripId: trip.id,
      dayNumber: index + 1,
    }));

    const days = await tx
      .insert(tripDays)
      .values(dayValues)
      .returning();

    days.sort((a, b) => a.dayNumber - b.dayNumber);

    return { trip, days };
  });
}

export async function updateTrip(
  userId: string,
  tripId: string,
  rawInput: UpdateTripInput,
): Promise<{
  trip: TripRecord;
  days: TripDayRecord[];
  movedToWishlistCount: number;
}> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateTripSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message ?? "旅程輸入資料格式無效";
    throw new AppError("VALIDATION_ERROR", firstMessage);
  }
  const input: ParsedUpdateTripInput = parsed.data;
  const newDayCount = calculateTripDayCount(input.startDate, input.endDate);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existingTrip] = await tx
      .select()
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);

    if (!existingTrip) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    if (
      input.expectedTripVersion !== undefined &&
      existingTrip.version !== input.expectedTripVersion
    ) {
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了旅程設定，請先檢視最新版或選擇覆蓋",
        { details: { latest: existingTrip } },
      );
    }

    if (input.baseCurrency !== existingTrip.baseCurrency) {
      const [existingExpense] = await tx
        .select({ id: tripExpenses.id })
        .from(tripExpenses)
        .where(eq(tripExpenses.tripId, tripId))
        .limit(1);

      if (existingExpense) {
        throw new AppError(
          "VALIDATION_ERROR",
          "此旅程已有記帳紀錄，無法直接變更基準貨幣",
        );
      }

      await tx
        .delete(tripExchangeRates)
        .where(eq(tripExchangeRates.tripId, tripId));
    }

    const existingDays = await tx
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber));

    const [updatedTrip] = await tx
      .update(trips)
      .set({
        title: input.title,
        destination: input.destination,
        startDate: input.startDate,
        endDate: input.endDate,
        timezone: input.timezone,
        baseCurrency: input.baseCurrency,
        centerLat: input.centerLat,
        centerLng: input.centerLng,
        ...(input.emergencyInfo !== undefined
          ? { emergencyInfo: input.emergencyInfo }
          : {}),
        ...(input.quickLinks !== undefined
          ? { quickLinks: input.quickLinks }
          : {}),
        ...(input.lockedFxRates !== undefined
          ? {
              lockedFxRates: sanitizeLockedFxRates(
                input.lockedFxRates,
                input.baseCurrency,
              ),
            }
          : {}),
        ...(input.budgetLimitMinor !== undefined
          ? { budgetLimitMinor: input.budgetLimitMinor }
          : {}),
        version: sql`${trips.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        input.expectedTripVersion !== undefined
          ? and(
              eq(trips.id, tripId),
              eq(trips.version, input.expectedTripVersion),
            )
          : eq(trips.id, tripId),
      )
      .returning();

    if (!updatedTrip) {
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
        "另一位旅伴剛更新了旅程設定，請先檢視最新版或選擇覆蓋",
        { details: { latest } },
      );
    }

    const currentMaxDay =
      existingDays.length > 0
        ? existingDays[existingDays.length - 1]!.dayNumber
        : 0;

    let movedToWishlistCount = 0;

    if (newDayCount > currentMaxDay) {
      const missingDays = Array.from(
        { length: newDayCount - currentMaxDay },
        (_, index) => ({
          tripId,
          dayNumber: currentMaxDay + index + 1,
        }),
      );
      await tx.insert(tripDays).values(missingDays);
    } else if (newDayCount < currentMaxDay) {
      const excessDayIds = existingDays
        .filter((day) => day.dayNumber > newDayCount)
        .map((day) => day.id);

      if (excessDayIds.length > 0) {
        // Clear span_end_day_id referencing removed days before moving items or deleting trip_days.
        await tx
          .update(itineraryItems)
          .set({
            spanEndDayId: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(itineraryItems.tripId, tripId),
              inArray(itineraryItems.spanEndDayId, excessDayIds),
            ),
          );

        // Move scheduled items on removed days to wishlist before deleting trip_days (ON DELETE restrict).
        const movedItems = await tx
          .update(itineraryItems)
          .set({
            tripDayId: null,
            status: "wishlist",
            isPlanB: false,
            spanEndDayId: null,
            updatedAt: new Date(),
          })
          .where(inArray(itineraryItems.tripDayId, excessDayIds))
          .returning({ id: itineraryItems.id });

        movedToWishlistCount = movedItems.length;

        await tx
          .delete(tripDays)
          .where(inArray(tripDays.id, excessDayIds));
      }
    }

    const finalDays = await tx
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "trip.updated",
      entityType: "trip",
      entitySummary: `更新旅程設定「${updatedTrip.title}」（${updatedTrip.startDate}～${updatedTrip.endDate}）`,
    });

    return {
      trip: updatedTrip,
      days: finalDays,
      movedToWishlistCount,
    };
  });
}

export async function deleteTrip(
  userId: string,
  tripId: string,
  options?: { confirmTitle?: string },
): Promise<{ deletedTripId: string }> {
  await requireTripRole(userId, tripId, ["owner"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select()
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);

    if (!trip) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    if (
      options?.confirmTitle !== undefined &&
      options.confirmTitle.trim() !== trip.title
    ) {
      throw new AppError("VALIDATION_ERROR", "輸入的旅程名稱不符，無法刪除");
    }

    // Remove itinerary items first because itinerary_items.trip_day_id uses ON DELETE restrict.
    await tx.delete(itineraryItems).where(eq(itineraryItems.tripId, tripId));
    await tx.delete(trips).where(eq(trips.id, tripId));

    return { deletedTripId: tripId };
  });
}
