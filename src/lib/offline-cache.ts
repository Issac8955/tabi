import {
  BARCODE_FORMATS,
  BOOKING_STATUS_VALUES,
  PACKING_CATEGORIES,
  PACKING_SCOPES,
  TRANSIT_MODES,
  type BarcodeFormat,
  type BookingStatus,
  type PackingCategory,
  type PackingScope,
  type TransitMeta,
  type TransitMode,
  type TripRole,
} from "@/db/schema";
import { sanitizeLockedFxRates } from "@/lib/fx";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import { isSafeHttpUrl, isValidCoordinates } from "@/lib/maps";
import { sanitizeStructuredMeta } from "@/lib/validations/ticket";
import {
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
} from "@/lib/validations/trip";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripExpensesOverview } from "@/services/expenses";
import type { PackingItemDetail } from "@/services/packing";
import type { TicketDetail } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

export const OFFLINE_CACHE_VERSION = 1 as const;
export const OFFLINE_IDB_NAME = "tabi-offline-v1";
export const OFFLINE_IDB_VERSION = 1;
export const OFFLINE_LOCAL_STORAGE_PREFIX = "tabi:offline:";
export const OFFLINE_CACHE_STORAGE_PREFIX = "tabi-";

export type StorageLike = Pick<
  Storage,
  "length" | "key" | "getItem" | "setItem" | "removeItem"
>;

const IDB_META_STORE = "meta";
const IDB_SNAPSHOT_STORE = "snapshots";
const META_ACTIVE_USER_KEY = "active_user_id";
const LS_ACTIVE_USER_KEY = `${OFFLINE_LOCAL_STORAGE_PREFIX}v1:active-user`;
const LS_SNAPSHOT_PREFIX = `${OFFLINE_LOCAL_STORAGE_PREFIX}v1:snapshot:`;

export interface OfflineExpensesSummary {
  baseCurrency: string;
  totalBaseMinor: number;
  budgetLimitMinor: number | null;
  groupExpenseCount: number;
  personalExpenseCount: number;
  myTotalBaseMinor: number;
  mySharedBaseMinor: number;
  myPersonalBaseMinor: number;
  subtotalsByCurrency: Array<{ currency: string; totalMinor: number }>;
  currencySettlements: Array<{
    currency: string;
    totalMinor: number;
    settledTotalMinor: number;
    hasOverpayment: boolean;
    transfers: Array<{
      fromUserName: string;
      toUserName: string;
      amountMinor: number;
      approxBaseMinor: number | null;
    }>;
  }>;
}

export interface OfflineTripSnapshot {
  version: 1;
  userId: string;
  tripId: string;
  trip: TripRecord;
  role: TripRole;
  days: TripDayRecord[];
  items: ItineraryItemRecord[];
  tickets: TicketDetail[];
  packingItems: PackingItemDetail[];
  expensesSummary: OfflineExpensesSummary | null;
  hasItinerary: boolean;
  hasTickets: boolean;
  hasPacking: boolean;
  hasExpensesSummary: boolean;
  syncedAt: string;
}

export interface OfflineSnapshotStore {
  getActiveUserId(): Promise<string | null>;
  setActiveUserId(userId: string): Promise<void>;
  getSnapshot(
    userId: string,
    tripId: string,
  ): Promise<OfflineTripSnapshot | null>;
  putSnapshot(snapshot: OfflineTripSnapshot): Promise<void>;
  listUserSnapshots(userId: string): Promise<OfflineTripSnapshot[]>;
  clearAll(): Promise<void>;
}

function toValidDate(value: Date | string | null | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getTime());
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date(0);
}

function makeSnapshotKey(userId: string, tripId: string): string {
  return `${userId}::${tripId}`;
}

function sanitizeTransitMeta(raw: unknown): TransitMeta | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const mode = TRANSIT_MODES.includes(obj.mode as TransitMode)
    ? (obj.mode as TransitMode)
    : null;
  if (!mode) {
    return null;
  }
  const cleanStr = (v: unknown, maxLen: number) =>
    typeof v === "string" && v.trim().length > 0 ? v.trim().slice(0, maxLen) : null;
  const durationMinutes =
    typeof obj.durationMinutes === "number" &&
    Number.isInteger(obj.durationMinutes) &&
    obj.durationMinutes > 0
      ? obj.durationMinutes
      : null;
  const fareAmount =
    typeof obj.fareAmount === "number" &&
    Number.isFinite(obj.fareAmount) &&
    obj.fareAmount >= 0
      ? obj.fareAmount
      : null;
  const fareCurrency =
    typeof obj.fareCurrency === "string" && /^[A-Z]{3}$/.test(obj.fareCurrency.trim().toUpperCase())
      ? obj.fareCurrency.trim().toUpperCase()
      : null;

  return {
    mode,
    lineName: cleanStr(obj.lineName, 80),
    platformOrGate: cleanStr(obj.platformOrGate, 40),
    durationMinutes,
    fareAmount,
    fareCurrency,
    contactNote: cleanStr(obj.contactNote, 200),
  };
}

export function sanitizeTripRecord(raw: TripRecord): TripRecord {
  const hasValidCenter = isValidCoordinates(raw.centerLat, raw.centerLng);
  return {
    id: String(raw.id),
    title: String(raw.title),
    destination: String(raw.destination),
    startDate: String(raw.startDate),
    endDate: String(raw.endDate),
    timezone: String(raw.timezone),
    baseCurrency: String(raw.baseCurrency),
    centerLat: hasValidCenter ? (raw.centerLat as number) : null,
    centerLng: hasValidCenter ? (raw.centerLng as number) : null,
    emergencyInfo: sanitizeEmergencyInfo(raw.emergencyInfo),
    quickLinks: sanitizeQuickLinks(raw.quickLinks),
    lockedFxRates: sanitizeLockedFxRates(raw.lockedFxRates, raw.baseCurrency),
    budgetLimitMinor:
      typeof raw.budgetLimitMinor === "number" &&
      Number.isInteger(raw.budgetLimitMinor) &&
      raw.budgetLimitMinor >= 0
        ? raw.budgetLimitMinor
        : null,
    archivedAt:
      raw.archivedAt instanceof Date
        ? raw.archivedAt
        : typeof raw.archivedAt === "string" &&
            !Number.isNaN(Date.parse(raw.archivedAt))
          ? new Date(raw.archivedAt)
          : null,
    version:
      typeof raw.version === "number" &&
      Number.isInteger(raw.version) &&
      raw.version >= 1
        ? raw.version
        : 1,
    createdAt: toValidDate(raw.createdAt),
    updatedAt: toValidDate(raw.updatedAt),
  };
}

export function sanitizeTripDayRecord(raw: TripDayRecord): TripDayRecord {
  return {
    id: String(raw.id),
    tripId: String(raw.tripId),
    dayNumber: Number(raw.dayNumber),
    title: raw.title ?? null,
    notes: raw.notes ?? null,
    createdAt: toValidDate(raw.createdAt),
    updatedAt: toValidDate(raw.updatedAt),
  };
}

export function sanitizeItineraryItemRecord(
  raw: ItineraryItemRecord,
): ItineraryItemRecord {
  const safeMapUrl =
    raw.mapUrl && isSafeHttpUrl(raw.mapUrl) ? raw.mapUrl : null;
  const safeBookingStatus: BookingStatus = BOOKING_STATUS_VALUES.includes(
    raw.bookingStatus as BookingStatus,
  )
    ? (raw.bookingStatus as BookingStatus)
    : "unbooked";
  const safeLocalPhone =
    typeof raw.localPhone === "string" && isValidLocalPhone(raw.localPhone)
      ? raw.localPhone.trim()
      : null;

  return {
    id: String(raw.id),
    tripId: String(raw.tripId),
    tripDayId: raw.tripDayId ?? null,
    spanEndDayId: raw.spanEndDayId ?? null,
    status: raw.status,
    bookingStatus: safeBookingStatus,
    isPlanB: Boolean(raw.isPlanB),
    isTimeLocked: Boolean(raw.isTimeLocked),
    arrivedAt: raw.arrivedAt ? toValidDate(raw.arrivedAt) : null,
    category: raw.category,
    title: String(raw.title),
    startTime: raw.startTime ?? null,
    endTime: raw.endTime ?? null,
    locationName: raw.locationName ?? null,
    address: raw.address ?? null,
    localName: raw.localName ?? null,
    localAddress: raw.localAddress ?? null,
    localPhone: safeLocalPhone,
    mapUrl: safeMapUrl,
    lat: typeof raw.lat === "number" && Number.isFinite(raw.lat) ? raw.lat : null,
    lng: typeof raw.lng === "number" && Number.isFinite(raw.lng) ? raw.lng : null,
    transitMeta: sanitizeTransitMeta(raw.transitMeta),
    sortOrder: Number(raw.sortOrder),
    notes: raw.notes ?? null,
    version:
      typeof raw.version === "number" &&
      Number.isInteger(raw.version) &&
      raw.version >= 1
        ? raw.version
        : 1,
    createdAt: toValidDate(raw.createdAt),
    updatedAt: toValidDate(raw.updatedAt),
  };
}

export function sanitizeTicketDetail(raw: TicketDetail): TicketDetail {
  const safeVoucherUrl =
    raw.voucherUrl && isSafeHttpUrl(raw.voucherUrl) ? raw.voucherUrl : null;
  return {
    id: String(raw.id),
    tripId: String(raw.tripId),
    itineraryItemId: raw.itineraryItemId ?? null,
    createdByUserId: String(raw.createdByUserId),
    ticketType: raw.ticketType,
    visibility: raw.visibility,
    title: String(raw.title),
    provider: raw.provider ?? null,
    bookingReference: raw.bookingReference ?? null,
    holderName: raw.holderName ?? null,
    eventDate: raw.eventDate ?? null,
    eventTime: raw.eventTime ?? null,
    seatOrRefDetail: raw.seatOrRefDetail ?? null,
    voucherUrl: safeVoucherUrl,
    qrPayload: raw.qrPayload ?? null,
    barcodeFormat: BARCODE_FORMATS.includes(raw.barcodeFormat as BarcodeFormat)
      ? (raw.barcodeFormat as BarcodeFormat)
      : "qr",
    structuredMeta: sanitizeStructuredMeta(raw.structuredMeta),
    notes: raw.notes ?? null,
    itineraryItemTitle: raw.itineraryItemTitle ?? null,
    createdByName: String(raw.createdByName ?? ""),
    createdAt: toValidDate(raw.createdAt),
    updatedAt: toValidDate(raw.updatedAt),
  };
}

export function sanitizePackingItem(raw: PackingItemDetail): PackingItemDetail {
  const scope: PackingScope = PACKING_SCOPES.includes(raw.scope as PackingScope)
    ? (raw.scope as PackingScope)
    : "shared";
  const category: PackingCategory = PACKING_CATEGORIES.includes(
    raw.category as PackingCategory,
  )
    ? (raw.category as PackingCategory)
    : "general";
  const qty =
    typeof raw.quantity === "number" && Number.isInteger(raw.quantity) && raw.quantity >= 1
      ? raw.quantity
      : 1;

  return {
    id: String(raw.id),
    tripId: String(raw.tripId),
    scope,
    ownerUserId: String(raw.ownerUserId),
    assigneeUserId: raw.assigneeUserId ?? null,
    assigneeName: raw.assigneeName ?? null,
    category,
    title: String(raw.title),
    quantity: qty,
    isChecked: Boolean(raw.isChecked),
    isTodo: scope === "shared" ? Boolean(raw.isTodo) : false,
    dueDate:
      typeof raw.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)
        ? raw.dueDate
        : null,
    sortOrder: Number.isFinite(raw.sortOrder) ? Number(raw.sortOrder) : 0,
    createdAt: toValidDate(raw.createdAt),
    updatedAt: toValidDate(raw.updatedAt),
  };
}

function normalizeCurrencyCode(raw: unknown, fallback = "HKD"): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

function toSafeInt(raw: unknown, fallback = 0): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.trunc(raw);
  }
  return fallback;
}

export function sanitizeExpensesSummary(
  raw: unknown,
): OfflineExpensesSummary | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const baseCurrency = normalizeCurrencyCode(obj.baseCurrency);

  const subtotalsByCurrency = Array.isArray(obj.subtotalsByCurrency)
    ? obj.subtotalsByCurrency
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
        .map((s) => ({
          currency: normalizeCurrencyCode(s.currency, baseCurrency),
          totalMinor: Math.max(0, toSafeInt(s.totalMinor)),
        }))
    : [];

  const currencySettlements = Array.isArray(obj.currencySettlements)
    ? obj.currencySettlements
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === "object"))
        .map((g) => ({
          currency: normalizeCurrencyCode(g.currency, baseCurrency),
          totalMinor: Math.max(0, toSafeInt(g.totalMinor)),
          settledTotalMinor: Math.max(0, toSafeInt(g.settledTotalMinor)),
          hasOverpayment: Boolean(g.hasOverpayment),
          transfers: Array.isArray(g.transfers)
            ? g.transfers
                .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
                .map((t) => ({
                  fromUserName: String(t.fromUserName ?? "").slice(0, 80),
                  toUserName: String(t.toUserName ?? "").slice(0, 80),
                  amountMinor: Math.max(0, toSafeInt(t.amountMinor)),
                  approxBaseMinor:
                    typeof t.approxBaseMinor === "number" &&
                    Number.isFinite(t.approxBaseMinor)
                      ? Math.max(0, Math.trunc(t.approxBaseMinor))
                      : null,
                }))
            : [],
        }))
    : [];

  return {
    baseCurrency,
    totalBaseMinor: Math.max(0, toSafeInt(obj.totalBaseMinor)),
    budgetLimitMinor:
      typeof obj.budgetLimitMinor === "number" &&
      Number.isFinite(obj.budgetLimitMinor) &&
      obj.budgetLimitMinor >= 0
        ? Math.trunc(obj.budgetLimitMinor)
        : null,
    groupExpenseCount: Math.max(0, toSafeInt(obj.groupExpenseCount)),
    personalExpenseCount: Math.max(0, toSafeInt(obj.personalExpenseCount)),
    myTotalBaseMinor: Math.max(0, toSafeInt(obj.myTotalBaseMinor)),
    mySharedBaseMinor: Math.max(0, toSafeInt(obj.mySharedBaseMinor)),
    myPersonalBaseMinor: Math.max(0, toSafeInt(obj.myPersonalBaseMinor)),
    subtotalsByCurrency,
    currencySettlements,
  };
}

export function buildOfflineExpensesSummary(
  overview: TripExpensesOverview,
): OfflineExpensesSummary {
  return sanitizeExpensesSummary({
    baseCurrency: overview.trip.baseCurrency,
    totalBaseMinor: overview.totalBaseMinor,
    budgetLimitMinor: overview.trip.budgetLimitMinor,
    groupExpenseCount: overview.analytics.groupExpenseCount,
    personalExpenseCount: overview.analytics.personalExpenseCount,
    myTotalBaseMinor: overview.analytics.myTotalBaseMinor,
    mySharedBaseMinor: overview.analytics.mySharedPortionBaseMinor,
    myPersonalBaseMinor: overview.analytics.myPersonalPortionBaseMinor,
    subtotalsByCurrency: overview.subtotalsByCurrency,
    currencySettlements: overview.currencySettlements.map((group) => ({
      currency: group.currency,
      totalMinor: group.totalMinor,
      settledTotalMinor: group.settledTotalMinor,
      hasOverpayment: group.isOverSettled,
      transfers: group.transfers.map((t) => ({
        fromUserName: t.fromUserName,
        toUserName: t.toUserName,
        amountMinor: t.amountMinor,
        approxBaseMinor: t.referenceBaseMinor,
      })),
    })),
  })!;
}

function hydrateSnapshot(raw: OfflineTripSnapshot): OfflineTripSnapshot {
  const expensesSummary = sanitizeExpensesSummary(raw.expensesSummary);
  return {
    version: OFFLINE_CACHE_VERSION,
    userId: String(raw.userId),
    tripId: String(raw.tripId),
    trip: sanitizeTripRecord(raw.trip),
    role: raw.role,
    days: Array.isArray(raw.days) ? raw.days.map(sanitizeTripDayRecord) : [],
    items: Array.isArray(raw.items)
      ? raw.items.map(sanitizeItineraryItemRecord)
      : [],
    tickets: Array.isArray(raw.tickets)
      ? raw.tickets.map(sanitizeTicketDetail)
      : [],
    packingItems: Array.isArray(raw.packingItems)
      ? raw.packingItems.map(sanitizePackingItem)
      : [],
    expensesSummary,
    hasItinerary: Boolean(raw.hasItinerary),
    hasTickets: Boolean(raw.hasTickets),
    hasPacking: Boolean(raw.hasPacking),
    hasExpensesSummary: Boolean(raw.hasExpensesSummary && expensesSummary),
    syncedAt: String(raw.syncedAt),
  };
}

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }

    const request = indexedDB.open(OFFLINE_IDB_NAME, OFFLINE_IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_META_STORE)) {
        db.createObjectStore(IDB_META_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_SNAPSHOT_STORE)) {
        db.createObjectStore(IDB_SNAPSHOT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request error"));
  });
}

function createIndexedDbStore(): OfflineSnapshotStore {
  return {
    async getActiveUserId() {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(IDB_META_STORE, "readonly");
        const val = await idbRequest(
          tx.objectStore(IDB_META_STORE).get(META_ACTIVE_USER_KEY),
        );
        return typeof val === "string" && val.length > 0 ? val : null;
      } finally {
        db.close();
      }
    },

    async setActiveUserId(userId) {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(IDB_META_STORE, "readwrite");
        await idbRequest(
          tx.objectStore(IDB_META_STORE).put(userId, META_ACTIVE_USER_KEY),
        );
      } finally {
        db.close();
      }
    },

    async getSnapshot(userId, tripId) {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(IDB_SNAPSHOT_STORE, "readonly");
        const raw = (await idbRequest(
          tx
            .objectStore(IDB_SNAPSHOT_STORE)
            .get(makeSnapshotKey(userId, tripId)),
        )) as OfflineTripSnapshot | undefined;
        if (!raw || raw.userId !== userId) {
          return null;
        }
        return hydrateSnapshot(raw);
      } finally {
        db.close();
      }
    },

    async putSnapshot(snapshot) {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(IDB_SNAPSHOT_STORE, "readwrite");
        await idbRequest(
          tx
            .objectStore(IDB_SNAPSHOT_STORE)
            .put(snapshot, makeSnapshotKey(snapshot.userId, snapshot.tripId)),
        );
      } finally {
        db.close();
      }
    },

    async listUserSnapshots(userId) {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(IDB_SNAPSHOT_STORE, "readonly");
        const all = (await idbRequest(
          tx.objectStore(IDB_SNAPSHOT_STORE).getAll(),
        )) as OfflineTripSnapshot[];
        return all
          .filter((item) => item && item.userId === userId)
          .map(hydrateSnapshot)
          .sort((a, b) => b.syncedAt.localeCompare(a.syncedAt));
      } finally {
        db.close();
      }
    },

    async clearAll() {
      const db = await openIndexedDb();
      try {
        const tx = db.transaction(
          [IDB_META_STORE, IDB_SNAPSHOT_STORE],
          "readwrite",
        );
        await Promise.all([
          idbRequest(tx.objectStore(IDB_META_STORE).clear()),
          idbRequest(tx.objectStore(IDB_SNAPSHOT_STORE).clear()),
        ]);
      } finally {
        db.close();
      }
    },
  };
}

function getLocalStorageSafely(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export function createLocalStorageSnapshotStore(
  storageOverride?: Pick<
    Storage,
    "getItem" | "setItem" | "removeItem" | "key" | "length"
  > | null,
): OfflineSnapshotStore {
  const resolveStorage = () => storageOverride ?? getLocalStorageSafely();

  return {
    async getActiveUserId() {
      const storage = resolveStorage();
      if (!storage) {
        return null;
      }
      const val = storage.getItem(LS_ACTIVE_USER_KEY);
      return val && val.length > 0 ? val : null;
    },

    async setActiveUserId(userId) {
      const storage = resolveStorage();
      if (!storage) {
        return;
      }
      storage.setItem(LS_ACTIVE_USER_KEY, userId);
    },

    async getSnapshot(userId, tripId) {
      const storage = resolveStorage();
      if (!storage) {
        return null;
      }
      const key = `${LS_SNAPSHOT_PREFIX}${makeSnapshotKey(userId, tripId)}`;
      const rawText = storage.getItem(key);
      if (!rawText) {
        return null;
      }
      try {
        const parsed = JSON.parse(rawText) as OfflineTripSnapshot;
        if (!parsed || parsed.userId !== userId) {
          return null;
        }
        return hydrateSnapshot(parsed);
      } catch {
        return null;
      }
    },

    async putSnapshot(snapshot) {
      const storage = resolveStorage();
      if (!storage) {
        return;
      }
      const key = `${LS_SNAPSHOT_PREFIX}${makeSnapshotKey(snapshot.userId, snapshot.tripId)}`;
      storage.setItem(key, JSON.stringify(snapshot));
    },

    async listUserSnapshots(userId) {
      const storage = resolveStorage();
      if (!storage) {
        return [];
      }
      const results: OfflineTripSnapshot[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (!key || !key.startsWith(LS_SNAPSHOT_PREFIX)) {
          continue;
        }
        const rawText = storage.getItem(key);
        if (!rawText) {
          continue;
        }
        try {
          const parsed = JSON.parse(rawText) as OfflineTripSnapshot;
          if (parsed && parsed.userId === userId) {
            results.push(hydrateSnapshot(parsed));
          }
        } catch {
          // Ignore corrupted record
        }
      }
      return results.sort((a, b) => b.syncedAt.localeCompare(a.syncedAt));
    },

    async clearAll() {
      const storage = resolveStorage();
      if (!storage) {
        return;
      }
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(OFFLINE_LOCAL_STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        storage.removeItem(key);
      }
    },
  };
}

function createBrowserResilientStore(): OfflineSnapshotStore {
  const idbStore = createIndexedDbStore();
  const lsStore = createLocalStorageSnapshotStore();

  async function withFallback<T>(
    idbOp: () => Promise<T>,
    lsOp: () => Promise<T>,
  ): Promise<T> {
    if (typeof indexedDB !== "undefined") {
      try {
        return await idbOp();
      } catch {
        return lsOp();
      }
    }
    return lsOp();
  }

  return {
    getActiveUserId: () =>
      withFallback(
        () => idbStore.getActiveUserId(),
        () => lsStore.getActiveUserId(),
      ),
    setActiveUserId: (userId) =>
      withFallback(
        () => idbStore.setActiveUserId(userId),
        () => lsStore.setActiveUserId(userId),
      ),
    getSnapshot: (userId, tripId) =>
      withFallback(
        () => idbStore.getSnapshot(userId, tripId),
        () => lsStore.getSnapshot(userId, tripId),
      ),
    putSnapshot: (snapshot) =>
      withFallback(
        () => idbStore.putSnapshot(snapshot),
        () => lsStore.putSnapshot(snapshot),
      ),
    listUserSnapshots: (userId) =>
      withFallback(
        () => idbStore.listUserSnapshots(userId),
        () => lsStore.listUserSnapshots(userId),
      ),
    clearAll: async () => {
      await Promise.allSettled([idbStore.clearAll(), lsStore.clearAll()]);
    },
  };
}

function getDefaultStore(store?: OfflineSnapshotStore): OfflineSnapshotStore {
  return store ?? createBrowserResilientStore();
}

export async function ensureActiveOfflineUser(
  userId: string,
  store?: OfflineSnapshotStore,
): Promise<void> {
  if (!userId) {
    return;
  }

  const activeStore = getDefaultStore(store);
  const previousUserId = await activeStore.getActiveUserId();
  if (previousUserId && previousUserId !== userId) {
    await activeStore.clearAll();
    const storage = getLocalStorageSafely();
    if (storage) {
      storage.removeItem(`tabi-temp-anchors-${previousUserId}`);
    }
  }
  await activeStore.setActiveUserId(userId);
}

export async function saveTripItinerarySnapshot(
  params: {
    userId: string;
    trip: TripRecord;
    role: TripRole;
    days: TripDayRecord[];
    items: ItineraryItemRecord[];
    syncedAt?: string;
  },
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot> {
  const activeStore = getDefaultStore(store);
  await ensureActiveOfflineUser(params.userId, activeStore);

  const existing = await activeStore.getSnapshot(params.userId, params.trip.id);
  const snapshot: OfflineTripSnapshot = {
    version: OFFLINE_CACHE_VERSION,
    userId: params.userId,
    tripId: params.trip.id,
    trip: sanitizeTripRecord(params.trip),
    role: params.role,
    days: params.days.map(sanitizeTripDayRecord),
    items: params.items.map(sanitizeItineraryItemRecord),
    tickets: existing?.tickets ?? [],
    packingItems: existing?.packingItems ?? [],
    expensesSummary: existing?.expensesSummary ?? null,
    hasItinerary: true,
    hasTickets: existing?.hasTickets ?? false,
    hasPacking: existing?.hasPacking ?? false,
    hasExpensesSummary: existing?.hasExpensesSummary ?? false,
    syncedAt: params.syncedAt ?? new Date().toISOString(),
  };

  await activeStore.putSnapshot(snapshot);
  return snapshot;
}

export async function saveTripTicketsSnapshot(
  params: {
    userId: string;
    trip: TripRecord;
    role: TripRole;
    tickets: TicketDetail[];
    syncedAt?: string;
  },
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot> {
  const activeStore = getDefaultStore(store);
  await ensureActiveOfflineUser(params.userId, activeStore);

  const existing = await activeStore.getSnapshot(params.userId, params.trip.id);
  const snapshot: OfflineTripSnapshot = {
    version: OFFLINE_CACHE_VERSION,
    userId: params.userId,
    tripId: params.trip.id,
    trip: sanitizeTripRecord(params.trip),
    role: params.role,
    days: existing?.days ?? [],
    items: existing?.items ?? [],
    tickets: params.tickets.map(sanitizeTicketDetail),
    packingItems: existing?.packingItems ?? [],
    expensesSummary: existing?.expensesSummary ?? null,
    hasItinerary: existing?.hasItinerary ?? false,
    hasTickets: true,
    hasPacking: existing?.hasPacking ?? false,
    hasExpensesSummary: existing?.hasExpensesSummary ?? false,
    syncedAt: params.syncedAt ?? new Date().toISOString(),
  };

  await activeStore.putSnapshot(snapshot);
  return snapshot;
}

export async function saveTripPackingSnapshot(
  params: {
    userId: string;
    trip: TripRecord;
    role: TripRole;
    packingItems: PackingItemDetail[];
    syncedAt?: string;
  },
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot> {
  const activeStore = getDefaultStore(store);
  await ensureActiveOfflineUser(params.userId, activeStore);

  const existing = await activeStore.getSnapshot(params.userId, params.trip.id);
  const snapshot: OfflineTripSnapshot = {
    version: OFFLINE_CACHE_VERSION,
    userId: params.userId,
    tripId: params.trip.id,
    trip: sanitizeTripRecord(params.trip),
    role: params.role,
    days: existing?.days ?? [],
    items: existing?.items ?? [],
    tickets: existing?.tickets ?? [],
    packingItems: params.packingItems.map(sanitizePackingItem),
    expensesSummary: existing?.expensesSummary ?? null,
    hasItinerary: existing?.hasItinerary ?? false,
    hasTickets: existing?.hasTickets ?? false,
    hasPacking: true,
    hasExpensesSummary: existing?.hasExpensesSummary ?? false,
    syncedAt: params.syncedAt ?? new Date().toISOString(),
  };

  await activeStore.putSnapshot(snapshot);
  return snapshot;
}

export async function saveTripExpensesSnapshot(
  params: {
    userId: string;
    trip: TripRecord;
    role: TripRole;
    expensesSummary: OfflineExpensesSummary;
    syncedAt?: string;
  },
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot> {
  const activeStore = getDefaultStore(store);
  await ensureActiveOfflineUser(params.userId, activeStore);

  const existing = await activeStore.getSnapshot(params.userId, params.trip.id);
  const sanitizedSummary = sanitizeExpensesSummary(params.expensesSummary);
  const snapshot: OfflineTripSnapshot = {
    version: OFFLINE_CACHE_VERSION,
    userId: params.userId,
    tripId: params.trip.id,
    trip: sanitizeTripRecord(params.trip),
    role: params.role,
    days: existing?.days ?? [],
    items: existing?.items ?? [],
    tickets: existing?.tickets ?? [],
    packingItems: existing?.packingItems ?? [],
    expensesSummary: sanitizedSummary,
    hasItinerary: existing?.hasItinerary ?? false,
    hasTickets: existing?.hasTickets ?? false,
    hasPacking: existing?.hasPacking ?? false,
    hasExpensesSummary: Boolean(sanitizedSummary),
    syncedAt: params.syncedAt ?? new Date().toISOString(),
  };

  await activeStore.putSnapshot(snapshot);
  return snapshot;
}

export async function getTripSnapshot(
  userId: string,
  tripId: string,
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot | null> {
  if (!userId || !tripId) {
    return null;
  }
  const activeStore = getDefaultStore(store);
  const activeUserId = await activeStore.getActiveUserId();
  if (activeUserId && activeUserId !== userId) {
    return null;
  }
  const snapshot = await activeStore.getSnapshot(userId, tripId);
  if (!snapshot || snapshot.userId !== userId) {
    return null;
  }
  return snapshot;
}

export async function listUserTripSnapshots(
  userId: string,
  store?: OfflineSnapshotStore,
): Promise<OfflineTripSnapshot[]> {
  if (!userId) {
    return [];
  }
  const activeStore = getDefaultStore(store);
  const activeUserId = await activeStore.getActiveUserId();
  if (activeUserId && activeUserId !== userId) {
    return [];
  }
  return activeStore.listUserSnapshots(userId);
}

export async function listActiveUserSnapshots(
  store?: OfflineSnapshotStore,
): Promise<{ userId: string | null; snapshots: OfflineTripSnapshot[] }> {
  const activeStore = getDefaultStore(store);
  const activeUserId = await activeStore.getActiveUserId();
  if (!activeUserId) {
    return { userId: null, snapshots: [] };
  }
  const snapshots = await activeStore.listUserSnapshots(activeUserId);
  return { userId: activeUserId, snapshots };
}

export interface ServiceWorkerMessageTarget {
  postMessage: {
    (message: unknown, transfer: Transferable[]): void;
    (message: unknown): void;
  };
}

export interface ServiceWorkerRegistrationTarget {
  active?: ServiceWorkerMessageTarget | null;
  unregister?: () => Promise<boolean>;
}

export interface ClearClientOfflineDeps {
  store?: OfflineSnapshotStore;
  deleteDatabase?: (name: string) => void;
  storage?: Pick<Storage, "key" | "length" | "removeItem"> | null;
  cacheStorage?: Pick<CacheStorage, "keys" | "delete"> | null;
  serviceWorker?: {
    controller?: ServiceWorkerMessageTarget | null;
    getRegistration?: () => Promise<ServiceWorkerRegistrationTarget | undefined>;
    getRegistrations?: () => Promise<readonly ServiceWorkerRegistrationTarget[]>;
  } | null;
}

async function notifyServiceWorkerToClearCaches(
  serviceWorker: NonNullable<ClearClientOfflineDeps["serviceWorker"]>,
): Promise<void> {
  let target = serviceWorker.controller ?? null;
  if (!target && typeof serviceWorker.getRegistration === "function") {
    try {
      const reg = await serviceWorker.getRegistration();
      target = reg?.active ?? null;
    } catch {
      target = null;
    }
  }

  if (!target) {
    return;
  }

  if (typeof MessageChannel === "undefined") {
    target.postMessage({ type: "CLEAR_TABI_CACHES" });
    return;
  }

  await new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      resolve();
    }, 500);

    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve();
    };

    try {
      target.postMessage({ type: "CLEAR_TABI_CACHES" }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function unregisterTabiServiceWorkers(
  serviceWorker: NonNullable<ClearClientOfflineDeps["serviceWorker"]>,
): Promise<void> {
  if (typeof serviceWorker.getRegistrations === "function") {
    const regs = await serviceWorker.getRegistrations();
    await Promise.allSettled(
      regs.map((reg) =>
        typeof reg.unregister === "function" ? reg.unregister() : Promise.resolve(false),
      ),
    );
    return;
  }

  if (typeof serviceWorker.getRegistration === "function") {
    const reg = await serviceWorker.getRegistration();
    if (reg && typeof reg.unregister === "function") {
      await reg.unregister();
    }
  }
}

export async function clearClientOfflineState(
  deps?: ClearClientOfflineDeps,
): Promise<void> {
  const serviceWorker =
    deps?.serviceWorker !== undefined
      ? deps.serviceWorker
      : typeof navigator !== "undefined" && "serviceWorker" in navigator
        ? navigator.serviceWorker
        : null;
  if (serviceWorker) {
    await notifyServiceWorkerToClearCaches(serviceWorker).catch(() => undefined);
    await unregisterTabiServiceWorkers(serviceWorker).catch(() => undefined);
  }

  const tasks: Array<Promise<unknown>> = [];

  if (deps?.store) {
    tasks.push(deps.store.clearAll());
  } else {
    tasks.push(createBrowserResilientStore().clearAll());
  }

  if (deps?.deleteDatabase) {
    try {
      deps.deleteDatabase(OFFLINE_IDB_NAME);
    } catch {
      // Ignore best-effort deletion failure
    }
  } else if (typeof indexedDB !== "undefined") {
    tasks.push(
      new Promise<void>((resolve) => {
        try {
          const req = indexedDB.deleteDatabase(OFFLINE_IDB_NAME);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
          setTimeout(() => resolve(), 300);
        } catch {
          resolve();
        }
      }),
    );
  }

  const storage =
    deps?.storage !== undefined ? deps.storage : getLocalStorageSafely();
  if (storage) {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (
        key &&
        (key.startsWith(OFFLINE_LOCAL_STORAGE_PREFIX) ||
          key.startsWith("tabi-temp-anchors-"))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  }

  const cacheStorage =
    deps?.cacheStorage !== undefined
      ? deps.cacheStorage
      : typeof caches !== "undefined"
        ? caches
        : null;
  if (cacheStorage) {
    tasks.push(
      cacheStorage.keys().then((keys) =>
        Promise.all(keys.map((key) => cacheStorage.delete(key))),
      ),
    );
  }

  await Promise.allSettled(tasks);
}

export function formatOfflineSyncTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "尚未同步";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${year}-${month}-${day} ${hours}:${minutes}`;
}
