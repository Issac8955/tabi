import { describe, expect, it } from "vitest";
import { extractImmigrationCardData } from "@/lib/immigration-card";
import {
  buildSmartNavigationLinks,
  isInSouthKorea,
} from "@/lib/navigation-routing";
import {
  clearClientOfflineState,
  createLocalStorageSnapshotStore,
  type StorageLike,
} from "@/lib/offline-cache";
import { sortItemsByDistanceFromCoords } from "@/lib/route-map";
import { computeRippleScheduleShift } from "@/lib/schedule-shift";
import {
  getTempAnchorsStorageKey,
  loadUserTempAnchors,
  removeUserTempAnchor,
  saveUserTempAnchor,
  type TempPositionAnchor,
} from "@/lib/temp-anchors";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TicketDetail } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

function makeItem(
  overrides: Partial<ItineraryItemRecord> &
    Pick<ItineraryItemRecord, "id" | "title">,
): ItineraryItemRecord {
  const now = new Date("2026-06-01T00:00:00Z");
  return {
    tripId: "trip_1",
    tripDayId: "day_1",
    spanEndDayId: null,
    status: "scheduled",
    bookingStatus: "unbooked",
    isPlanB: false,
    category: "attraction",
    startTime: null,
    endTime: null,
    locationName: null,
    address: null,
    localName: null,
    localAddress: null,
    localPhone: null,
    mapUrl: null,
    lat: null,
    lng: null,
    transitMeta: null,
    isTimeLocked: false,
    arrivedAt: null,
    sortOrder: 0,
    notes: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeTrip(overrides: Partial<TripRecord> = {}): TripRecord {
  const now = new Date("2026-06-01T00:00:00Z");
  return {
    id: "trip_1",
    title: "東京現場實戰",
    destination: "Tokyo",
    startDate: "2026-06-01",
    endDate: "2026-06-04",
    timezone: "Asia/Tokyo",
    baseCurrency: "JPY",
    centerLat: null,
    centerLng: null,
    lockedFxRates: null,
    budgetLimitMinor: null,
    archivedAt: null,
    quickLinks: [],
    emergencyInfo: {
      insurancePolicyNumber: "POL-2026-9988",
      insurance24hHotline: "+81-3-9999-0000",
    },
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

describe("M3 PR #2 pure helpers", () => {
  describe("computeRippleScheduleShift (ADR-3)", () => {
    it("shifts from startItemId onward, skips isTimeLocked items, and warns on overlaps", () => {
      const items = [
        makeItem({
          id: "item_0",
          title: "早餐",
          startTime: "08:00",
          endTime: "09:00",
          sortOrder: 0,
        }),
        makeItem({
          id: "item_1",
          title: "美術館",
          startTime: "10:00",
          endTime: "11:00",
          sortOrder: 1,
        }),
        makeItem({
          id: "item_2",
          title: "預約壽司",
          startTime: "11:15",
          endTime: "12:15",
          isTimeLocked: true,
          sortOrder: 2,
        }),
        makeItem({
          id: "item_3",
          title: "晴空塔",
          startTime: "13:00",
          endTime: "14:00",
          sortOrder: 3,
        }),
      ];

      const result = computeRippleScheduleShift(items, "item_1", 30);

      expect(result.skippedLockedIds).toEqual(["item_2"]);
      expect(result.changedItems.map((it) => it.id)).toEqual([
        "item_1",
        "item_3",
      ]);

      const byId = new Map(result.items.map((it) => [it.id, it]));
      expect(byId.get("item_0")?.startTime).toBe("08:00");
      expect(byId.get("item_1")?.startTime).toBe("10:30");
      expect(byId.get("item_1")?.endTime).toBe("11:30");
      expect(byId.get("item_2")?.startTime).toBe("11:15");
      expect(byId.get("item_2")?.endTime).toBe("12:15");
      expect(byId.get("item_3")?.startTime).toBe("13:30");
      expect(byId.get("item_3")?.endTime).toBe("14:30");

      // item_1 (10:30-11:30) now overlaps locked item_2 (11:15-12:15)
      expect(result.overlaps.length).toBeGreaterThan(0);
      expect(result.cappedAtEndOfDay).toBe(false);
    });

    it("caps shifted times at 23:59 instead of wrapping across midnight into 00:xx", () => {
      const items = [
        makeItem({
          id: "late_1",
          title: "夜景觀景台",
          startTime: "23:10",
          endTime: "23:50",
          sortOrder: 0,
        }),
      ];

      const result = computeRippleScheduleShift(items, "late_1", 90);
      expect(result.cappedAtEndOfDay).toBe(true);
      expect(result.cappedItemIds).toEqual(["late_1"]);
      expect(result.items[0]?.startTime).toBe("23:59");
      expect(result.items[0]?.endTime).toBe("23:59");
    });
  });

  describe("isInSouthKorea & buildSmartNavigationLinks", () => {
    it("detects South Korea (Seoul, Jeju) and excludes Japan (Tokyo, Fukuoka, Tsushima) and Taipei", () => {
      expect(isInSouthKorea(37.5665, 126.978)).toBe(true); // Seoul
      expect(isInSouthKorea(33.4996, 126.5312)).toBe(true); // Jeju
      expect(isInSouthKorea(35.6762, 139.6503)).toBe(false); // Tokyo
      expect(isInSouthKorea(33.5902, 130.4017)).toBe(false); // Fukuoka
      expect(isInSouthKorea(34.202, 129.29)).toBe(false); // Tsushima
      expect(isInSouthKorea(25.033, 121.565)).toBe(false); // Taipei
    });

    it("builds HTTPS Naver Map web link (never nmap://) and copyText for South Korea", () => {
      const res = buildSmartNavigationLinks({
        localName: "경복궁",
        localAddress: "서울특별시 종로구 사직로 161",
        lat: 37.5796,
        lng: 126.977,
      });

      expect(res.region).toBe("south_korea");
      expect(res.naverWebUrl).toMatch(/^https:\/\/map\.naver\.com\/p\/search\//);
      expect(res.primaryUrl).toBe(res.naverWebUrl);
      expect(res.naverWebUrl).not.toContain("nmap://");
      expect(res.primaryUrl).not.toContain("nmap://");
      expect(res.copyText).toBe("서울특별시 종로구 사직로 161");
      expect(res.googleMapsUrl).toContain("https://www.google.com/maps/search/");
    });

    it("builds Google Maps and Apple Maps web links for global destinations", () => {
      const res = buildSmartNavigationLinks({
        localName: "東京駅",
        lat: 35.6812,
        lng: 139.7671,
      });

      expect(res.region).toBe("global");
      expect(res.naverWebUrl).toBeNull();
      expect(res.googleMapsUrl).toContain("https://www.google.com/maps/search/");
      expect(res.appleMapsUrl).toContain("https://maps.apple.com/");
    });
  });

  describe("extractImmigrationCardData", () => {
    it("extracts lodging, postal code, inbound/outbound flights, and insurance", () => {
      const now = new Date("2026-06-01T00:00:00Z");
      const trip = makeTrip();
      const days: TripDayRecord[] = [
        {
          id: "day_1",
          tripId: "trip_1",
          dayNumber: 1,
          title: "抵達東京",
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "day_2",
          tripId: "trip_1",
          dayNumber: 4,
          title: "回程",
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
      ];
      const items: ItineraryItemRecord[] = [
        makeItem({
          id: "hotel_1",
          tripDayId: "day_1",
          category: "lodging",
          title: "新宿格拉斯麗飯店",
          localName: "ホテルグレイスリー新宿",
          localAddress: "〒160-8466 東京都新宿区歌舞伎町1-19-1",
          localPhone: "03-6833-1111",
          sortOrder: 1,
        }),
      ];
      const tickets: TicketDetail[] = [
        {
          id: "t_in",
          tripId: "trip_1",
          itineraryItemId: null,
          visibility: "shared",
          ticketType: "flight",
          title: "去程班機 NH 852",
          provider: "ANA",
          bookingReference: "PNR111",
          holderName: "TRAVELER",
          seatOrRefDetail: "12A",
          voucherUrl: null,
          qrPayload: null,
          barcodeFormat: "qr",
          structuredMeta: null,
          eventDate: "2026-06-01",
          eventTime: "09:30",
          notes: null,
          createdByUserId: "user_1",
          createdAt: now,
          updatedAt: now,
          itineraryItemTitle: null,
          createdByName: "Tester",
        },
        {
          id: "t_out",
          tripId: "trip_1",
          itineraryItemId: null,
          visibility: "shared",
          ticketType: "flight",
          title: "回程班機 NH 853",
          provider: "ANA",
          bookingReference: "PNR222",
          holderName: "TRAVELER",
          seatOrRefDetail: "14C",
          voucherUrl: null,
          qrPayload: null,
          barcodeFormat: "qr",
          structuredMeta: null,
          eventDate: "2026-06-04",
          eventTime: "18:20",
          notes: null,
          createdByUserId: "user_1",
          createdAt: now,
          updatedAt: now,
          itineraryItemTitle: null,
          createdByName: "Tester",
        },
      ];

      const card = extractImmigrationCardData({ trip, days, items, tickets });
      expect(card.hotelName).toBe("ホテルグレイスリー新宿");
      expect(card.postalCode).toBe("160-8466");
      expect(card.hotelPhone).toBe("03-6833-1111");
      expect(card.inboundFlight?.flightNumber).toBe("NH852");
      expect(card.outboundFlight?.flightNumber).toBe("NH853");
      expect(card.emergencyPolicyNumber).toBe("POL-2026-9988");
      expect(card.emergencyHotline).toBe("+81-3-9999-0000");
    });

    it("gracefully handles missing lodging and flights", () => {
      const card = extractImmigrationCardData({
        trip: makeTrip({ emergencyInfo: null }),
        days: [],
        items: [],
        tickets: [],
      });

      expect(card.hotelName).toBeNull();
      expect(card.hotelAddress).toBeNull();
      expect(card.postalCode).toBeNull();
      expect(card.inboundFlight).toBeNull();
      expect(card.outboundFlight).toBeNull();
      expect(card.emergencyPolicyNumber).toBeNull();
    });
  });

  describe("sortItemsByDistanceFromCoords", () => {
    it("orders items nearest-first and puts coordinate-less items last", () => {
      const origin = { lat: 35.6812, lng: 139.7671 }; // Tokyo Station
      const items = [
        makeItem({ id: "no_coords", title: "無座標店", lat: null, lng: null }),
        makeItem({
          id: "osaka",
          title: "大阪城",
          lat: 34.6873,
          lng: 135.5262,
        }),
        makeItem({
          id: "ginza",
          title: "銀座咖啡",
          lat: 35.6712,
          lng: 139.7649,
        }),
      ];

      const sorted = sortItemsByDistanceFromCoords(items, origin);
      expect(sorted.map((entry) => entry.item.id)).toEqual([
        "ginza",
        "osaka",
        "no_coords",
      ]);
      expect(sorted[0]?.distanceKm).toBeLessThan(3);
      expect(sorted[2]?.distanceKm).toBeNull();
    });
  });

  describe("temp-anchors & clearClientOfflineState sign-out purge", () => {
    it("isolates anchors per userId and purges tabi-temp-anchors-* on sign-out", async () => {
      const storage = createMemoryStorage();
      const anchorA: TempPositionAnchor = {
        id: "anc_1",
        tripId: "trip_1",
        kind: "locker",
        label: "新宿南口 B1 24號儲物櫃",
        lat: 35.6896,
        lng: 139.7006,
        createdAt: "2026-06-01T10:00:00.000Z",
      };
      const anchorB: TempPositionAnchor = {
        id: "anc_2",
        tripId: "trip_1",
        kind: "parking",
        label: "P3 綠色柱位",
        lat: null,
        lng: null,
        createdAt: "2026-06-01T11:00:00.000Z",
      };

      saveUserTempAnchor("user_a", anchorA, storage);
      saveUserTempAnchor("user_b", anchorB, storage);

      expect(loadUserTempAnchors("user_a", "trip_1", storage)).toHaveLength(1);
      expect(loadUserTempAnchors("user_b", "trip_1", storage)).toHaveLength(1);
      expect(storage.getItem(getTempAnchorsStorageKey("user_a"))).toContain(
        "新宿南口",
      );

      removeUserTempAnchor("user_b", "anc_2", "trip_1", storage);
      expect(loadUserTempAnchors("user_b", "trip_1", storage)).toEqual([]);

      await clearClientOfflineState({
        storage,
        store: createLocalStorageSnapshotStore(storage),
        deleteDatabase: () => undefined,
        cacheStorage: null,
        serviceWorker: null,
      });

      expect(loadUserTempAnchors("user_a", "trip_1", storage)).toEqual([]);
      expect(storage.getItem(getTempAnchorsStorageKey("user_a"))).toBeNull();
    });
  });
});
