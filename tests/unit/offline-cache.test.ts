import { describe, expect, it, vi } from "vitest";
import {
  clearClientOfflineState,
  createLocalStorageSnapshotStore,
  ensureActiveOfflineUser,
  formatOfflineSyncTime,
  getTripSnapshot,
  listActiveUserSnapshots,
  listUserTripSnapshots,
  saveTripExpensesSnapshot,
  saveTripItinerarySnapshot,
  saveTripPackingSnapshot,
  saveTripTicketsSnapshot,
  type OfflineExpensesSummary,
} from "@/lib/offline-cache";
import { performSignOut } from "@/lib/sign-out";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { PackingItemDetail } from "@/services/packing";
import type { TicketDetail } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    keysSnapshot() {
      return Array.from(map.keys());
    },
  };
}

const sampleTrip: TripRecord = {
  id: "trip_tokyo_1",
  title: "東京五日賞櫻",
  destination: "Tokyo",
  startDate: "2026-04-01",
  endDate: "2026-04-05",
  timezone: "Asia/Tokyo",
  baseCurrency: "HKD",
  centerLat: null,
  centerLng: null,
  emergencyInfo: null,
  quickLinks: null,
  lockedFxRates: null,
  budgetLimitMinor: null,
  archivedAt: null,
  version: 1,
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-02T00:00:00Z"),
};

const sampleDay: TripDayRecord = {
  id: "day_1",
  tripId: "trip_tokyo_1",
  dayNumber: 1,
  title: "抵達成田與新宿",
  notes: null,
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-01T00:00:00Z"),
};

const sampleItem: ItineraryItemRecord = {
  id: "item_1",
  tripId: "trip_tokyo_1",
  tripDayId: "day_1",
  spanEndDayId: null,
  status: "scheduled",
  bookingStatus: "unbooked",
  isPlanB: false,
  isTimeLocked: false,
  arrivedAt: null,
  category: "flight",
  title: "CX504 抵達 NRT",
  startTime: "14:20",
  endTime: null,
  locationName: "成田國際機場第一航廈",
  address: "Narita Terminal 1",
  localName: null,
  localAddress: "千葉県成田市三里塚御料牧場1-1",
  localPhone: null,
  mapUrl: "https://maps.google.com/?q=Narita+Airport",
  lat: 35.772,
  lng: 140.3929,
  transitMeta: null,
  sortOrder: 0,
  notes: "領取西瓜卡",
  version: 1,
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-01T00:00:00Z"),
};

const sampleTicket: TicketDetail = {
  id: "ticket_1",
  tripId: "trip_tokyo_1",
  itineraryItemId: "item_1",
  createdByUserId: "user_a",
  ticketType: "flight",
  visibility: "private",
  title: "CX504 登機證",
  provider: "Cathay Pacific",
  bookingReference: "PNR888",
  holderName: "CHAN TAI MAN",
  eventDate: "2026-04-01",
  eventTime: "09:05",
  seatOrRefDetail: "Seat 14A · Gate 23",
  voucherUrl: "https://example.com/pass",
  qrPayload: "M1CHAN/TAIMAN PNR888 HKGNRT",
  barcodeFormat: "qr",
  structuredMeta: null,
  notes: null,
  itineraryItemTitle: "CX504 抵達 NRT",
  createdByName: "Traveler A",
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-01T00:00:00Z"),
};

describe("offline snapshot cache and user isolation", () => {
  it("merges itinerary and tickets snapshots for the same user without dropping QR payload", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    await saveTripItinerarySnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        days: [sampleDay],
        items: [sampleItem],
        syncedAt: "2026-04-01T01:00:00.000Z",
      },
      store,
    );

    const merged = await saveTripTicketsSnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        tickets: [sampleTicket],
        syncedAt: "2026-04-01T01:05:00.000Z",
      },
      store,
    );

    expect(merged.hasItinerary).toBe(true);
    expect(merged.hasTickets).toBe(true);
    expect(merged.items).toHaveLength(1);
    expect(merged.tickets).toHaveLength(1);
    expect(merged.tickets[0]?.qrPayload).toBe("M1CHAN/TAIMAN PNR888 HKGNRT");
    expect(merged.tickets[0]?.bookingReference).toBe("PNR888");
    expect(merged.trip.createdAt).toBeInstanceOf(Date);
  });

  it("isolates snapshots by userId and wipes old user data when active user switches", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    await saveTripTicketsSnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        tickets: [sampleTicket],
        syncedAt: "2026-04-01T01:00:00.000Z",
      },
      store,
    );

    expect(await getTripSnapshot("user_b", "trip_tokyo_1", store)).toBeNull();
    expect(await listUserTripSnapshots("user_b", store)).toEqual([]);

    await ensureActiveOfflineUser("user_b", store);

    const activeAfterSwitch = await listActiveUserSnapshots(store);
    expect(activeAfterSwitch.userId).toBe("user_b");
    expect(activeAfterSwitch.snapshots).toEqual([]);
    expect(await listUserTripSnapshots("user_a", store)).toEqual([]);
  });

  it("strips unsafe URLs and unexpected properties during sanitization", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    const unsafeItem = {
      ...sampleItem,
      mapUrl: "javascript:alert(1)",
      sessionToken: "must-never-be-stored",
    } as ItineraryItemRecord;

    const unsafeTicket = {
      ...sampleTicket,
      voucherUrl: "data:text/html,evil",
      authCookie: "secret-cookie",
    } as TicketDetail;

    await saveTripItinerarySnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        days: [sampleDay],
        items: [unsafeItem],
      },
      store,
    );
    const saved = await saveTripTicketsSnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        tickets: [unsafeTicket],
      },
      store,
    );

    expect(saved.items[0]?.mapUrl).toBeNull();
    expect("sessionToken" in saved.items[0]!).toBe(false);
    expect(saved.tickets[0]?.voucherUrl).toBeNull();
    expect("authCookie" in saved.tickets[0]!).toBe(false);
  });

  it("clearClientOfflineState clears store, tabi localStorage, tabi-* caches, and notifies SW", async () => {
    const storage = createMemoryStorage();
    storage.setItem("unrelated:pref", "keep-me");
    const store = createLocalStorageSnapshotStore(storage);

    await saveTripItinerarySnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        days: [sampleDay],
        items: [sampleItem],
      },
      store,
    );

    const deletedCaches: string[] = [];
    const cacheStorage = {
      async keys() {
        return ["tabi-static-v1", "tabi-shell-v1", "other-app-cache"];
      },
      async delete(name: string) {
        deletedCaches.push(name);
        return true;
      },
    };

    const postedMessages: unknown[] = [];
    const unregisterMock = vi.fn().mockResolvedValue(true);
    const serviceWorker = {
      controller: {
        postMessage(message: unknown, transfer?: Transferable[]) {
          postedMessages.push(message);
          const port = transfer?.[0] as MessagePort | undefined;
          port?.postMessage?.({ ok: true });
        },
      },
      getRegistrations: vi.fn().mockResolvedValue([{ unregister: unregisterMock }]),
    };

    await clearClientOfflineState({
      store,
      deleteDatabase: vi.fn(),
      storage,
      cacheStorage,
      serviceWorker,
    });

    const activeAfterClear = await listActiveUserSnapshots(store);
    expect(activeAfterClear).toEqual({ userId: null, snapshots: [] });
    expect(storage.keysSnapshot()).toEqual(["unrelated:pref"]);
    expect(deletedCaches).toEqual([
      "tabi-static-v1",
      "tabi-shell-v1",
      "other-app-cache",
    ]);
    expect(postedMessages).toEqual([{ type: "CLEAR_TABI_CACHES" }]);
    expect(unregisterMock).toHaveBeenCalledTimes(1);
  });

  it("performSignOut executes signOut -> clearOfflineState -> hard navigation in order", async () => {
    const order: string[] = [];

    await performSignOut({
      signOut: async () => {
        order.push("signOut");
      },
      clearOfflineState: async () => {
        order.push("clearOfflineState");
      },
      navigate: (url) => {
        order.push(`navigate:${url}`);
      },
    });

    expect(order).toEqual([
      "signOut",
      "clearOfflineState",
      "navigate:/",
    ]);
  });

  it("formats offline sync timestamps cleanly", () => {
    expect(formatOfflineSyncTime("invalid")).toBe("尚未同步");
    expect(formatOfflineSyncTime("2026-04-01T08:05:00.000Z")).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    );
  });

  it("preserves M2 operational fields and strips unsafe localPhone values during snapshot restore", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    const richItem: ItineraryItemRecord = {
      ...sampleItem,
      bookingStatus: "booked",
      isPlanB: true,
      spanEndDayId: null,
      localName: "成田空港第1ターミナル",
      localPhone: "+81-476-34-8000",
    };

    const unsafePhoneItem = {
      ...sampleItem,
      id: "item_unsafe",
      localPhone: "tel:+81;ext=99",
    } as ItineraryItemRecord;

    await saveTripItinerarySnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        days: [sampleDay],
        items: [richItem, unsafePhoneItem],
        syncedAt: "2026-04-01T01:00:00.000Z",
      },
      store,
    );

    const merged = await listActiveUserSnapshots(store);
    const restored = merged.snapshots[0]?.items ?? [];
    expect(restored[0]?.bookingStatus).toBe("booked");
    expect(restored[0]?.isPlanB).toBe(true);
    expect(restored[0]?.localName).toBe("成田空港第1ターミナル");
    expect(restored[0]?.localPhone).toBe("+81-476-34-8000");
    expect(restored[1]?.localPhone).toBeNull();
  });

  it("preserves sanitized emergencyInfo, quickLinks, structured tickets, and packingItems across offline snapshots", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    const tripWithEmergency: TripRecord = {
      ...sampleTrip,
      emergencyInfo: {
        insurancePolicyNumber: "TRV-999",
        insurance24hHotline: "+852-2123-4567",
        localPolicePhone: "tel:110;evil",
        dietaryRestrictionsNote: "不吃花生",
      },
      quickLinks: [
        {
          id: "link_safe",
          title: "Visit Japan Web",
          url: "https://vjw-lp.digital.go.jp/",
          note: "入境手續",
        },
        {
          id: "link_xss",
          title: "XSS",
          url: "javascript:alert(1)",
        },
      ],
    };

    const structuredTicket: TicketDetail = {
      ...sampleTicket,
      barcodeFormat: "code128",
      structuredMeta: {
        terminal: "T1",
        gate: "G23",
        seatNumber: "14A",
        baggageAllowance: "23kg",
        flightStatusUrl: "https://example.com/status",
      },
    };

    const samplePacking: PackingItemDetail = {
      id: "pack_1",
      tripId: sampleTrip.id,
      scope: "personal",
      ownerUserId: "user_a",
      assigneeUserId: null,
      assigneeName: null,
      category: "documents",
      title: "護照正本",
      quantity: 1,
      isChecked: true,
      isTodo: false,
      dueDate: null,
      sortOrder: 0,
      createdAt: new Date("2026-03-01T00:00:00Z"),
      updatedAt: new Date("2026-03-01T00:00:00Z"),
    };

    await saveTripTicketsSnapshot(
      {
        userId: "user_a",
        trip: tripWithEmergency,
        role: "owner",
        tickets: [structuredTicket],
      },
      store,
    );

    const saved = await saveTripPackingSnapshot(
      {
        userId: "user_a",
        trip: tripWithEmergency,
        role: "owner",
        packingItems: [samplePacking],
      },
      store,
    );

    expect(saved.trip.emergencyInfo?.insurance24hHotline).toBe("+852-2123-4567");
    expect(saved.trip.emergencyInfo?.localPolicePhone).toBeUndefined();
    expect(saved.trip.quickLinks).toHaveLength(1);
    expect(saved.trip.quickLinks?.[0]?.title).toBe("Visit Japan Web");
    expect(saved.tickets[0]?.barcodeFormat).toBe("code128");
    expect(saved.tickets[0]?.structuredMeta?.terminal).toBe("T1");
    expect(saved.hasPacking).toBe(true);
    expect(saved.packingItems).toHaveLength(1);
    expect(saved.packingItems[0]?.title).toBe("護照正本");
  });

  it("saves and sanitizes expensesSummary alongside itinerary/tickets/packing without leaking across users", async () => {
    const storage = createMemoryStorage();
    const store = createLocalStorageSnapshotStore(storage);

    const summary: OfflineExpensesSummary = {
      baseCurrency: "hkd",
      totalBaseMinor: 36500,
      budgetLimitMinor: 100000,
      groupExpenseCount: 2,
      personalExpenseCount: 1,
      myTotalBaseMinor: 71000,
      mySharedBaseMinor: 21000,
      myPersonalBaseMinor: 50000,
      subtotalsByCurrency: [
        { currency: "jpy", totalMinor: 3300 },
        { currency: "HKD", totalMinor: 20000 },
      ],
      currencySettlements: [
        {
          currency: "jpy",
          totalMinor: 3300,
          settledTotalMinor: 500,
          hasOverpayment: false,
          transfers: [
            {
              fromUserName: "Bob",
              toUserName: "Alice",
              amountMinor: 600,
              approxBaseMinor: 3000,
            },
          ],
        },
      ],
    };

    const withExpenses = await saveTripExpensesSnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        expensesSummary: summary,
        syncedAt: "2026-04-01T02:00:00.000Z",
      },
      store,
    );

    expect(withExpenses.hasExpensesSummary).toBe(true);
    expect(withExpenses.expensesSummary?.baseCurrency).toBe("HKD");
    expect(withExpenses.expensesSummary?.subtotalsByCurrency[0]?.currency).toBe(
      "JPY",
    );
    expect(
      withExpenses.expensesSummary?.currencySettlements[0]?.transfers[0]
        ?.amountMinor,
    ).toBe(600);

    // Subsequent itinerary save preserves expensesSummary
    const afterItinerary = await saveTripItinerarySnapshot(
      {
        userId: "user_a",
        trip: sampleTrip,
        role: "owner",
        days: [sampleDay],
        items: [sampleItem],
      },
      store,
    );
    expect(afterItinerary.hasExpensesSummary).toBe(true);
    expect(afterItinerary.expensesSummary?.totalBaseMinor).toBe(36500);
    expect(await getTripSnapshot("user_b", "trip_tokyo_1", store)).toBeNull();
  });
});
