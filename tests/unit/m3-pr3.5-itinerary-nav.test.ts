import { describe, expect, it } from "vitest";
import {
  buildItineraryNavUrl,
  detectOngoingTripDayNumber,
  formatCollapsedDaySummary,
  formatShortMonthDay,
  formatShortWeekdayZh,
  parseItineraryNavQuery,
  resolveHighlightItemTarget,
} from "@/lib/itinerary-nav";

describe("M3 PR #3.5 itinerary navigation helpers", () => {
  const validDays = [1, 2, 3, 4, 5, 6, 7, 8];

  describe("detectOngoingTripDayNumber", () => {
    it("returns null before trip start or after trip end", () => {
      const before = detectOngoingTripDayNumber({
        startDate: "2027-03-10",
        endDate: "2027-03-15",
        timezone: "Asia/Tokyo",
        dayNumbers: [1, 2, 3, 4, 5, 6],
        now: new Date("2027-03-09T14:00:00Z"), // 2027-03-09 23:00 JST
      });
      expect(before).toBeNull();

      const after = detectOngoingTripDayNumber({
        startDate: "2027-03-10",
        endDate: "2027-03-15",
        timezone: "Asia/Tokyo",
        dayNumbers: [1, 2, 3, 4, 5, 6],
        now: new Date("2027-03-15T15:30:00Z"), // 2027-03-16 00:30 JST
      });
      expect(after).toBeNull();
    });

    it("detects Day 1 and mid-trip day respecting trip timezone boundary", () => {
      // 2027-03-09T15:30:00Z is 2027-03-10 00:30 in Asia/Tokyo (Day 1!)
      const dayOneJst = detectOngoingTripDayNumber({
        startDate: "2027-03-10",
        endDate: "2027-03-15",
        timezone: "Asia/Tokyo",
        dayNumbers: [1, 2, 3, 4, 5, 6],
        now: new Date("2027-03-09T15:30:00Z"),
      });
      expect(dayOneJst).toBe(1);

      // 2027-03-14T02:00:00Z is 2027-03-14 11:00 in Asia/Tokyo (Day 5)
      const dayFive = detectOngoingTripDayNumber({
        startDate: "2027-03-10",
        endDate: "2027-03-15",
        timezone: "Asia/Tokyo",
        dayNumbers: [1, 2, 3, 4, 5, 6],
        now: new Date("2027-03-14T02:00:00Z"),
      });
      expect(dayFive).toBe(5);
    });

    it("falls back safely to UTC when timezone is invalid", () => {
      const day = detectOngoingTripDayNumber({
        startDate: "2027-03-10",
        endDate: "2027-03-12",
        timezone: "Invalid/Zone",
        dayNumbers: [1, 2, 3],
        now: new Date("2027-03-11T10:00:00Z"),
      });
      expect(day).toBe(2);
    });
  });

  describe("parseItineraryNavQuery", () => {
    it("parses wishlist and map views", () => {
      expect(
        parseItineraryNavQuery({
          viewParam: "wishlist",
          dayParam: "8",
          validDayNumbers: validDays,
          defaultTodayDayNumber: 3,
        }),
      ).toEqual({
        view: "wishlist",
        focusedDayNumber: null,
        highlightItemId: null,
        highlightPinId: null,
      });

      expect(
        parseItineraryNavQuery({
          viewParam: "map",
          highlightPinParam: "pin-1",
          validDayNumbers: validDays,
          defaultTodayDayNumber: 3,
        }),
      ).toEqual({
        view: "map",
        focusedDayNumber: null,
        highlightItemId: null,
        highlightPinId: "pin-1",
      });
    });

    it("parses valid day, day=all, and defaults properly", () => {
      expect(
        parseItineraryNavQuery({
          dayParam: "8",
          validDayNumbers: validDays,
          defaultTodayDayNumber: 3,
        }),
      ).toEqual({
        view: "timeline",
        focusedDayNumber: 8,
        highlightItemId: null,
        highlightPinId: null,
      });

      expect(
        parseItineraryNavQuery({
          dayParam: "all",
          validDayNumbers: validDays,
          defaultTodayDayNumber: 3,
        }),
      ).toEqual({
        view: "timeline",
        focusedDayNumber: null,
        highlightItemId: null,
        highlightPinId: null,
      });

      // Ongoing trip auto-focuses today when no query param is present
      expect(
        parseItineraryNavQuery({
          validDayNumbers: validDays,
          defaultTodayDayNumber: 4,
        }),
      ).toEqual({
        view: "timeline",
        focusedDayNumber: 4,
        highlightItemId: null,
        highlightPinId: null,
      });

      // Non-ongoing trip defaults to all-days (null)
      expect(
        parseItineraryNavQuery({
          validDayNumbers: validDays,
          defaultTodayDayNumber: null,
        }),
      ).toEqual({
        view: "timeline",
        focusedDayNumber: null,
        highlightItemId: null,
        highlightPinId: null,
      });
    });

    it("silently degrades out-of-bounds and malformed params without throwing", () => {
      for (const badDay of ["999", "0", "-3", "1.5", "abc", ""]) {
        expect(
          parseItineraryNavQuery({
            dayParam: badDay,
            validDayNumbers: validDays,
            defaultTodayDayNumber: null,
          }),
        ).toEqual({
          view: "timeline",
          focusedDayNumber: null,
          highlightItemId: null,
          highlightPinId: null,
        });

        expect(
          parseItineraryNavQuery({
            dayParam: badDay,
            validDayNumbers: validDays,
            defaultTodayDayNumber: 2,
          }),
        ).toEqual({
          view: "timeline",
          focusedDayNumber: 2,
          highlightItemId: null,
          highlightPinId: null,
        });
      }

      // Unknown view and string[] query arrays degrade safely
      expect(
        parseItineraryNavQuery({
          viewParam: ["bogus", "wishlist"],
          dayParam: ["5", "9"],
          highlightItemParam: ["item-abc"],
          validDayNumbers: validDays,
          defaultTodayDayNumber: null,
        }),
      ).toEqual({
        view: "timeline",
        focusedDayNumber: 5,
        highlightItemId: "item-abc",
        highlightPinId: null,
      });
    });
  });

  describe("buildItineraryNavUrl", () => {
    it("serializes wishlist, map, single day, and all-days URLs cleanly", () => {
      const base = "/trips/trip-123";
      expect(
        buildItineraryNavUrl(base, {
          view: "wishlist",
          focusedDayNumber: null,
        }),
      ).toBe("/trips/trip-123?view=wishlist");

      expect(
        buildItineraryNavUrl(base, {
          view: "map",
          focusedDayNumber: null,
        }),
      ).toBe("/trips/trip-123?view=map");

      expect(
        buildItineraryNavUrl(base, {
          view: "timeline",
          focusedDayNumber: 8,
        }),
      ).toBe("/trips/trip-123?day=8");

      expect(
        buildItineraryNavUrl(base, {
          view: "timeline",
          focusedDayNumber: null,
          isOngoingTrip: false,
        }),
      ).toBe("/trips/trip-123");

      expect(
        buildItineraryNavUrl(base, {
          view: "timeline",
          focusedDayNumber: null,
          isOngoingTrip: true,
        }),
      ).toBe("/trips/trip-123?day=all");

      expect(
        buildItineraryNavUrl(base, {
          view: "timeline",
          focusedDayNumber: null,
          explicitAll: true,
        }),
      ).toBe("/trips/trip-123?day=all");
    });
  });

  describe("date and collapsed summary formatting", () => {
    it("formats short M/D and Traditional Chinese weekday", () => {
      expect(formatShortMonthDay("2027-03-01")).toBe("3/1");
      expect(formatShortMonthDay("2027-12-25")).toBe("12/25");
      expect(formatShortWeekdayZh("2027-03-01")).toBe("週一");
      expect(formatShortWeekdayZh("2027-03-07")).toBe("週日");
    });

    it("formats 0 stops, 1-2 stops, 3 stops, and >3 stops truncation", () => {
      const empty = formatCollapsedDaySummary({
        dayNumber: 1,
        calendarDate: "2027-03-01",
        items: [],
      });
      expect(empty.stopCount).toBe(0);
      expect(empty.previewText).toBe("尚無排程");
      expect(empty.summaryLine).toBe("Day 1 · 3/1 (週一) · 0 站 · 尚無排程");

      const twoStops = formatCollapsedDaySummary({
        dayNumber: 2,
        calendarDate: "2027-03-02",
        items: [
          { title: "那霸機場", arrivedAt: "2027-03-02T01:00:00Z", isTimeLocked: true },
          { title: "國際通散步", arrivedAt: "2027-03-02T04:00:00Z", isTimeLocked: false },
        ],
      });
      expect(twoStops.stopCount).toBe(2);
      expect(twoStops.hasMoreItems).toBe(false);
      expect(twoStops.allArrived).toBe(true);
      expect(twoStops.lockedCount).toBe(1);
      expect(twoStops.previewText).toBe("那霸機場、國際通散步");
      expect(twoStops.summaryLine).toBe(
        "Day 2 · 3/2 (週二) · 2 站 · 那霸機場、國際通散步",
      );

      const threeStops = formatCollapsedDaySummary({
        dayNumber: 3,
        calendarDate: "2027-03-03",
        items: [
          { title: "第一站" },
          { title: "第二站" },
          { title: "第三站" },
        ],
      });
      expect(threeStops.hasMoreItems).toBe(false);
      expect(threeStops.previewText).toBe("第一站、第二站、第三站");

      const fourStops = formatCollapsedDaySummary({
        dayNumber: 4,
        calendarDate: "2027-03-04",
        items: [
          { title: "首里城", arrivedAt: "2027-03-04T02:00:00Z" },
          { title: "玉泉洞" },
          { title: "系滿漁市場", isTimeLocked: true },
          { title: "瀨長島看夕陽" },
        ],
      });
      expect(fourStops.stopCount).toBe(4);
      expect(fourStops.hasMoreItems).toBe(true);
      expect(fourStops.allArrived).toBe(false);
      expect(fourStops.arrivedCount).toBe(1);
      expect(fourStops.lockedCount).toBe(1);
      expect(fourStops.previewText).toBe("首里城、玉泉洞、系滿漁市場…");
    });
  });

  describe("resolveHighlightItemTarget", () => {
    const days = [
      { id: "d1", dayNumber: 1 },
      { id: "d8", dayNumber: 8 },
    ];
    const items = [
      { id: "it-1", status: "scheduled", tripDayId: "d8", isPlanB: false },
      { id: "it-2", status: "scheduled", tripDayId: "d1", isPlanB: true },
      { id: "it-3", status: "wishlist", tripDayId: null, isPlanB: false },
    ];

    it("resolves scheduled, Plan B, wishlist, and missing items", () => {
      expect(
        resolveHighlightItemTarget({ itemId: "it-1", items, days }),
      ).toEqual({
        view: "timeline",
        dayNumber: 8,
        isPlanB: false,
        dayId: "d8",
      });

      expect(
        resolveHighlightItemTarget({ itemId: "it-2", items, days }),
      ).toEqual({
        view: "timeline",
        dayNumber: 1,
        isPlanB: true,
        dayId: "d1",
      });

      expect(
        resolveHighlightItemTarget({ itemId: "it-3", items, days }),
      ).toEqual({
        view: "wishlist",
        dayNumber: null,
        isPlanB: false,
        dayId: null,
      });

      expect(
        resolveHighlightItemTarget({ itemId: "missing", items, days }),
      ).toBeNull();
    });
  });
});
