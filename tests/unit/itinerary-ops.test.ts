import { describe, expect, it } from "vitest";
import {
  buildLocalsCardData,
  buildSafeTelHref,
  computeSpanBannersByDayId,
  computeSpanBannersByDayNumber,
  isValidLocalPhone,
} from "@/lib/itinerary-ops";

describe("itinerary-ops pure helpers", () => {
  it("validates and sanitizes localPhone values strictly against tel: injection", () => {
    expect(isValidLocalPhone("+81 3-1234-5678")).toBe(true);
    expect(isValidLocalPhone("03 (1234) 5678")).toBe(true);
    expect(isValidLocalPhone("12")).toBe(false);
    expect(isValidLocalPhone("+81-3-1234;postd=99")).toBe(false);
    expect(isValidLocalPhone("tel:+81312345678")).toBe(false);
    expect(isValidLocalPhone("03-1234-5678\nLocation: evil")).toBe(false);

    expect(buildSafeTelHref("+81 (0)3-1234-5678")).toBe("tel:+8103-1234-5678");
    expect(buildSafeTelHref("090-1234-5678")).toBe("tel:090-1234-5678");
    expect(buildSafeTelHref("javascript:alert(1)")).toBeNull();
    expect(buildSafeTelHref("12#")).toBeNull();
  });

  it("computes multi-day span banners by dayId with accurate start/middle/end labels", () => {
    const days = [
      { id: "d1", dayNumber: 1 },
      { id: "d2", dayNumber: 2 },
      { id: "d3", dayNumber: 3 },
      { id: "d4", dayNumber: 4 },
    ];

    const banners = computeSpanBannersByDayId(days, [
      {
        id: "hotel_1",
        tripDayId: "d1",
        spanEndDayId: "d3",
        status: "scheduled",
        isPlanB: false,
        category: "lodging",
      },
      {
        id: "sleeper_1",
        tripDayId: "d2",
        spanEndDayId: "d4",
        status: "scheduled",
        isPlanB: false,
        category: "transit",
      },
      {
        // Ignored: Plan B cannot appear as span banner
        id: "invalid_planb",
        tripDayId: "d1",
        spanEndDayId: "d2",
        status: "scheduled",
        isPlanB: true,
        category: "lodging",
      },
      {
        // Ignored: reversed day numbers
        id: "invalid_rev",
        tripDayId: "d3",
        spanEndDayId: "d2",
        status: "scheduled",
        isPlanB: false,
        category: "lodging",
      },
    ]);

    expect(banners.get("d1")?.map((b) => [b.item.id, b.positionLabel])).toEqual([
      ["hotel_1", "入住"],
    ]);
    expect(banners.get("d2")?.map((b) => [b.item.id, b.positionLabel])).toEqual([
      ["hotel_1", "連住"],
      ["sleeper_1", "出發（過夜）"],
    ]);
    expect(banners.get("d3")?.map((b) => [b.item.id, b.positionLabel])).toEqual([
      ["hotel_1", "連住".replace("連住", "退房")],
      ["sleeper_1", "跨日中"],
    ]);
    expect(banners.get("d4")?.map((b) => [b.item.id, b.positionLabel])).toEqual([
      ["sleeper_1", "抵達"],
    ]);
  });

  it("computes span banners by dayNumber for public share views", () => {
    const banners = computeSpanBannersByDayNumber(
      [1, 2, 3],
      [
        {
          category: "lodging",
          dayNumber: 1,
          spanEndDayNumber: 3,
          isPlanB: false,
        },
        {
          category: "attraction",
          dayNumber: 1,
          spanEndDayNumber: null,
          isPlanB: false,
        },
      ],
    );

    expect(banners.get(1)?.[0]?.positionLabel).toBe("入住");
    expect(banners.get(2)?.[0]?.positionLabel).toBe("連住");
    expect(banners.get(3)?.[0]?.positionLabel).toBe("退房");
  });

  it("builds Scanner-Safe locals card data with M2 fields and M1 legacy fallbacks", () => {
    const m2Full = buildLocalsCardData({
      title: "Park Hyatt Tokyo",
      localName: "パーク ハイアット 東京",
      localAddress: "東京都新宿区西新宿3-7-1-2",
      localPhone: "+81 3-5322-1234",
      address: "3-7-1-2 Nishishinjuku, Tokyo",
      locationName: "Shinjuku Park Tower",
      lat: 35.68548,
      lng: 139.6909,
    });

    expect(m2Full).toEqual({
      primaryName: "パーク ハイアット 東京",
      primaryAddress: "東京都新宿区西新宿3-7-1-2",
      secondaryAddress: "3-7-1-2 Nishishinjuku, Tokyo",
      coordinatesLabel: "35.68548, 139.69090",
      phoneDisplay: "+81 3-5322-1234",
      telHref: "tel:+813-5322-1234",
      usedFallback: false,
    });

    // M1 legacy fallback (no localName, no localAddress, no phone)
    const m1Fallback = buildLocalsCardData({
      title: "清水寺",
      locationName: "Kiyomizu-dera",
      address: "Kyoto Higashiyama",
      localPhone: "invalid;phone",
      lat: 34.9949,
      lng: 135.785,
    });

    expect(m1Fallback).toEqual({
      primaryName: "Kiyomizu-dera",
      primaryAddress: "Kyoto Higashiyama",
      secondaryAddress: null,
      coordinatesLabel: "34.99490, 135.78500",
      phoneDisplay: null,
      telHref: null,
      usedFallback: true,
    });
  });
});
