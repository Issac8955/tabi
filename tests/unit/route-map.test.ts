import { describe, expect, it } from "vitest";
import {
  buildDayRoutes,
  DAY_ROUTE_COLORS,
  DEFAULT_MAP_CENTER,
  filterRouteView,
  formatDistanceKm,
  getInitialCenterForTimezone,
  haversineDistanceKm,
  OSM_TILE_REFERRER_POLICY,
  OSM_TILE_URL,
} from "@/lib/route-map";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

function makeDay(id: string, dayNumber: number, title: string | null = null): TripDayRecord {
  const now = new Date("2026-04-01T00:00:00Z");
  return {
    id,
    tripId: "trip_1",
    dayNumber,
    title,
    notes: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeItem(
  overrides: Partial<ItineraryItemWithVotes> & Pick<ItineraryItemWithVotes, "id" | "title">,
): ItineraryItemWithVotes {
  const now = new Date("2026-04-01T00:00:00Z");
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
    voteCount: 0,
    hasVoted: false,
    ...overrides,
  };
}

describe("route-map pure helpers", () => {
  it("computes haversine distance accurately", () => {
    expect(haversineDistanceKm(35.7148, 139.7967, 35.7148, 139.7967)).toBe(0);

    // Senso-ji (35.7148, 139.7967) to Tokyo Tower (35.6586, 139.7454) ~ 7.77 km
    const dist = haversineDistanceKm(35.7148, 139.7967, 35.6586, 139.7454);
    expect(dist).toBeGreaterThan(7.4);
    expect(dist).toBeLessThan(8.1);
  });

  it("formats short and long distances cleanly", () => {
    expect(formatDistanceKm(0.45)).toBe("450 m");
    expect(formatDistanceKm(0.9994)).toBe("999 m");
    expect(formatDistanceKm(1)).toBe("1.0 km");
    expect(formatDistanceKm(2.36)).toBe("2.4 km");
  });

  it("groups scheduled items by day in sortOrder, ignores wishlist, and separates pinned/unpinned", () => {
    const days = [makeDay("day_1", 1, "淺草"), makeDay("day_2", 2, "澀谷")];
    const items = [
      makeItem({
        id: "item_1b",
        tripDayId: "day_1",
        title: "東京晴空塔",
        sortOrder: 2,
        lat: 35.7101,
        lng: 139.8107,
      }),
      makeItem({
        id: "item_1_unpinned",
        tripDayId: "day_1",
        title: "仲見世通小吃",
        sortOrder: 1,
        lat: null,
        lng: null,
      }),
      makeItem({
        id: "item_1a",
        tripDayId: "day_1",
        title: "淺草寺",
        sortOrder: 0,
        lat: 35.7148,
        lng: 139.7967,
      }),
      makeItem({
        id: "item_wish",
        tripDayId: null,
        status: "wishlist",
        title: "靈感備案",
        sortOrder: 0,
        lat: 35.68,
        lng: 139.76,
      }),
      makeItem({
        id: "item_2a",
        tripDayId: "day_2",
        title: "明治神宮",
        sortOrder: 0,
        lat: 35.6764,
        lng: 139.6993,
      }),
    ];

    const routes = buildDayRoutes(days, items, "2026-04-01");
    expect(routes).toHaveLength(2);

    const day1 = routes[0]!;
    expect(day1.day.id).toBe("day_1");
    expect(day1.calendarDate).toBe("2026-04-01");
    expect(day1.color).toBe(DAY_ROUTE_COLORS[0]);
    expect(day1.pinnedStops).toHaveLength(2);
    expect(day1.unpinnedItems).toHaveLength(1);
    expect(day1.unpinnedItems[0]?.id).toBe("item_1_unpinned");

    expect(day1.pinnedStops[0]?.item.id).toBe("item_1a");
    expect(day1.pinnedStops[0]?.stopNumber).toBe(1);
    expect(day1.pinnedStops[0]?.distanceFromPrevKm).toBeNull();

    expect(day1.pinnedStops[1]?.item.id).toBe("item_1b");
    expect(day1.pinnedStops[1]?.stopNumber).toBe(2);
    expect(day1.pinnedStops[1]?.distanceFromPrevKm).toBeGreaterThan(1.2);
    expect(day1.pinnedStops[1]?.distanceFromPrevKm).toBeLessThan(1.5);

    expect(day1.polylinePoints).toEqual([
      [35.7148, 139.7967],
      [35.7101, 139.8107],
    ]);
    expect(day1.totalDistanceKm).toBeCloseTo(
      day1.pinnedStops[1]!.distanceFromPrevKm!,
      5,
    );

    const day2 = routes[1]!;
    expect(day2.calendarDate).toBe("2026-04-02");
    expect(day2.color).toBe(DAY_ROUTE_COLORS[1]);
    expect(day2.pinnedStops).toHaveLength(1);
    expect(day2.totalDistanceKm).toBe(0);
  });

  it("filters routes by 'all' or specific dayId and handles unknown dayId", () => {
    const days = [makeDay("day_1", 1), makeDay("day_2", 2)];
    const items = [
      makeItem({
        id: "i1",
        tripDayId: "day_1",
        title: "Stop 1",
        lat: 35.71,
        lng: 139.79,
      }),
      makeItem({
        id: "i2",
        tripDayId: "day_2",
        title: "Stop 2",
        lat: null,
        lng: null,
      }),
    ];

    const routes = buildDayRoutes(days, items, "2026-04-01");

    const allSummary = filterRouteView(routes, "all");
    expect(allSummary.visibleRoutes).toHaveLength(2);
    expect(allSummary.totalPinnedCount).toBe(1);
    expect(allSummary.totalUnpinnedCount).toBe(1);
    expect(allSummary.boundsPoints).toEqual([[35.71, 139.79]]);

    const day2Summary = filterRouteView(routes, "day_2");
    expect(day2Summary.visibleRoutes).toHaveLength(1);
    expect(day2Summary.visibleRoutes[0]?.day.id).toBe("day_2");
    expect(day2Summary.totalPinnedCount).toBe(0);
    expect(day2Summary.totalUnpinnedCount).toBe(1);
    expect(day2Summary.boundsPoints).toEqual([]);

    const missingSummary = filterRouteView(routes, "non_existent");
    expect(missingSummary.visibleRoutes).toEqual([]);
    expect(missingSummary.totalPinnedCount).toBe(0);
    expect(missingSummary.totalUnpinnedCount).toBe(0);
  });

  it("resolves initial center for known timezones and falls back safely", () => {
    expect(getInitialCenterForTimezone("Asia/Tokyo")).toEqual({
      lat: 35.6762,
      lng: 139.6503,
      zoom: 11,
    });
    expect(getInitialCenterForTimezone("Asia/Hong_Kong")).toEqual({
      lat: 22.3193,
      lng: 114.1694,
      zoom: 11,
    });
    expect(getInitialCenterForTimezone("Europe/Paris")).toEqual({
      lat: 48.8566,
      lng: 2.3522,
      zoom: 11,
    });
    expect(getInitialCenterForTimezone("Unknown/Zone")).toEqual(
      DEFAULT_MAP_CENTER,
    );
  });

  it("uses official standard OpenStreetMap tile URL and strict-origin referrer policy", () => {
    expect(OSM_TILE_URL).toBe(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    );
    expect(OSM_TILE_REFERRER_POLICY).toBe("strict-origin");
  });

  it("excludes Plan B items from day map routes and coordinate counts", () => {
    const days = [makeDay("day_1", 1)];
    const items = [
      makeItem({
        id: "main_1",
        tripDayId: "day_1",
        title: "淺草寺",
        lat: 35.7148,
        lng: 139.7967,
        isPlanB: false,
      }),
      makeItem({
        id: "planb_1",
        tripDayId: "day_1",
        title: "晴空塔（雨天備案）",
        lat: 35.7101,
        lng: 139.8107,
        isPlanB: true,
      }),
    ];

    const routes = buildDayRoutes(days, items, "2026-04-01");
    expect(routes).toHaveLength(1);
    expect(routes[0]?.pinnedStops.map((stop) => stop.item.id)).toEqual(["main_1"]);
    expect(routes[0]?.unpinnedItems).toEqual([]);
  });
});
