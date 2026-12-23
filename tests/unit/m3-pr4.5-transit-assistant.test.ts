import { describe, expect, it } from "vitest";
import {
  buildTransitDeepLinks,
  computeAutoEstimatedMinutes,
  computeBackupDelayMinutes,
  computeDepartureCountdownMinutes,
  detectAdverseTransitWeather,
  evaluateTransferBuffer,
  evaluateWeatherAwareTransit,
  isInJapan,
} from "@/lib/transit-assistant";
import {
  applyBackupTransitLegSchema,
  upsertTransitLegSchema,
} from "@/lib/validations/transit-legs";
import type { DayWeatherForecast } from "@/lib/weather";

function makeWeather(
  overrides: Partial<DayWeatherForecast> = {},
): DayWeatherForecast {
  return {
    dayId: "day-1",
    dayNumber: 1,
    calendarDate: "2026-12-23",
    status: "ok",
    coordinateSource: "item",
    isHistoricalReference: false,
    referenceDate: null,
    weatherCode: 0,
    weatherLabel: "晴朗",
    weatherKind: "clear",
    isSnow: false,
    tempMinC: 2,
    tempMaxC: 8,
    apparentTempMinC: 0,
    apparentTempMaxC: 6,
    precipitationProbabilityMax: 10,
    snowfallCm: 0,
    snowDepthCm: 0,
    windSpeedMaxKmh: 12,
    windGustsMaxKmh: 18,
    sunrise: "07:00",
    sunset: "16:15",
    planBRecommended: false,
    planBReasons: [],
    ...overrides,
  };
}

describe("M3 PR #4.5: Transit Assistant pure logic", () => {
  describe("auto-estimate & backup delay calculation", () => {
    it("computes positive auto estimated minutes from planned departure and arrival", () => {
      expect(computeAutoEstimatedMinutes("09:15", "09:52")).toBe(37);
      expect(computeAutoEstimatedMinutes("09:30", "09:30")).toBeNull();
      expect(computeAutoEstimatedMinutes("10:00", "09:30")).toBeNull();
      expect(computeAutoEstimatedMinutes(null, "09:30")).toBeNull();
    });

    it("prefers backupArrivalTime - plannedArrivalTime, then falls back to departure diff", () => {
      expect(
        computeBackupDelayMinutes({
          plannedDepartureTime: "09:00",
          plannedArrivalTime: "09:30",
          backupDepartureTime: "09:20",
          backupArrivalTime: "10:05",
        }),
      ).toBe(35);

      expect(
        computeBackupDelayMinutes({
          plannedDepartureTime: "09:00",
          plannedArrivalTime: null,
          backupDepartureTime: "09:25",
          backupArrivalTime: null,
        }),
      ).toBe(25);

      expect(
        computeBackupDelayMinutes({
          plannedDepartureTime: "09:00",
          plannedArrivalTime: "09:30",
          backupDepartureTime: "08:50",
          backupArrivalTime: "09:20",
        }),
      ).toBe(-10);

      expect(
        computeBackupDelayMinutes({
          plannedDepartureTime: null,
          plannedArrivalTime: null,
          backupDepartureTime: "09:25",
          backupArrivalTime: null,
        }),
      ).toBeNull();
    });
  });

  describe("weather-aware transit recommendation", () => {
    it("recommends walking for short distance in clear weather", () => {
      const result = evaluateWeatherAwareTransit({
        distanceKm: 1.2,
        weather: makeWeather(),
      });
      expect(result.isAdverseWeather).toBe(false);
      expect(result.recommendedMode).toBe("walk");
      expect(result.weatherSwitchedToRide).toBe(false);
      expect(result.walkMultiplier).toBe(1);
      expect(result.baseWalkMinutes).toBe(16);
      expect(result.effectiveWalkMinutes).toBe(16);
      expect(result.effectiveTransitMinutes).toBe(16);
    });

    it("switches short walk to taxi/ride with 1.35x walk buffer on snowfall", () => {
      const result = evaluateWeatherAwareTransit({
        distanceKm: 1.5,
        weather: makeWeather({
          weatherCode: 73,
          weatherLabel: "中雪",
          weatherKind: "snow",
          isSnow: true,
          snowfallCm: 4.2,
        }),
      });
      expect(result.isAdverseWeather).toBe(true);
      expect(result.weatherKind).toBe("snow");
      expect(result.recommendedMode).toBe("taxi");
      expect(result.weatherSwitchedToRide).toBe(true);
      expect(result.recommendationLabel).toBe("建議搭車／的士");
      expect(result.walkMultiplier).toBe(1.35);
      expect(result.baseWalkMinutes).toBe(20);
      expect(result.effectiveWalkMinutes).toBe(27);
    });

    it("triggers adverse recommendation on strong wind gusts (>= 40 km/h) or heavy rain", () => {
      const windy = evaluateWeatherAwareTransit({
        distanceKm: 1.0,
        weather: makeWeather({ windGustsMaxKmh: 48 }),
        savedMode: "walk",
        savedEstimatedMinutes: 10,
      });
      expect(windy.isAdverseWeather).toBe(true);
      expect(windy.weatherKind).toBe("wind");
      expect(windy.weatherSwitchedToRide).toBe(true);
      expect(windy.effectiveTransitMinutes).toBe(Math.ceil(10 * 1.35));

      const rainy = detectAdverseTransitWeather(
        makeWeather({
          weatherCode: 65,
          weatherLabel: "大雨",
          weatherKind: "rain",
          precipitationProbabilityMax: 85,
        }),
      );
      expect(rainy.isAdverse).toBe(true);
      expect(rainy.kind).toBe("rain");
    });

    it("silently degrades to clear mode when weather is missing or unavailable", () => {
      expect(detectAdverseTransitWeather(null).isAdverse).toBe(false);
      expect(
        detectAdverseTransitWeather(makeWeather({ status: "unavailable" }))
          .isAdverse,
      ).toBe(false);
      expect(
        detectAdverseTransitWeather(makeWeather({ status: "no_coordinates" }))
          .isAdverse,
      ).toBe(false);
    });
  });

  describe("transfer buffer safety check", () => {
    it("uses 15m threshold in normal weather and 25m threshold in adverse weather", () => {
      // 10:00 + 30m = 10:30, next starts 10:50 -> 20m buffer
      const normal = evaluateTransferBuffer({
        fromEndTime: "10:00",
        toStartTime: "10:50",
        transitMinutes: 30,
        isAdverseWeather: false,
      });
      expect(normal.status).toBe("ok");
      expect(normal.bufferMinutes).toBe(20);
      expect(normal.requiredBufferMinutes).toBe(15);
      expect(normal.isHighAlert).toBe(false);

      const adverse = evaluateTransferBuffer({
        fromEndTime: "10:00",
        toStartTime: "10:50",
        transitMinutes: 30,
        isAdverseWeather: true,
      });
      expect(adverse.status).toBe("tight");
      expect(adverse.bufferMinutes).toBe(20);
      expect(adverse.requiredBufferMinutes).toBe(25);
      expect(adverse.isHighAlert).toBe(false);
    });

    it("escalates to high alert when destination is time-locked and buffer is tight or overdue", () => {
      const tightLocked = evaluateTransferBuffer({
        fromEndTime: "10:00",
        toStartTime: "10:40",
        transitMinutes: 30,
        isAdverseWeather: false,
        toIsTimeLocked: true,
      });
      expect(tightLocked.status).toBe("tight");
      expect(tightLocked.bufferMinutes).toBe(10);
      expect(tightLocked.isHighAlert).toBe(true);
      expect(tightLocked.label).toContain("鎖定轉乘緩衝不足");

      const overdueLocked = evaluateTransferBuffer({
        fromEndTime: "10:00",
        toStartTime: "10:20",
        transitMinutes: 30,
        toIsTimeLocked: true,
      });
      expect(overdueLocked.status).toBe("overdue");
      expect(overdueLocked.bufferMinutes).toBe(-10);
      expect(overdueLocked.isHighAlert).toBe(true);
      expect(overdueLocked.label).toContain("超時 10 分鐘");
    });

    it("falls back to plannedArrivalTime when fromEndTime is null", () => {
      const res = evaluateTransferBuffer({
        fromEndTime: null,
        toStartTime: "11:00",
        transitMinutes: null,
        plannedArrivalTime: "10:52",
      });
      expect(res.status).toBe("tight");
      expect(res.bufferMinutes).toBe(8);
    });
  });

  describe("smart deep link routing", () => {
    it("generates Naver Map HTTPS web URL (never nmap://) for South Korea", () => {
      const links = buildTransitDeepLinks({
        origin: {
          name: "首爾站",
          localName: "서울역",
          lat: 37.5547,
          lng: 126.9707,
        },
        destination: {
          name: "明洞",
          localName: "명동",
          lat: 37.5609,
          lng: 126.9863,
        },
        mode: "transit",
        departureOption: "now",
      });
      expect(links.region).toBe("south_korea");
      expect(links.naverWebUrl).toMatch(/^https:\/\/map\.naver\.com\/p\//);
      expect(links.naverWebUrl).not.toContain("nmap://");
      expect(links.primaryUrl).toBe(links.naverWebUrl);
      expect(links.googleMapsUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
      expect(links.yahooTransitUrl).toBeNull();
      expect(links.copyPairText).toBe("서울역 → 명동");
    });

    it("generates Google Maps Transit + Yahoo! Transit Japan URLs for Japan coordinates", () => {
      expect(isInJapan(43.0686, 141.3508)).toBe(true);
      expect(isInJapan(37.5547, 126.9707)).toBe(false);
      expect(isInJapan(25.033, 121.5654)).toBe(false);

      const links = buildTransitDeepLinks({
        origin: {
          name: "札幌站",
          localName: "札幌駅",
          lat: 43.0686,
          lng: 141.3508,
        },
        destination: {
          name: "美瑛站前",
          localName: "美瑛駅前",
          lat: 43.5914,
          lng: 142.4673,
        },
        mode: "transit",
        departureOption: "planned",
        plannedDateIso: "2026-12-25",
        plannedTimeHhMm: "09:35",
        timezone: "Asia/Tokyo",
      });
      expect(links.region).toBe("japan");
      expect(links.naverWebUrl).toBeNull();
      expect(links.googleMapsUrl).toContain("travelmode=transit");
      expect(links.googleMapsUrl).toContain("departure_time=");
      expect(links.yahooTransitUrl).toContain(
        "https://transit.yahoo.co.jp/search/result?",
      );
      expect(links.yahooTransitUrl).toContain("y=2026");
      expect(links.yahooTransitUrl).toContain("hh=09");
      expect(links.yahooTransitUrl).toContain("m1=3");
      expect(links.yahooTransitUrl).toContain("m2=5");
    });

    it("generates Google Maps Transit URL for global regions", () => {
      const links = buildTransitDeepLinks({
        origin: { name: "Eiffel Tower", lat: 48.8584, lng: 2.2945 },
        destination: { name: "Louvre Museum", lat: 48.8606, lng: 2.3376 },
        mode: "transit",
        departureOption: "now",
      });
      expect(links.region).toBe("global");
      expect(links.naverWebUrl).toBeNull();
      expect(links.yahooTransitUrl).toBeNull();
      expect(links.googleMapsUrl).toContain("travelmode=transit");
      expect(links.googleMapsUrl).not.toContain("departure_time=");
    });
  });

  describe("departure countdown & Zod validations", () => {
    it("computes remaining minutes only on trip's current local date", () => {
      const now = new Date("2026-12-23T01:00:00.000Z"); // 10:00 in Asia/Tokyo
      expect(
        computeDepartureCountdownMinutes({
          targetTimeHhMm: "10:42",
          tripTimezone: "Asia/Tokyo",
          calendarDate: "2026-12-23",
          now,
        }),
      ).toBe(42);

      // Different date -> null
      expect(
        computeDepartureCountdownMinutes({
          targetTimeHhMm: "10:42",
          tripTimezone: "Asia/Tokyo",
          calendarDate: "2026-12-24",
          now,
        }),
      ).toBeNull();

      // Past time -> null
      expect(
        computeDepartureCountdownMinutes({
          targetTimeHhMm: "09:30",
          tripTimezone: "Asia/Tokyo",
          calendarDate: "2026-12-23",
          now,
        }),
      ).toBeNull();
    });

    it("rejects same fromItemId/toItemId, bad HH:MM, and out-of-range estimatedMinutes", () => {
      expect(
        upsertTransitLegSchema.safeParse({
          fromItemId: "item-a",
          toItemId: "item-a",
        }).success,
      ).toBe(false);

      expect(
        upsertTransitLegSchema.safeParse({
          fromItemId: "item-a",
          toItemId: "item-b",
          plannedDepartureTime: "25:00",
        }).success,
      ).toBe(false);

      expect(
        upsertTransitLegSchema.safeParse({
          fromItemId: "item-a",
          toItemId: "item-b",
          estimatedMinutes: 0,
        }).success,
      ).toBe(false);

      expect(
        upsertTransitLegSchema.safeParse({
          fromItemId: "item-a",
          toItemId: "item-b",
          estimatedMinutes: 1441,
        }).success,
      ).toBe(false);

      expect(
        upsertTransitLegSchema.safeParse({
          fromItemId: "item-a",
          toItemId: "item-b",
          plannedDepartureTime: "10:30",
          plannedArrivalTime: "10:00",
        }).success,
      ).toBe(false);

      const validApply = applyBackupTransitLegSchema.safeParse({
        expectedDayVersion: 3,
        expectedVersions: { "item-a": 1 },
        shiftFollowing: true,
      });
      expect(validApply.success).toBe(true);
    });
  });
});
