import { describe, expect, it } from "vitest";
import {
  copyTripDaySchema,
  createItineraryItemSchema,
  moveItineraryItemSchema,
  planBSwapRequestSchema,
  reorderItineraryItemSchema,
  reorderOrMoveItineraryItemSchema,
  swapTripDaysSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
} from "@/lib/validations/itinerary";

describe("itinerary Zod validation schemas", () => {
  it("accepts a valid scheduled item and normalizes blank optional strings to null", () => {
    const parsed = createItineraryItemSchema.safeParse({
      tripDayId: "day_cuid2_id",
      status: "scheduled",
      category: "food",
      title: "  築地市場早餐  ",
      startTime: "08:30",
      endTime: "10:00",
      locationName: "  築地場外市場  ",
      address: "   ",
      localAddress: "東京都中央区築地4丁目",
      mapUrl: "",
      notes: "  早點排隊  ",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.title).toBe("築地市場早餐");
      expect(parsed.data.locationName).toBe("築地場外市場");
      expect(parsed.data.address).toBeNull();
      expect(parsed.data.mapUrl).toBeNull();
      expect(parsed.data.notes).toBe("早點排隊");
    }
  });

  it("enforces status/tripDayId consistency", () => {
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "scheduled",
        category: "food",
        title: "無歸屬日期",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_123",
        status: "wishlist",
        category: "food",
        title: "靈感卻帶日期",
      }).success,
    ).toBe(false);

    expect(
      updateItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "attraction",
        title: "東京鐵塔",
      }).success,
    ).toBe(true);
  });

  it("validates HH:mm time format and rejects endTime earlier than startTime", () => {
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_123",
        status: "scheduled",
        category: "flight",
        title: "出發航班",
        startTime: "24:00",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_123",
        status: "scheduled",
        category: "flight",
        title: "出發航班",
        startTime: "9:30",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_123",
        status: "scheduled",
        category: "attraction",
        title: "淺草寺",
        startTime: "14:00",
        endTime: "13:00",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_123",
        status: "scheduled",
        category: "attraction",
        title: "淺草寺",
        startTime: "14:00",
        endTime: "14:00",
      }).success,
    ).toBe(true);
  });

  it("rejects unsafe mapUrl protocols, out-of-range coordinates, and invalid categories", () => {
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "XSS link",
        mapUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Data URI",
        mapUrl: "data:text/html,hello",
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Bad lat",
        lat: 91,
        lng: 139.7,
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Bad lng",
        lat: 35.7,
        lng: -181,
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Missing lng",
        lat: 35.7,
        lng: null,
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Missing lat",
        lat: null,
        lng: 139.7,
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "NaN coord",
        lat: Number.NaN,
        lng: 139.7,
      }).success,
    ).toBe(false);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Paired coords",
        lat: 35.7148,
        lng: 139.7967,
      }).success,
    ).toBe(true);

    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        category: "unknown_cat",
        title: "Bad category",
      }).success,
    ).toBe(false);
  });

  it("validates trip day update and reorder inputs", () => {
    const dayParsed = updateTripDaySchema.safeParse({
      title: "  淺草與晴空塔  ",
      notes: "  ",
    });
    expect(dayParsed.success).toBe(true);
    if (dayParsed.success) {
      expect(dayParsed.data.title).toBe("淺草與晴空塔");
      expect(dayParsed.data.notes).toBeNull();
    }

    expect(
      reorderItineraryItemSchema.safeParse({
        itemId: "item_1",
        direction: "up",
      }).success,
    ).toBe(true);

    expect(
      reorderItineraryItemSchema.safeParse({
        itemId: "item_1",
        direction: "left",
      }).success,
    ).toBe(false);
  });

  it("validates drag-and-drop move inputs and combined reorder/move schema", () => {
    expect(
      moveItineraryItemSchema.safeParse({
        itemId: "item_1",
        targetTripDayId: "day_2",
        targetIndex: 0,
      }).success,
    ).toBe(true);

    expect(
      moveItineraryItemSchema.safeParse({
        itemId: "item_1",
        targetTripDayId: null,
        targetIndex: 2,
      }).success,
    ).toBe(true);

    expect(
      moveItineraryItemSchema.safeParse({
        itemId: "item_1",
        targetTripDayId: null,
        targetIndex: -1,
      }).success,
    ).toBe(false);

    expect(
      moveItineraryItemSchema.safeParse({
        itemId: "item_1",
        targetTripDayId: "day_2",
        targetIndex: 1.5,
      }).success,
    ).toBe(false);

    expect(
      reorderOrMoveItineraryItemSchema.safeParse({
        itemId: "item_1",
        direction: "down",
      }).success,
    ).toBe(true);

    expect(
      reorderOrMoveItineraryItemSchema.safeParse({
        itemId: "item_1",
        targetTripDayId: "day_1",
        targetIndex: 0,
      }).success,
    ).toBe(true);
  });

  it("validates M2 bookingStatus, localName/localPhone anti-injection, span, and Plan B invariants", () => {
    // Valid multi-day overnight hotel/sleeper train with endTime < startTime
    const validOvernight = createItineraryItemSchema.safeParse({
      tripDayId: "day_1",
      spanEndDayId: "day_3",
      status: "scheduled",
      bookingStatus: "booked",
      isPlanB: false,
      category: "lodging",
      title: "箱根溫泉旅館",
      startTime: "15:00",
      endTime: "11:00",
      localName: "強羅花壇",
      localPhone: "+81 (0)460-82-3331",
    });
    expect(validOvernight.success).toBe(true);

    // Reject phone injection attempts
    for (const badPhone of ["+81-3-1234;99", "tel:+81123", "03-1234-ext5", "abc"]) {
      const badPhoneRes = createItineraryItemSchema.safeParse({
        tripDayId: "day_1",
        status: "scheduled",
        category: "food",
        title: "測試電話",
        localPhone: badPhone,
      });
      expect(badPhoneRes.success).toBe(false);
    }

    // Reject Plan B on wishlist
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        status: "wishlist",
        isPlanB: true,
        category: "attraction",
        title: "靈感不可為 Plan B",
      }).success,
    ).toBe(false);

    // Reject spanEndDayId on wishlist
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: null,
        spanEndDayId: "day_2",
        status: "wishlist",
        category: "lodging",
        title: "靈感不可跨日",
      }).success,
    ).toBe(false);

    // Reject Plan B + span combination
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_1",
        spanEndDayId: "day_2",
        status: "scheduled",
        isPlanB: true,
        category: "lodging",
        title: "跨日不可為 Plan B",
      }).success,
    ).toBe(false);

    // Reject spanEndDayId === tripDayId
    expect(
      createItineraryItemSchema.safeParse({
        tripDayId: "day_1",
        spanEndDayId: "day_1",
        status: "scheduled",
        category: "lodging",
        title: "同日不可跨日",
      }).success,
    ).toBe(false);

    // Day swap & copy schemas
    expect(
      swapTripDaysSchema.safeParse({ sourceDayId: "day_1", targetDayId: "day_1" }).success,
    ).toBe(false);
    expect(
      swapTripDaysSchema.safeParse({ sourceDayId: "day_1", targetDayId: "day_2" }).success,
    ).toBe(true);
    expect(
      copyTripDaySchema.safeParse({ sourceDayId: "day_1", targetDayId: "day_1" }).success,
    ).toBe(false);
    expect(
      copyTripDaySchema.safeParse({ sourceDayId: "day_1", targetDayId: "day_2" }).success,
    ).toBe(true);

    // Plan B swap request schema
    expect(
      planBSwapRequestSchema.safeParse({ action: "promote" }).success,
    ).toBe(true);
    expect(
      planBSwapRequestSchema.safeParse({ action: "swap", targetMainItemId: "main_1" }).success,
    ).toBe(true);
    expect(
      planBSwapRequestSchema.safeParse({ action: "swap" }).success,
    ).toBe(false);
  });
});
