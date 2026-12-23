import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  packingItems,
  tripDays,
  tripExchangeRates,
  tripMembers,
  tripPins,
  tripPublicShares,
  tripTickets,
  tripTransitLegs,
  trips,
  type BarcodeFormat,
  type BookingStatus,
  type EmergencyInfo,
  type ItineraryCategory,
  type QuickLinkItem,
  type TicketStructuredMeta,
  type TicketType,
  type TransitLegMode,
  type TransitMeta,
  type TripPinCategory,
  type ShareViewMode,
} from "@/db/schema";
import { BARCODE_FORMATS } from "@/lib/constants";
import { addDaysToIsoDate, calculateTripDayCount } from "@/lib/date";
import { sanitizeLockedFxRates } from "@/lib/fx";
import {
  generateRawInviteToken,
  hashInviteToken,
  isValidRawInviteTokenFormat,
} from "@/lib/invite-token";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import { isSafeHttpUrl } from "@/lib/maps";
import {
  hashSharePassword,
  signShareUnlockCookie,
  verifySharePassword,
  verifyShareUnlockCookie,
} from "@/lib/share-auth";
import {
  buildDefaultCloneTitle,
  cloneSharedTripSchema,
  updatePublicShareSettingsSchema,
  type CloneSharedTripInput,
  type UpdatePublicShareSettingsInput,
} from "@/lib/validations/share";
import { sanitizeStructuredMeta } from "@/lib/validations/ticket";
import {
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
} from "@/lib/validations/trip";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";
import type { TripRecord } from "./trips";

export interface TripPublicShareSummary {
  id: string;
  cloneCount: number;
  hasPassword: boolean;
  expiresAt: Date | null;
  defaultViewMode: ShareViewMode;
  showSharedTickets: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicShareGateInfo {
  shareId: string;
  requiresPassword: boolean;
  isUnlocked: boolean;
  defaultViewMode: ShareViewMode;
  showSharedTickets: boolean;
  expiresAt: string | null;
}

export interface PublicSharedTripOptions {
  unlockCookieValue?: string | null;
  viewMode?: ShareViewMode;
  now?: Date;
}

export interface PublicSharedDay {
  dayNumber: number;
  title: string | null;
}

export interface PublicSharedItem {
  dayNumber: number;
  spanEndDayNumber: number | null;
  bookingStatus: BookingStatus;
  isPlanB: boolean;
  category: ItineraryCategory;
  title: string;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  address: string | null;
  localName: string | null;
  localAddress: string | null;
  localPhone: string | null;
  mapUrl: string | null;
  lat: number | null;
  lng: number | null;
  transitMeta: TransitMeta | null;
  sortOrder: number;
}

export interface PublicSharedPin {
  id: string;
  label: string;
  category: TripPinCategory;
  lat: number;
  lng: number;
  note: string | null;
}

export interface PublicSharedTicket {
  id: string;
  ticketType: TicketType;
  title: string;
  provider: string | null;
  bookingReference: string | null;
  holderName: string | null;
  eventDate: string | null;
  eventTime: string | null;
  seatOrRefDetail: string | null;
  voucherUrl: string | null;
  qrPayload: string | null;
  barcodeFormat: BarcodeFormat;
  structuredMeta: TicketStructuredMeta | null;
}

export interface PublicSharedTransitLeg {
  dayNumber: number;
  fromSortOrder: number;
  toSortOrder: number;
  mode: TransitLegMode;
  lineName: string | null;
  platform: string | null;
  departureStation: string | null;
  departureStationLocal: string | null;
  arrivalStation: string | null;
  arrivalStationLocal: string | null;
  plannedDepartureTime: string | null;
  plannedArrivalTime: string | null;
  estimatedMinutes: number | null;
  fareNote: string | null;
}

export interface PublicSharedTripData {
  trip: {
    title: string;
    destination: string;
    dayCount: number;
    timezone: string;
    baseCurrency: string;
    centerLat: number | null;
    centerLng: number | null;
    archivedAt: string | null;
    emergencyInfo: EmergencyInfo | null;
    quickLinks: QuickLinkItem[];
  };
  days: PublicSharedDay[];
  items: PublicSharedItem[];
  transitLegs: PublicSharedTransitLeg[];
  pins: PublicSharedPin[];
  sharedTickets: PublicSharedTicket[];
  cloneCount: number;
  shareConfig: {
    defaultViewMode: ShareViewMode;
    effectiveViewMode: ShareViewMode;
    showSharedTickets: boolean;
    expiresAt: string | null;
    hasPassword: boolean;
  };
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

function toPublicShareSummary(row: {
  id: string;
  cloneCount: number;
  passwordHash: string | null;
  expiresAt: Date | null;
  defaultViewMode: ShareViewMode;
  showSharedTickets: boolean;
  createdAt: Date;
  updatedAt: Date;
}): TripPublicShareSummary {
  return {
    id: row.id,
    cloneCount: row.cloneCount,
    hasPassword: Boolean(row.passwordHash),
    expiresAt: row.expiresAt ?? null,
    defaultViewMode: row.defaultViewMode,
    showSharedTickets: row.showSharedTickets,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function assertShareNotExpired(
  expiresAt: Date | null | undefined,
  now: Date = new Date(),
): void {
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    throw new AppError("GONE", "此公開分享連結已過期");
  }
}

function assertShareUnlocked(
  share: { id: string; passwordHash: string | null },
  unlockCookieValue: string | null | undefined,
): void {
  if (!share.passwordHash) {
    return;
  }
  if (!verifyShareUnlockCookie(unlockCookieValue, share.id, share.passwordHash)) {
    throw new AppError("UNAUTHORIZED", "此分享連結受密碼保護，請先輸入通行密碼");
  }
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

export async function getTripPublicShareStatus(
  userId: string,
  tripId: string,
): Promise<{ activeShare: TripPublicShareSummary | null }> {
  await requireTripRole(userId, tripId, ["owner"], { allowArchived: true });
  const db = getDb();

  const [share] = await db
    .select({
      id: tripPublicShares.id,
      cloneCount: tripPublicShares.cloneCount,
      passwordHash: tripPublicShares.passwordHash,
      expiresAt: tripPublicShares.expiresAt,
      defaultViewMode: tripPublicShares.defaultViewMode,
      showSharedTickets: tripPublicShares.showSharedTickets,
      createdAt: tripPublicShares.createdAt,
      updatedAt: tripPublicShares.updatedAt,
    })
    .from(tripPublicShares)
    .where(
      and(
        eq(tripPublicShares.tripId, tripId),
        isNull(tripPublicShares.revokedAt),
      ),
    )
    .limit(1);

  return { activeShare: share ? toPublicShareSummary(share) : null };
}

export async function createOrRotateTripPublicShare(
  userId: string,
  tripId: string,
): Promise<{
  share: TripPublicShareSummary;
  sharePath: string;
  rawToken: string;
}> {
  await requireTripRole(userId, tripId, ["owner"]);
  const db = getDb();

  const rawToken = generateRawInviteToken();
  const tokenHash = hashInviteToken(rawToken);
  const now = new Date();

  const share = await db.transaction(async (tx) => {
    await tx
      .update(tripPublicShares)
      .set({ revokedAt: now, updatedAt: now })
      .where(
        and(
          eq(tripPublicShares.tripId, tripId),
          isNull(tripPublicShares.revokedAt),
        ),
      );

    const [created] = await tx
      .insert(tripPublicShares)
      .values({
        tripId,
        createdByUserId: userId,
        tokenHash,
      })
      .returning({
        id: tripPublicShares.id,
        cloneCount: tripPublicShares.cloneCount,
        passwordHash: tripPublicShares.passwordHash,
        expiresAt: tripPublicShares.expiresAt,
        defaultViewMode: tripPublicShares.defaultViewMode,
        showSharedTickets: tripPublicShares.showSharedTickets,
        createdAt: tripPublicShares.createdAt,
        updatedAt: tripPublicShares.updatedAt,
      });

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立公開分享連結失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "share.created",
      entityType: "share",
      entitySummary: "建立或輪替公開行程分享連結",
    });
    return toPublicShareSummary(created);
  });

  return {
    share,
    sharePath: `/share/${rawToken}`,
    rawToken,
  };
}

export async function updateTripPublicShareSettings(
  userId: string,
  tripId: string,
  rawInput: UpdatePublicShareSettingsInput,
): Promise<{ share: TripPublicShareSummary }> {
  await requireTripRole(userId, tripId, ["owner"]);
  const parsed = updatePublicShareSettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "分享設定格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: tripPublicShares.id,
        passwordHash: tripPublicShares.passwordHash,
      })
      .from(tripPublicShares)
      .where(
        and(
          eq(tripPublicShares.tripId, tripId),
          isNull(tripPublicShares.revokedAt),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "尚未建立啟用中的公開分享連結");
    }

    const updateValues: Partial<typeof tripPublicShares.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.defaultViewMode !== undefined) {
      updateValues.defaultViewMode = input.defaultViewMode;
    }
    if (input.showSharedTickets !== undefined) {
      updateValues.showSharedTickets = input.showSharedTickets;
    }
    if (input.expiresAt !== undefined) {
      updateValues.expiresAt = input.expiresAt;
    }
    if (input.password !== undefined) {
      updateValues.passwordHash =
        input.password && input.password.length > 0
          ? hashSharePassword(input.password)
          : null;
    }

    const [updated] = await tx
      .update(tripPublicShares)
      .set(updateValues)
      .where(eq(tripPublicShares.id, existing.id))
      .returning({
        id: tripPublicShares.id,
        cloneCount: tripPublicShares.cloneCount,
        passwordHash: tripPublicShares.passwordHash,
        expiresAt: tripPublicShares.expiresAt,
        defaultViewMode: tripPublicShares.defaultViewMode,
        showSharedTickets: tripPublicShares.showSharedTickets,
        createdAt: tripPublicShares.createdAt,
        updatedAt: tripPublicShares.updatedAt,
      });

    if (!updated) {
      throw new AppError("INTERNAL_ERROR", "更新公開分享設定失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "share.updated",
      entityType: "share",
      entitySummary: "更新公開分享權限設定（顯示模式／期限／存取保護）",
    });

    return { share: toPublicShareSummary(updated) };
  });
}

export async function revokeTripPublicShare(
  userId: string,
  tripId: string,
): Promise<{ revoked: boolean }> {
  await requireTripRole(userId, tripId, ["owner"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const now = new Date();
    const revokedRows = await tx
      .update(tripPublicShares)
      .set({ revokedAt: now, updatedAt: now })
      .where(
        and(
          eq(tripPublicShares.tripId, tripId),
          isNull(tripPublicShares.revokedAt),
        ),
      )
      .returning({ id: tripPublicShares.id });

    if (revokedRows.length > 0) {
      await touchTripUpdatedAt(tx, tripId);
      await recordTripActivity(tx, {
        tripId,
        actorUserId: userId,
        actionType: "share.revoked",
        entityType: "share",
        entitySummary: "停用公開行程分享連結",
      });
    }

    return { revoked: revokedRows.length > 0 };
  });
}

async function findActiveShareRow(tx: DbExecutor, rawToken: string) {
  if (!isValidRawInviteTokenFormat(rawToken)) {
    throw new AppError("NOT_FOUND", "此公開分享連結無效或已停用");
  }

  const tokenHash = hashInviteToken(rawToken);
  const [share] = await tx
    .select({
      id: tripPublicShares.id,
      tripId: tripPublicShares.tripId,
      cloneCount: tripPublicShares.cloneCount,
      passwordHash: tripPublicShares.passwordHash,
      expiresAt: tripPublicShares.expiresAt,
      defaultViewMode: tripPublicShares.defaultViewMode,
      showSharedTickets: tripPublicShares.showSharedTickets,
    })
    .from(tripPublicShares)
    .where(
      and(
        eq(tripPublicShares.tokenHash, tokenHash),
        isNull(tripPublicShares.revokedAt),
      ),
    )
    .limit(1);

  if (!share) {
    throw new AppError("NOT_FOUND", "此公開分享連結無效或已停用");
  }

  return share;
}

export async function getPublicShareGateInfo(
  rawToken: string,
  unlockCookieValue?: string | null,
  now: Date = new Date(),
): Promise<PublicShareGateInfo> {
  const db = getDb();
  const share = await findActiveShareRow(db, rawToken);
  assertShareNotExpired(share.expiresAt, now);

  const requiresPassword = Boolean(share.passwordHash);
  const isUnlocked = !requiresPassword
    ? true
    : verifyShareUnlockCookie(unlockCookieValue, share.id, share.passwordHash);

  return {
    shareId: share.id,
    requiresPassword,
    isUnlocked,
    defaultViewMode: share.defaultViewMode,
    showSharedTickets: share.showSharedTickets,
    expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
  };
}

export async function verifyPublicSharePassword(
  rawToken: string,
  plainPassword: string,
  now: Date = new Date(),
): Promise<{ shareId: string; unlockCookieValue: string }> {
  const db = getDb();
  const share = await findActiveShareRow(db, rawToken);
  assertShareNotExpired(share.expiresAt, now);

  if (!share.passwordHash) {
    return { shareId: share.id, unlockCookieValue: "" };
  }

  if (!verifySharePassword(plainPassword, share.passwordHash)) {
    throw new AppError("UNAUTHORIZED", "通行密碼不正確，請重新輸入");
  }

  return {
    shareId: share.id,
    unlockCookieValue: signShareUnlockCookie(share.id, share.passwordHash),
  };
}

async function loadActiveShareAndTemplate(
  tx: DbExecutor,
  rawToken: string,
  options?: PublicSharedTripOptions,
) {
  const share = await findActiveShareRow(tx, rawToken);
  assertShareNotExpired(share.expiresAt, options?.now);
  assertShareUnlocked(share, options?.unlockCookieValue);

  const effectiveViewMode: ShareViewMode =
    options?.viewMode ?? share.defaultViewMode;
  const shouldFetchSharedTickets =
    effectiveViewMode !== "companion" || share.showSharedTickets;

  const [[trip], days, scheduledItems, pins, transitLegRows, sharedTicketRows] =
    await Promise.all([
      tx
        .select({
          title: trips.title,
          destination: trips.destination,
          startDate: trips.startDate,
          endDate: trips.endDate,
          timezone: trips.timezone,
          baseCurrency: trips.baseCurrency,
          centerLat: trips.centerLat,
          centerLng: trips.centerLng,
          archivedAt: trips.archivedAt,
          budgetLimitMinor: trips.budgetLimitMinor,
          lockedFxRates: trips.lockedFxRates,
          emergencyInfo: trips.emergencyInfo,
          quickLinks: trips.quickLinks,
        })
        .from(trips)
        .where(eq(trips.id, share.tripId))
        .limit(1),
      tx
        .select({
          id: tripDays.id,
          dayNumber: tripDays.dayNumber,
          title: tripDays.title,
        })
        .from(tripDays)
        .where(eq(tripDays.tripId, share.tripId))
        .orderBy(asc(tripDays.dayNumber)),
      tx
        .select({
          id: itineraryItems.id,
          tripDayId: itineraryItems.tripDayId,
          spanEndDayId: itineraryItems.spanEndDayId,
          bookingStatus: itineraryItems.bookingStatus,
          isPlanB: itineraryItems.isPlanB,
          category: itineraryItems.category,
          title: itineraryItems.title,
          startTime: itineraryItems.startTime,
          endTime: itineraryItems.endTime,
          locationName: itineraryItems.locationName,
          address: itineraryItems.address,
          localName: itineraryItems.localName,
          localAddress: itineraryItems.localAddress,
          localPhone: itineraryItems.localPhone,
          mapUrl: itineraryItems.mapUrl,
          lat: itineraryItems.lat,
          lng: itineraryItems.lng,
          transitMeta: itineraryItems.transitMeta,
          sortOrder: itineraryItems.sortOrder,
        })
        .from(itineraryItems)
        .where(
          and(
            eq(itineraryItems.tripId, share.tripId),
            eq(itineraryItems.status, "scheduled"),
          ),
        )
        .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
      tx
        .select({
          id: tripPins.id,
          label: tripPins.label,
          category: tripPins.category,
          lat: tripPins.lat,
          lng: tripPins.lng,
          note: tripPins.note,
        })
        .from(tripPins)
        .where(eq(tripPins.tripId, share.tripId))
        .orderBy(asc(tripPins.createdAt), asc(tripPins.label)),
      tx
        .select({
          fromItemId: tripTransitLegs.fromItemId,
          toItemId: tripTransitLegs.toItemId,
          mode: tripTransitLegs.mode,
          lineName: tripTransitLegs.lineName,
          platform: tripTransitLegs.platform,
          departureStation: tripTransitLegs.departureStation,
          departureStationLocal: tripTransitLegs.departureStationLocal,
          arrivalStation: tripTransitLegs.arrivalStation,
          arrivalStationLocal: tripTransitLegs.arrivalStationLocal,
          plannedDepartureTime: tripTransitLegs.plannedDepartureTime,
          plannedArrivalTime: tripTransitLegs.plannedArrivalTime,
          estimatedMinutes: tripTransitLegs.estimatedMinutes,
          fareNote: tripTransitLegs.fareNote,
        })
        .from(tripTransitLegs)
        .where(eq(tripTransitLegs.tripId, share.tripId)),
      shouldFetchSharedTickets
        ? tx
            .select({
              id: tripTickets.id,
              ticketType: tripTickets.ticketType,
              title: tripTickets.title,
              provider: tripTickets.provider,
              bookingReference: tripTickets.bookingReference,
              holderName: tripTickets.holderName,
              eventDate: tripTickets.eventDate,
              eventTime: tripTickets.eventTime,
              seatOrRefDetail: tripTickets.seatOrRefDetail,
              voucherUrl: tripTickets.voucherUrl,
              qrPayload: tripTickets.qrPayload,
              barcodeFormat: tripTickets.barcodeFormat,
              structuredMeta: tripTickets.structuredMeta,
            })
            .from(tripTickets)
            .where(
              and(
                eq(tripTickets.tripId, share.tripId),
                eq(tripTickets.visibility, "shared"),
              ),
            )
            .orderBy(
              sql`${tripTickets.eventDate} ASC NULLS LAST`,
              sql`${tripTickets.eventTime} ASC NULLS LAST`,
              desc(tripTickets.createdAt),
            )
        : Promise.resolve([]),
    ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "此公開分享連結無效或已停用");
  }

  return {
    share,
    effectiveViewMode,
    trip,
    days,
    scheduledItems,
    pins,
    transitLegRows,
    sharedTicketRows,
  };
}

export async function getPublicSharedTripByToken(
  rawToken: string,
  options?: PublicSharedTripOptions,
): Promise<PublicSharedTripData> {
  const db = getDb();
  const {
    share,
    effectiveViewMode,
    trip,
    days,
    scheduledItems,
    pins,
    transitLegRows,
    sharedTicketRows,
  } = await loadActiveShareAndTemplate(db, rawToken, options);

  const dayNumberById = new Map(days.map((d) => [d.id, d.dayNumber]));
  const dayCount =
    days.length > 0
      ? days.length
      : calculateTripDayCount(trip.startDate, trip.endDate);

  const publicItems: PublicSharedItem[] = [];
  for (const item of scheduledItems) {
    if (!item.tripDayId) continue;
    const dayNumber = dayNumberById.get(item.tripDayId);
    if (dayNumber === undefined) continue;
    const spanEndDayNumber = item.spanEndDayId
      ? (dayNumberById.get(item.spanEndDayId) ?? null)
      : null;
    const validPhone =
      item.localPhone && isValidLocalPhone(item.localPhone)
        ? item.localPhone
        : null;

    publicItems.push({
      dayNumber,
      spanEndDayNumber:
        spanEndDayNumber && spanEndDayNumber > dayNumber
          ? spanEndDayNumber
          : null,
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
      localPhone: validPhone,
      mapUrl: item.mapUrl && isSafeHttpUrl(item.mapUrl) ? item.mapUrl : null,
      lat: item.lat,
      lng: item.lng,
      transitMeta: item.transitMeta,
      sortOrder: item.sortOrder,
    });
  }

  const publicSharedTickets: PublicSharedTicket[] = sharedTicketRows.map(
    (ticket) => ({
      id: ticket.id,
      ticketType: ticket.ticketType,
      title: ticket.title,
      provider: ticket.provider,
      bookingReference: ticket.bookingReference,
      holderName: ticket.holderName,
      eventDate: ticket.eventDate,
      eventTime: ticket.eventTime,
      seatOrRefDetail: ticket.seatOrRefDetail,
      voucherUrl:
        ticket.voucherUrl && isSafeHttpUrl(ticket.voucherUrl)
          ? ticket.voucherUrl
          : null,
      qrPayload: ticket.qrPayload,
      barcodeFormat: BARCODE_FORMATS.includes(ticket.barcodeFormat)
        ? ticket.barcodeFormat
        : "qr",
      structuredMeta: sanitizeStructuredMeta(ticket.structuredMeta),
    }),
  );

  const mainItemMetaById = new Map<
    string,
    { dayNumber: number; sortOrder: number }
  >();
  for (const item of scheduledItems) {
    if (!item.tripDayId || item.isPlanB || item.spanEndDayId) continue;
    const dayNumber = dayNumberById.get(item.tripDayId);
    if (dayNumber === undefined) continue;
    mainItemMetaById.set(item.id, { dayNumber, sortOrder: item.sortOrder });
  }

  // Strictly omit private `note`, `backup*` times, and internal DB IDs on public share pages.
  const publicTransitLegs: PublicSharedTransitLeg[] = [];
  for (const leg of transitLegRows) {
    const fromMeta = mainItemMetaById.get(leg.fromItemId);
    const toMeta = mainItemMetaById.get(leg.toItemId);
    if (!fromMeta || !toMeta || fromMeta.dayNumber !== toMeta.dayNumber) {
      continue;
    }
    publicTransitLegs.push({
      dayNumber: fromMeta.dayNumber,
      fromSortOrder: fromMeta.sortOrder,
      toSortOrder: toMeta.sortOrder,
      mode: leg.mode,
      lineName: leg.lineName,
      platform: leg.platform,
      departureStation: leg.departureStation,
      departureStationLocal: leg.departureStationLocal,
      arrivalStation: leg.arrivalStation,
      arrivalStationLocal: leg.arrivalStationLocal,
      plannedDepartureTime: leg.plannedDepartureTime,
      plannedArrivalTime: leg.plannedArrivalTime,
      estimatedMinutes: leg.estimatedMinutes,
      fareNote: leg.fareNote,
    });
  }

  return {
    trip: {
      title: trip.title,
      destination: trip.destination,
      dayCount,
      timezone: trip.timezone,
      baseCurrency: trip.baseCurrency,
      centerLat: trip.centerLat,
      centerLng: trip.centerLng,
      archivedAt: trip.archivedAt ? trip.archivedAt.toISOString() : null,
      emergencyInfo: sanitizeEmergencyInfo(trip.emergencyInfo),
      quickLinks: sanitizeQuickLinks(trip.quickLinks),
    },
    days: days.map((d) => ({
      dayNumber: d.dayNumber,
      title: d.title,
    })),
    items: publicItems,
    transitLegs: publicTransitLegs,
    pins,
    sharedTickets: publicSharedTickets,
    cloneCount: share.cloneCount,
    shareConfig: {
      defaultViewMode: share.defaultViewMode,
      effectiveViewMode,
      showSharedTickets: share.showSharedTickets,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      hasPassword: Boolean(share.passwordHash),
    },
  };
}

export async function clonePublicSharedTrip(
  userId: string,
  rawToken: string,
  rawInput: CloneSharedTripInput,
  options?: Pick<PublicSharedTripOptions, "unlockCookieValue" | "now">,
): Promise<{ trip: TripRecord }> {
  const parsed = cloneSharedTripSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "複製參數格式無效",
    );
  }
  const input = parsed.data;
  const db = getDb();

  return db.transaction(async (tx) => {
    const { share, trip: sourceTrip, days, scheduledItems, pins } =
      await loadActiveShareAndTemplate(tx, rawToken, options);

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
      throw new AppError("INTERNAL_ERROR", "複製旅程失敗");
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

    if (input.includeBudgetStructure) {
      const sourceRates = await tx
        .select()
        .from(tripExchangeRates)
        .where(eq(tripExchangeRates.tripId, share.tripId));
      if (sourceRates.length > 0) {
        await tx.insert(tripExchangeRates).values(
          sourceRates.map((rate) => ({
            tripId: createdTrip.id,
            currency: rate.currency,
            rateToBaseMicros: rate.rateToBaseMicros,
          })),
        );
      }
    }

    if (input.includeSharedPacking) {
      const sharedPacking = await tx
        .select()
        .from(packingItems)
        .where(
          and(
            eq(packingItems.tripId, share.tripId),
            eq(packingItems.scope, "shared"),
          ),
        )
        .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt));

      if (sharedPacking.length > 0) {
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
            dueDate: null,
            sortOrder: idx,
          })),
        );
      }
    }

    const [updatedShare] = await tx
      .update(tripPublicShares)
      .set({
        cloneCount: sql`${tripPublicShares.cloneCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tripPublicShares.id, share.id),
          isNull(tripPublicShares.revokedAt),
        ),
      )
      .returning({ id: tripPublicShares.id });

    if (!updatedShare) {
      throw new AppError("NOT_FOUND", "此公開分享連結無效或已停用");
    }

    return { trip: createdTrip };
  });
}
