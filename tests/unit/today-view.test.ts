import { describe, expect, it } from "vitest";
import { computeTodayViewState, getZonedDateAndTime } from "@/lib/today-view";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripDayRecord, TripRecord } from "@/services/trips";

const baseTrip: TripRecord = {
  id: "trip_1",
  title: "東京五日賞櫻",
  destination: "東京",
  startDate: "2026-04-02",
  endDate: "2026-04-04",
  timezone: "Asia/Tokyo",
  baseCurrency: "JPY",
  createdAt: new Date("2026-03-01T00:00:00Z"),
  updatedAt: new Date("2026-03-01T00:00:00Z"),
};

const baseDays: TripDayRecord[] = [
  {
    id: "day_1",
    tripId: "trip_1",
    dayNumber: 1,
    title: "抵達東京",
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "day_2",
    tripId: "trip_1",
    dayNumber: 2,
    title: "淺草與晴空塔",
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "day_3",
    tripId: "trip_1",
    dayNumber: 3,
    title: "返程",
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

function makeItem(
  overrides: Partial<ItineraryItemRecord> & { id: string; title: string },
): ItineraryItemRecord {
  return {
    tripId: "trip_1",
    tripDayId: "day_1",
    status: "scheduled",
    category: "attraction",
    startTime: null,
    endTime: null,
    locationName: null,
    address: null,
    localAddress: null,
    mapUrl: null,
    lat: null,
    lng: null,
    sortOrder: 0,
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("Today View timezone & state logic", () => {
  it("converts UTC instant to destination IANA date & HH:mm across UTC midnight", () => {
    // 2026-04-01 16:30 UTC == 2026-04-02 01:30 JST (Asia/Tokyo)
    const tokyo = getZonedDateAndTime(
      "Asia/Tokyo",
      new Date("2026-04-01T16:30:00Z"),
    );
    expect(tokyo).toEqual({ date: "2026-04-02", time: "01:30" });
  });

  it("computes 'before' state with daysUntilDeparture and Day 1 preview", () => {
    const items = [
      makeItem({ id: "i1", tripDayId: "day_1", title: "成田機場接駁", sortOrder: 0 }),
      makeItem({ id: "i2", tripDayId: "day_2", title: "淺草寺", sortOrder: 0 }),
    ];

    // 2026-03-30 10:00 JST -> 3 days before 2026-04-02
    const state = computeTodayViewState({
      trip: baseTrip,
      days: baseDays,
      items,
      now: new Date("2026-03-30T01:00:00Z"),
    });

    expect(state.phase).toBe("before");
    if (state.phase === "before") {
      expect(state.daysUntilDeparture).toBe(3);
      expect(state.dayOne?.id).toBe("day_1");
      expect(state.dayOneItems.map((i) => i.id)).toEqual(["i1"]);
    }
  });

  it("computes 'during' state and selects ongoing, next upcoming, or untimed NEXT UP item", () => {
    const day2Items = [
      makeItem({
        id: "m1",
        tripDayId: "day_2",
        title: "築地早餐",
        startTime: "08:00",
        endTime: "09:30",
        sortOrder: 0,
      }),
      makeItem({
        id: "m2",
        tripDayId: "day_2",
        title: "淺草寺參拜",
        startTime: "10:30",
        endTime: "12:00",
        sortOrder: 1,
      }),
      makeItem({
        id: "m3",
        tripDayId: "day_2",
        title: "晴空塔展望",
        startTime: "14:00",
        sortOrder: 2,
      }),
    ];

    // 2026-04-03 11:00 JST (ongoing m2: 10:30-12:00)
    const ongoingState = computeTodayViewState({
      trip: baseTrip,
      days: baseDays,
      items: day2Items,
      now: new Date("2026-04-03T02:00:00Z"),
    });
    expect(ongoingState.phase).toBe("during");
    if (ongoingState.phase === "during") {
      expect(ongoingState.currentDayNumber).toBe(2);
      expect(ongoingState.nextUpItem?.id).toBe("m2");
    }

    // 2026-04-03 12:30 JST (m2 finished, m3 upcoming at 14:00)
    const upcomingState = computeTodayViewState({
      trip: baseTrip,
      days: baseDays,
      items: day2Items,
      now: new Date("2026-04-03T03:30:00Z"),
    });
    expect(upcomingState.phase).toBe("during");
    if (upcomingState.phase === "during") {
      expect(upcomingState.nextUpItem?.id).toBe("m3");
    }

    // 2026-04-03 15:00 JST (all timed items started/passed -> null)
    const doneState = computeTodayViewState({
      trip: baseTrip,
      days: baseDays,
      items: day2Items,
      now: new Date("2026-04-03T06:00:00Z"),
    });
    expect(doneState.phase).toBe("during");
    if (doneState.phase === "during") {
      expect(doneState.nextUpItem).toBeNull();
    }
  });

  it("computes 'after' state with daysSinceReturn and scheduled/wishlist summary", () => {
    const items = [
      makeItem({ id: "i1", tripDayId: "day_1", title: "Day1 活動" }),
      makeItem({
        id: "i2",
        tripDayId: null,
        status: "wishlist",
        title: "下次再去",
      }),
    ];

    // 2026-04-06 10:00 JST -> 2 days after 2026-04-04
    const state = computeTodayViewState({
      trip: baseTrip,
      days: baseDays,
      items,
      now: new Date("2026-04-06T01:00:00Z"),
    });

    expect(state.phase).toBe("after");
    if (state.phase === "after") {
      expect(state.daysSinceReturn).toBe(2);
      expect(state.scheduledCount).toBe(1);
      expect(state.wishlistCount).toBe(1);
    }
  });
});
