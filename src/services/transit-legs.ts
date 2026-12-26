import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { itineraryItems, trips, tripTransitLegs } from "@/db/schema";
import type { DayTimeOverlap } from "@/lib/schedule-shift";
import {
  computeAutoEstimatedMinutes,
  computeBackupDelayMinutes,
} from "@/lib/transit-assistant";
import {
  applyBackupTransitLegSchema,
  upsertTransitLegSchema,
  type ApplyBackupTransitLegInput,
  type UpsertTransitLegInput,
} from "@/lib/validations/transit-legs";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import {
  shiftTripDayScheduleInTx,
  type ItineraryItemRecord,
} from "./itinerary";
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

export type TripTransitLegRecord = typeof tripTransitLegs.$inferSelect;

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

export async function listTripTransitLegs(
  userId: string,
  tripId: string,
): Promise<TripTransitLegRecord[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  return db
    .select()
    .from(tripTransitLegs)
    .where(eq(tripTransitLegs.tripId, tripId))
    .orderBy(asc(tripTransitLegs.createdAt), asc(tripTransitLegs.id));
}

export async function upsertTripTransitLeg(
  userId: string,
  tripId: string,
  rawInput: UpsertTransitLegInput,
): Promise<TripTransitLegRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    upsertTransitLegSchema,
    rawInput,
    "交通銜接資訊格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const ownedItems = await tx
      .select({
        id: itineraryItems.id,
        title: itineraryItems.title,
      })
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          inArray(itineraryItems.id, [input.fromItemId, input.toItemId]),
        ),
      );

    if (ownedItems.length !== 2) {
      throw new AppError("NOT_FOUND", "找不到指定的出發或抵達行程項目");
    }

    const fromItem = ownedItems.find((i) => i.id === input.fromItemId)!;
    const toItem = ownedItems.find((i) => i.id === input.toItemId)!;

    const derivedEstimatedMinutes =
      input.estimatedMinutes ??
      computeAutoEstimatedMinutes(
        input.plannedDepartureTime,
        input.plannedArrivalTime,
      );

    const now = new Date();
    const [upserted] = await tx
      .insert(tripTransitLegs)
      .values({
        tripId,
        fromItemId: input.fromItemId,
        toItemId: input.toItemId,
        mode: input.mode,
        lineName: input.lineName,
        platform: input.platform,
        departureStation: input.departureStation,
        departureStationLocal: input.departureStationLocal,
        arrivalStation: input.arrivalStation,
        arrivalStationLocal: input.arrivalStationLocal,
        plannedDepartureTime: input.plannedDepartureTime,
        plannedArrivalTime: input.plannedArrivalTime,
        backupDepartureTime: input.backupDepartureTime,
        backupArrivalTime: input.backupArrivalTime,
        estimatedMinutes: derivedEstimatedMinutes,
        fareNote: input.fareNote,
        note: input.note,
      })
      .onConflictDoUpdate({
        target: [
          tripTransitLegs.tripId,
          tripTransitLegs.fromItemId,
          tripTransitLegs.toItemId,
        ],
        set: {
          mode: input.mode,
          lineName: input.lineName,
          platform: input.platform,
          departureStation: input.departureStation,
          departureStationLocal: input.departureStationLocal,
          arrivalStation: input.arrivalStation,
          arrivalStationLocal: input.arrivalStationLocal,
          plannedDepartureTime: input.plannedDepartureTime,
          plannedArrivalTime: input.plannedArrivalTime,
          backupDepartureTime: input.backupDepartureTime,
          backupArrivalTime: input.backupArrivalTime,
          estimatedMinutes: derivedEstimatedMinutes,
          fareNote: input.fareNote,
          note: input.note,
          updatedAt: now,
        },
      })
      .returning();

    if (!upserted) {
      throw new AppError("INTERNAL_ERROR", "儲存交通銜接資訊失敗");
    }

    await tx
      .update(trips)
      .set({ updatedAt: now })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "transit_leg.upserted",
      entityType: "item",
      entitySummary: `更新交通銜接「${fromItem.title} → ${toItem.title}」${
        input.lineName ? `（${input.lineName}）` : ""
      }`,
    });

    return upserted;
  });
}

export async function deleteTripTransitLeg(
  userId: string,
  tripId: string,
  legId: string,
): Promise<{ deletedLegId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripTransitLegs)
      .where(
        and(
          eq(tripTransitLegs.id, legId),
          eq(tripTransitLegs.tripId, tripId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的交通銜接紀錄");
    }

    await tx
      .delete(tripTransitLegs)
      .where(
        and(
          eq(tripTransitLegs.id, legId),
          eq(tripTransitLegs.tripId, tripId),
        ),
      );

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "transit_leg.deleted",
      entityType: "item",
      entitySummary: `移除交通銜接班次紀錄${
        existing.lineName ? `（${existing.lineName}）` : ""
      }`,
    });

    return { deletedLegId: legId };
  });
}

export interface ApplyBackupTransitLegResult {
  leg: TripTransitLegRecord;
  deltaMinutes: number;
  shifted: boolean;
  trip: TripRecord;
  day: TripDayRecord | null;
  items: ItineraryItemRecord[];
  updatedItems: ItineraryItemRecord[];
  skippedLockedIds: string[];
  cappedItemIds: string[];
  cappedAtEndOfDay: boolean;
  overlaps: DayTimeOverlap[];
}

export async function applyBackupTransitLeg(
  userId: string,
  tripId: string,
  legId: string,
  rawInput: ApplyBackupTransitLegInput = {},
  options?: NotificationDispatchOptions,
): Promise<ApplyBackupTransitLegResult> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    applyBackupTransitLegSchema,
    rawInput ?? {},
    "改搭下一班參數格式無效",
  );
  const expectedTripVersion =
    input.expectedTripVersion ?? input.expectedDayVersion;
  const expectedItemVersions =
    input.expectedItemVersions ?? input.expectedVersions;
  const shouldShiftFollowing = input.shiftFollowing ?? true;

  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const result = await db.transaction(async (tx) => {
    const [leg] = await tx
      .select()
      .from(tripTransitLegs)
      .where(
        and(
          eq(tripTransitLegs.id, legId),
          eq(tripTransitLegs.tripId, tripId),
        ),
      )
      .limit(1);

    if (!leg) {
      throw new AppError("NOT_FOUND", "找不到指定的交通銜接紀錄");
    }

    const deltaMinutes = computeBackupDelayMinutes(leg);
    if (deltaMinutes === null || deltaMinutes <= 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "此班次尚未設定有效的備用下一班時間（延誤分鐘數須大於 0）",
      );
    }

    const [toItem] = await tx
      .select()
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.id, leg.toItemId),
          eq(itineraryItems.tripId, tripId),
        ),
      )
      .limit(1);

    if (!toItem) {
      throw new AppError("NOT_FOUND", "找不到對應的抵達行程項目");
    }

    const nextPlannedDepartureTime =
      leg.backupDepartureTime ?? leg.plannedDepartureTime;
    const nextPlannedArrivalTime =
      leg.backupArrivalTime ?? leg.plannedArrivalTime;
    const nextEstimatedMinutes =
      computeAutoEstimatedMinutes(
        nextPlannedDepartureTime,
        nextPlannedArrivalTime,
      ) ?? leg.estimatedMinutes;

    const now = new Date();
    const [updatedLeg] = await tx
      .update(tripTransitLegs)
      .set({
        plannedDepartureTime: nextPlannedDepartureTime,
        plannedArrivalTime: nextPlannedArrivalTime,
        backupDepartureTime: null,
        backupArrivalTime: null,
        estimatedMinutes: nextEstimatedMinutes,
        updatedAt: now,
      })
      .where(
        and(
          eq(tripTransitLegs.id, legId),
          eq(tripTransitLegs.tripId, tripId),
        ),
      )
      .returning();

    if (!updatedLeg) {
      throw new AppError("INTERNAL_ERROR", "更新備用班次失敗");
    }

    const canRippleShift =
      shouldShiftFollowing &&
      toItem.status === "scheduled" &&
      toItem.tripDayId !== null &&
      !toItem.isPlanB &&
      toItem.spanEndDayId === null;

    if (canRippleShift && toItem.tripDayId) {
      const shiftResult = await shiftTripDayScheduleInTx(tx, {
        userId,
        tripId,
        dayIdOrNumber: toItem.tripDayId,
        startItemId: toItem.id,
        deltaMinutes,
        expectedTripVersion,
        expectedItemVersions,
        activityActionType: "transit_leg.backup_applied",
        activitySummaryOverride: `改搭下一班${
          leg.lineName ? `「${leg.lineName}」` : ""
        }，從「${toItem.title}」起延誤順延 +${deltaMinutes} 分鐘`,
      });

      const ctx = await loadNotificationContext(tx, tripId, userId);
      const content = buildSanitizedNotificationContent({
        type: "itinerary_updated",
        tripId,
        tripTitle: shiftResult.trip.title ?? ctx.tripTitle,
        actorName: ctx.actorName,
        action: "backup_transit",
        dayNumber: shiftResult.day.dayNumber,
      });
      const emitted = await emitTripNotifications({
        tripId,
        actorUserId: userId,
        ...content,
        tx,
      });
      pendingPushItems = emitted.pendingPushItems;

      return {
        leg: updatedLeg,
        deltaMinutes,
        shifted: true,
        trip: shiftResult.trip,
        day: shiftResult.day,
        items: shiftResult.items,
        updatedItems: shiftResult.updatedItems,
        skippedLockedIds: shiftResult.skippedLockedIds,
        cappedItemIds: shiftResult.cappedItemIds,
        cappedAtEndOfDay: shiftResult.cappedAtEndOfDay,
        overlaps: shiftResult.overlaps,
      };
    }

    // No following shift: still enforce optimistic lock on trip.version and bump it atomically.
    const [trip] = await tx
      .select()
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);

    if (!trip) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    if (expectedTripVersion !== undefined && trip.version !== expectedTripVersion) {
      throw new AppError(
        "CONFLICT",
        "另一位旅伴剛更新了旅程或行程時間，請先重新載入後再試",
        { details: { latestTrip: trip } },
      );
    }

    const [updatedTrip] = await tx
      .update(trips)
      .set({
        version: sql`${trips.version} + 1`,
        updatedAt: now,
      })
      .where(
        expectedTripVersion !== undefined
          ? and(eq(trips.id, tripId), eq(trips.version, expectedTripVersion))
          : eq(trips.id, tripId),
      )
      .returning();

    if (!updatedTrip) {
      throw new AppError(
        "CONFLICT",
        "旅程版本已更新，本次改搭下一班已安全取消",
      );
    }

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "transit_leg.backup_applied",
      entityType: "item",
      entitySummary: `改搭下一班${
        leg.lineName ? `「${leg.lineName}」` : ""
      }（未順延後續行程，班次延後 +${deltaMinutes} 分鐘）`,
    });

    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "itinerary_updated",
      tripId,
      tripTitle: updatedTrip.title ?? ctx.tripTitle,
      actorName: ctx.actorName,
      action: "backup_transit",
      dayNumber: null,
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    return {
      leg: updatedLeg,
      deltaMinutes,
      shifted: false,
      trip: updatedTrip,
      day: null,
      items: [],
      updatedItems: [],
      skippedLockedIds: [],
      cappedItemIds: [],
      cappedAtEndOfDay: false,
      overlaps: [],
    };
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return result;
}
