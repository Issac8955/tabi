import { describe, expect, it } from "vitest";
import {
  calculateDayLegDistances,
  detectDayTimeOverlaps,
  type AnalyzableItineraryItem,
} from "@/lib/itinerary-analysis";

function makeItem(
  overrides: Partial<AnalyzableItineraryItem> & { id: string; title: string },
): AnalyzableItineraryItem {
  return {
    status: "scheduled",
    bookingStatus: "booked",
    isPlanB: false,
    spanEndDayId: null,
    sortOrder: 0,
    startTime: null,
    endTime: null,
    lat: null,
    lng: null,
    ...overrides,
  };
}

describe("Day route sanity & overlap detection", () => {
  it("calculates Haversine leg distances and flags long jumps & backtracks while ignoring Plan B and cancelled items", () => {
    const items: AnalyzableItineraryItem[] = [
      makeItem({
        id: "a",
        title: "札幌車站",
        sortOrder: 0,
        lat: 43.0686,
        lng: 141.3508,
      }),
      makeItem({
        id: "planb_ignored",
        title: "Plan B 博物館",
        isPlanB: true,
        sortOrder: 1,
        lat: 43.2,
        lng: 141.0,
      }),
      makeItem({
        id: "cancelled_ignored",
        title: "已取消纜車",
        bookingStatus: "cancelled",
        sortOrder: 2,
        lat: 43.5,
        lng: 141.9,
      }),
      makeItem({
        id: "b",
        title: "小樽運河",
        sortOrder: 3,
        lat: 43.1995,
        lng: 141.0021, // ~32km from Sapporo -> long jump
      }),
      makeItem({
        id: "c",
        title: "大通公園",
        sortOrder: 4,
        lat: 43.0604,
        lng: 141.3512, // returns right back near A -> backtrack + long jump
      }),
    ];

    const analysis = calculateDayLegDistances(items);
    expect(analysis.legs).toHaveLength(2);
    expect(analysis.legs[0]?.fromItemId).toBe("a");
    expect(analysis.legs[0]?.toItemId).toBe("b");
    expect(analysis.legs[0]?.distanceKm).toBeGreaterThan(30);
    expect(analysis.legs[0]?.isLongJump).toBe(true);
    expect(analysis.legs[0]?.isBacktrack).toBe(false);

    expect(analysis.legs[1]?.fromItemId).toBe("b");
    expect(analysis.legs[1]?.toItemId).toBe("c");
    expect(analysis.legs[1]?.isLongJump).toBe(true);
    expect(analysis.legs[1]?.isBacktrack).toBe(true);
    expect(analysis.legs[1]?.hint).toContain("折返");
  });

  it("detects overlapping time intervals, skips adjacent slots, and ignores Plan B & cancelled items", () => {
    const items: AnalyzableItineraryItem[] = [
      makeItem({
        id: "1",
        title: "上午景點",
        sortOrder: 0,
        startTime: "09:00",
        endTime: "10:30",
      }),
      makeItem({
        id: "2",
        title: "無縫接軌午餐",
        sortOrder: 1,
        startTime: "10:30",
        endTime: "12:00", // Adjacent to 10:30 -> NOT an overlap
      }),
      makeItem({
        id: "3",
        title: "衝突咖啡館",
        sortOrder: 2,
        startTime: "11:15",
        endTime: "12:30", // Overlaps with 10:30-12:00
      }),
      makeItem({
        id: "4_planb",
        title: "Plan B 重疊不計",
        isPlanB: true,
        sortOrder: 3,
        startTime: "09:30",
        endTime: "10:00",
      }),
      makeItem({
        id: "5_cancelled",
        title: "已取消重疊不計",
        bookingStatus: "cancelled",
        sortOrder: 4,
        startTime: "09:30",
        endTime: "10:00",
      }),
      makeItem({
        id: "6_notime",
        title: "彈性散步",
        sortOrder: 5,
        startTime: null,
        endTime: null,
      }),
    ];

    const result = detectDayTimeOverlaps(items);
    expect(result.overlaps).toHaveLength(1);
    expect(result.overlaps[0]?.firstItemId).toBe("2");
    expect(result.overlaps[0]?.secondItemId).toBe("3");
    expect(result.overlappingItemIds).toEqual(["2", "3"]);
    expect(result.missingTimeItemIds).toEqual(["6_notime"]);
  });
});
