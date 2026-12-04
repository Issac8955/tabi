import { describe, expect, it } from "vitest";
import {
  CATEGORY_META,
  COMMON_CURRENCIES,
  COMMON_TIMEZONES,
  DEFAULT_BASE_CURRENCY,
  ITINERARY_CATEGORIES,
} from "@/lib/constants";

describe("itinerary category constants", () => {
  it("defines all 7 required categories with labels and hex colors", () => {
    expect(ITINERARY_CATEGORIES).toEqual([
      "flight",
      "lodging",
      "food",
      "attraction",
      "transit",
      "shopping",
      "other",
    ]);

    expect(CATEGORY_META.flight.color).toBe("#2B4C7E");
    expect(CATEGORY_META.lodging.color).toBe("#2D6A4F");
    expect(CATEGORY_META.food.color).toBe("#C84B31");
    expect(CATEGORY_META.attraction.color).toBe("#C97B2A");
    expect(CATEGORY_META.transit.color).toBe("#4A5D73");
    expect(CATEGORY_META.shopping.color).toBe("#7B4B6A");
    expect(CATEGORY_META.other.color).toBe("#5C574F");

    for (const category of ITINERARY_CATEGORIES) {
      expect(CATEGORY_META[category].label.length).toBeGreaterThan(0);
    }
  });

  it("sets HKD as the default base currency", () => {
    expect(DEFAULT_BASE_CURRENCY).toBe("HKD");
    expect(COMMON_CURRENCIES.some((c) => c.value === "HKD")).toBe(true);
  });

  it("defines only unique, valid IANA timezones in COMMON_TIMEZONES", () => {
    const values = COMMON_TIMEZONES.map((tz) => tz.value);
    expect(new Set(values).size).toBe(values.length);

    for (const tz of COMMON_TIMEZONES) {
      expect(() =>
        new Intl.DateTimeFormat("en-US", { timeZone: tz.value }),
      ).not.toThrow();
    }
  });
});
