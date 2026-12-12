import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  itineraryItems,
  packingItems,
  tripDays,
  tripExchangeRates,
  tripExpenses,
  tripMembers,
  tripPins,
  trips,
  type EmergencyInfo,
  type QuickLinkItem,
  type TripRole,
} from "@/db/schema";
import { addDaysToIsoDate, calculateTripDayCount } from "@/lib/date";
import { sanitizeLockedFxRates } from "@/lib/fx";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import { isSafeHttpUrl } from "@/lib/maps";
import { rateFloatToMicros } from "@/lib/money";
import { buildDefaultCloneTitle } from "@/lib/validations/share";
import {
  cloneTripBlueprintSchema,
  createTripSchema,
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
  setTripArchivedSchema,
  updateTripEmergencyAndLinksSchema,
  updateTripFinanceSettingsSchema,
  updateTripSchema,
  updateTripTimezoneSchema,
  type CloneTripBlueprintInput,
  type CreateTripInput,
  type ParsedTripInput,
  type ParsedUpdateTripInput,
  type UpdateTripInput,
  type UpdateTripTimezoneInput,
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
  archivedAt: Date | null;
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
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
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
  archivedAt: Date | null;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[];
}

export async function getTripHeaderQuickInfo(
  userId: string,
  tripId: string,
): Promise<TripHeaderQuickInfo> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [trip] = await db
    .select({
      id: trips.id,
      title: trips.title,
      destination: trips.destination,
      archivedAt: trips.archivedAt,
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
    archivedAt: trip.archivedAt ?? null,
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

export async function updateTripTimezone(
  userId: string,
  tripId: string,
  rawInput: UpdateTripTimezoneInput,
): Promise<TripRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const parsed = updateTripTimezoneSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "目的地時區格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(trips)
      .set({
        timezone: input.timezone,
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
        "另一位旅伴剛更新了旅程設定，請先檢視最新版或選擇覆蓋",
        { details: { latest } },
      );
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "trip.timezone_updated",
      entityType: "trip",
      entitySummary: `更新旅程時區為 ${updated.timezone}`,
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
  await requireTripRole(userId, tripId, ["owner"], { allowArchived: true });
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

export async function setTripArchived(
  userId: string,
  tripId: string,
  rawArchived: boolean,
): Promise<{ trip: TripRecord }> {
  await requireTripRole(userId, tripId, ["owner"], { allowArchived: true });
  const parsed = setTripArchivedSchema.safeParse({ archived: rawArchived });
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "歸檔參數無效",
    );
  }

  const archived = parsed.data.archived;
  const db = getDb();
  const now = new Date();

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(trips)
      .set({
        archivedAt: archived ? now : null,
        version: sql`${trips.version} + 1`,
        updatedAt: now,
      })
      .where(eq(trips.id, tripId))
      .returning();

    if (!updated) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: archived ? "trip.archived" : "trip.unarchived",
      entityType: "trip",
      entitySummary: archived
        ? `已將旅程「${updated.title}」設為已歸檔唯讀回憶冊`
        : `已解除旅程「${updated.title}」的歸檔唯讀鎖定`,
    });

    return { trip: updated };
  });
}

/**
 * Clones an existing trip as a clean blueprint inside a single DB transaction.
 * Strictly strips all tickets, personal/group expenses, settlements, shopping items,
 * notes, invitations, public shares, and original trip members.
 */
export async function cloneTripFromBlueprint(
  userId: string,
  sourceTripId: string,
  rawInput: CloneTripBlueprintInput,
): Promise<{ trip: TripRecord }> {
  await requireTripRole(userId, sourceTripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const parsed = cloneTripBlueprintSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "複製藍圖參數格式無效",
    );
  }

  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [sourceTrip] = await tx
      .select()
      .from(trips)
      .where(eq(trips.id, sourceTripId))
      .limit(1);

    if (!sourceTrip) {
      throw new AppError("NOT_FOUND", "找不到來源旅程");
    }

    const [days, scheduledItems, pins, rates, sharedPacking] = await Promise.all([
      tx
        .select()
        .from(tripDays)
        .where(eq(tripDays.tripId, sourceTripId))
        .orderBy(asc(tripDays.dayNumber)),
      tx
        .select()
        .from(itineraryItems)
        .where(
          and(
            eq(itineraryItems.tripId, sourceTripId),
            eq(itineraryItems.status, "scheduled"),
          ),
        )
        .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
      input.includePins
        ? tx
            .select()
            .from(tripPins)
            .where(eq(tripPins.tripId, sourceTripId))
            .orderBy(asc(tripPins.createdAt), asc(tripPins.label))
        : Promise.resolve([]),
      input.includeBudgetStructure
        ? tx
            .select()
            .from(tripExchangeRates)
            .where(eq(tripExchangeRates.tripId, sourceTripId))
        : Promise.resolve([]),
      input.includeSharedPacking
        ? tx
            .select()
            .from(packingItems)
            .where(
              and(
                eq(packingItems.tripId, sourceTripId),
                eq(packingItems.scope, "shared"),
              ),
            )
            .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt))
        : Promise.resolve([]),
    ]);

    const dayCount =
      days.length > 0
        ? days.length
        : calculateTripDayCount(sourceTrip.startDate, sourceTrip.endDate);
    const newEndDate = addDaysToIsoDate(
      input.startDate,
      Math.max(0, dayCount - 1),
    );
    const newTitle = input.title ?? buildDefaultCloneTitle(sourceTrip.title);

    const [createdTrip] = await tx
      .insert(trips)
      .values({
        title: newTitle,
        destination: sourceTrip.destination,
        startDate: input.startDate,
        endDate: newEndDate,
        timezone: sourceTrip.timezone,
        baseCurrency: sourceTrip.baseCurrency,
        centerLat: sourceTrip.centerLat,
        centerLng: sourceTrip.centerLng,
        archivedAt: null,
        budgetLimitMinor: input.includeBudgetStructure
          ? sourceTrip.budgetLimitMinor
          : null,
        lockedFxRates: input.includeBudgetStructure
          ? sanitizeLockedFxRates(
              sourceTrip.lockedFxRates,
              sourceTrip.baseCurrency,
            )
          : null,
      })
      .returning();

    if (!createdTrip) {
      throw new AppError("INTERNAL_ERROR", "複製旅程藍圖失敗");
    }

    await tx.insert(tripMembers).values({
      tripId: createdTrip.id,
      userId,
      role: "owner",
    });

    const sourceDays =
      days.length > 0
        ? days
        : Array.from({ length: dayCount }, (_, idx) => ({
            id: `virtual-${idx + 1}`,
            dayNumber: idx + 1,
            title: null,
          }));

    const insertedDays = await tx
      .insert(tripDays)
      .values(
        sourceDays.map((day) => ({
          tripId: createdTrip.id,
          dayNumber: day.dayNumber,
          title: day.title,
          notes: null,
        })),
      )
      .returning({
        id: tripDays.id,
        dayNumber: tripDays.dayNumber,
      });

    const sourceDayNumberById = new Map(days.map((d) => [d.id, d.dayNumber]));
    const newDayIdByNumber = new Map(
      insertedDays.map((d) => [d.dayNumber, d.id]),
    );

    const itemsToInsert = scheduledItems
      .map((item) => {
        if (!item.tripDayId) return null;
        const dayNumber = sourceDayNumberById.get(item.tripDayId);
        if (dayNumber === undefined) return null;
        const targetDayId = newDayIdByNumber.get(dayNumber);
        if (!targetDayId) return null;

        let targetSpanEndDayId: string | null = null;
        if (item.spanEndDayId) {
          const endDayNumber = sourceDayNumberById.get(item.spanEndDayId);
          if (endDayNumber !== undefined && endDayNumber > dayNumber) {
            targetSpanEndDayId = newDayIdByNumber.get(endDayNumber) ?? null;
          }
        }

        const isPlanB = targetSpanEndDayId ? false : Boolean(item.isPlanB);

        return {
          tripId: createdTrip.id,
          tripDayId: targetDayId,
          spanEndDayId: targetSpanEndDayId,
          status: "scheduled" as const,
          bookingStatus: item.bookingStatus,
          isPlanB,
          category: item.category,
          title: item.title,
          startTime: item.startTime,
          endTime: item.endTime,
          locationName: item.locationName,
          address: item.address,
          localName: item.localName,
          localAddress: item.localAddress,
          localPhone:
            item.localPhone && isValidLocalPhone(item.localPhone)
              ? item.localPhone
              : null,
          mapUrl:
            item.mapUrl && isSafeHttpUrl(item.mapUrl) ? item.mapUrl : null,
          lat: item.lat,
          lng: item.lng,
          transitMeta: item.transitMeta,
          sortOrder: item.sortOrder,
          notes: null,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (itemsToInsert.length > 0) {
      await tx.insert(itineraryItems).values(itemsToInsert);
    }

    if (input.includePins && pins.length > 0) {
      await tx.insert(tripPins).values(
        pins.map((pin) => ({
          tripId: createdTrip.id,
          label: pin.label,
          category: pin.category,
          lat: pin.lat,
          lng: pin.lng,
          note: pin.note,
        })),
      );
    }

    if (input.includeBudgetStructure && rates.length > 0) {
      await tx.insert(tripExchangeRates).values(
        rates.map((rate) => ({
          tripId: createdTrip.id,
          currency: rate.currency,
          rateToBaseMicros: rate.rateToBaseMicros,
        })),
      );
    }

    if (input.includeSharedPacking && sharedPacking.length > 0) {
      await tx.insert(packingItems).values(
        sharedPacking.map((item, idx) => ({
          tripId: createdTrip.id,
          scope: "shared" as const,
          ownerUserId: userId,
          assigneeUserId: null,
          category: item.category,
          title: item.title,
          quantity: item.quantity,
          isChecked: false,
          isTodo: item.isTodo,
          sortOrder: idx,
        })),
      );
    }

    return { trip: createdTrip };
  });
}
