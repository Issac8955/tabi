import { describe, expect, it } from "vitest";
import {
  addDaysToIsoDate,
  calculateTripDayCount,
  isValidIanaTimeZone,
  isValidIsoDate,
} from "@/lib/date";
import {
  createTripSchema,
  deleteTripConfirmSchema,
  updateTripSchema,
} from "@/lib/validations/trip";

describe("calendar date utilities", () => {
  it("validates strict YYYY-MM-DD calendar dates including leap years", () => {
    expect(isValidIsoDate("2026-04-01")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026/04/01")).toBe(false);
    expect(isValidIsoDate("invalid")).toBe(false);
  });

  it("calculates inclusive trip day count across months, years, and leap years", () => {
    expect(calculateTripDayCount("2026-04-01", "2026-04-01")).toBe(1);
    expect(calculateTripDayCount("2026-04-01", "2026-04-05")).toBe(5);
    expect(calculateTripDayCount("2028-02-28", "2028-03-01")).toBe(3);
    expect(calculateTripDayCount("2026-12-30", "2027-01-02")).toBe(4);
  });

  it("adds days to an ISO date without timezone drift", () => {
    expect(addDaysToIsoDate("2028-02-28", 0)).toBe("2028-02-28");
    expect(addDaysToIsoDate("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysToIsoDate("2028-02-28", 2)).toBe("2028-03-01");
    expect(addDaysToIsoDate("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("validates IANA timezones", () => {
    expect(isValidIanaTimeZone("Asia/Tokyo")).toBe(true);
    expect(isValidIanaTimeZone("Asia/Hong_Kong")).toBe(true);
    expect(isValidIanaTimeZone("Asia/Osaka")).toBe(false);
    expect(isValidIanaTimeZone("Invalid/Zone")).toBe(false);
  });
});

describe("trip Zod validation schemas", () => {
  const validPayload = {
    title: "  東京五日賞櫻  ",
    destination: "  東京  ",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    timezone: "Asia/Tokyo",
  };

  it("accepts a valid payload, trims strings, and defaults baseCurrency to HKD", () => {
    const parsed = createTripSchema.safeParse(validPayload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.title).toBe("東京五日賞櫻");
      expect(parsed.data.destination).toBe("東京");
      expect(parsed.data.baseCurrency).toBe("HKD");
    }
  });

  it("rejects endDate earlier than startDate", () => {
    const parsed = createTripSchema.safeParse({
      ...validPayload,
      startDate: "2026-04-05",
      endDate: "2026-04-04",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects invalid calendar dates and trip durations exceeding 365 days", () => {
    expect(
      createTripSchema.safeParse({
        ...validPayload,
        startDate: "2026-02-30",
      }).success,
    ).toBe(false);

    expect(
      updateTripSchema.safeParse({
        ...validPayload,
        startDate: "2026-01-01",
        endDate: "2027-01-05",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid timezones and currency codes", () => {
    expect(
      createTripSchema.safeParse({
        ...validPayload,
        timezone: "Asia/Osaka",
      }).success,
    ).toBe(false);

    expect(
      createTripSchema.safeParse({
        ...validPayload,
        baseCurrency: "HKDD",
      }).success,
    ).toBe(false);

    expect(
      createTripSchema.safeParse({
        ...validPayload,
        baseCurrency: "123",
      }).success,
    ).toBe(false);
  });

  it("validates non-empty delete confirmation title", () => {
    expect(deleteTripConfirmSchema.safeParse({ confirmTitle: "  " }).success).toBe(false);
    expect(
      deleteTripConfirmSchema.safeParse({ confirmTitle: "東京五日賞櫻" }).success,
    ).toBe(true);
  });
});
