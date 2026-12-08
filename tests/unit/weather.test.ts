import { describe, expect, it, vi } from "vitest";
import {
  buildWeatherCacheKey,
  computeDailyMaxSnowDepthCm,
  evaluatePlanBWeatherAlert,
  mapWmoWeatherCode,
  resolveDayWeatherCoordinates,
  resolveWeatherModeForDate,
  roundCoord10km,
  subtractOneYearIsoDate,
} from "@/lib/weather";
import {
  createInMemoryWeatherCache,
  fetchOpenMeteoRange,
} from "@/services/weather";

describe("Open-Meteo snow weather engine (pure & mocked HTTP)", () => {
  it("maps WMO snow and severe weather codes accurately", () => {
    expect(mapWmoWeatherCode(71)).toMatchObject({
      label: "小雪",
      kind: "snow",
      isSnow: true,
      isSevere: false,
    });
    expect(mapWmoWeatherCode(73)).toMatchObject({
      label: "中雪",
      kind: "snow",
      isSnow: true,
      isSevere: false,
    });
    expect(mapWmoWeatherCode(75)).toMatchObject({
      label: "大雪",
      kind: "snow",
      isSnow: true,
      isSevere: true,
    });
    expect(mapWmoWeatherCode(77)).toMatchObject({
      label: "雨夾雪／米雪",
      kind: "snow",
      isSnow: true,
      isSevere: false,
    });
    expect(mapWmoWeatherCode(85)).toMatchObject({
      label: "陣雪",
      kind: "snow",
      isSnow: true,
      isSevere: false,
    });
    expect(mapWmoWeatherCode(86)).toMatchObject({
      label: "強陣雪／暴雪",
      kind: "blizzard",
      isSnow: true,
      isSevere: true,
    });
    expect(mapWmoWeatherCode(66)).toMatchObject({
      label: "凍雨",
      kind: "freezing",
      isSnow: false,
      isSevere: true,
    });
    expect(mapWmoWeatherCode(0)).toMatchObject({
      label: "晴朗",
      kind: "clear",
      isSnow: false,
      isSevere: false,
    });
  });

  it("converts hourly snow_depth (meters) into daily max snow depth (cm)", () => {
    const map = computeDailyMaxSnowDepthCm(
      [
        "2026-12-20T00:00",
        "2026-12-20T06:00",
        "2026-12-20T12:00",
        "2026-12-21T00:00",
        "2026-12-21T06:00",
      ],
      [0.32, 0.485, 0.41, null, 0.55],
    );

    expect(map.get("2026-12-20")).toBe(48.5);
    expect(map.get("2026-12-21")).toBe(55);
  });

  it("evaluates Plan B weather alert thresholds properly", () => {
    expect(
      evaluatePlanBWeatherAlert({
        snowfallCm: 5.0,
        weatherCode: 73,
        windGustsMaxKmh: 20,
        windSpeedMaxKmh: 12,
        precipitationProbabilityMax: 40,
      }).recommended,
    ).toBe(true);

    expect(
      evaluatePlanBWeatherAlert({
        snowfallCm: 1.0,
        weatherCode: 86,
        windGustsMaxKmh: 25,
        windSpeedMaxKmh: 15,
        precipitationProbabilityMax: 30,
      }).recommended,
    ).toBe(true);

    expect(
      evaluatePlanBWeatherAlert({
        snowfallCm: 0,
        weatherCode: 3,
        windGustsMaxKmh: 50,
        windSpeedMaxKmh: 30,
        precipitationProbabilityMax: 20,
      }).recommended,
    ).toBe(true);

    expect(
      evaluatePlanBWeatherAlert({
        snowfallCm: 0,
        weatherCode: 61,
        windGustsMaxKmh: 20,
        windSpeedMaxKmh: 10,
        precipitationProbabilityMax: 70,
      }).recommended,
    ).toBe(true);

    expect(
      evaluatePlanBWeatherAlert({
        snowfallCm: 2.0,
        weatherCode: 71,
        windGustsMaxKmh: 30,
        windSpeedMaxKmh: 15,
        precipitationProbabilityMax: 45,
      }),
    ).toEqual({ recommended: false, reasons: [] });
  });

  it("rounds coordinates to 10km (1 decimal) and deduplicates cache keys", () => {
    expect(roundCoord10km(43.0642)).toBe(43.1);
    expect(roundCoord10km(-0.02)).toBe(0);

    const keyA = buildWeatherCacheKey({
      mode: "forecast",
      lat: 43.061,
      lng: 141.351,
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
    });
    const keyB = buildWeatherCacheKey({
      mode: "forecast",
      lat: 43.089,
      lng: 141.399,
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
    });
    expect(keyA).toBe(keyB);
  });

  it("switches to historical last-year date when > 16 days ahead and handles leap day", () => {
    expect(subtractOneYearIsoDate("2024-02-29")).toBe("2023-02-28");
    expect(subtractOneYearIsoDate("2026-12-25")).toBe("2025-12-25");

    expect(resolveWeatherModeForDate("2026-12-10", "2026-12-01")).toEqual({
      mode: "forecast",
      queryDate: "2026-12-10",
      isHistoricalReference: false,
    });

    expect(resolveWeatherModeForDate("2026-12-20", "2026-12-01")).toEqual({
      mode: "historical",
      queryDate: "2025-12-20",
      isHistoricalReference: true,
    });
  });

  it("resolves daily weather coordinates with main item priority (ignoring Plan B & cancelled) and trip center fallback", () => {
    const coordsFromItem = resolveDayWeatherCoordinates(
      "day_1",
      [
        {
          tripDayId: "day_1",
          spanEndDayId: null,
          status: "scheduled",
          bookingStatus: "booked",
          isPlanB: true,
          sortOrder: 0,
          lat: 10,
          lng: 10,
        },
        {
          tripDayId: "day_1",
          spanEndDayId: null,
          status: "scheduled",
          bookingStatus: "cancelled",
          isPlanB: false,
          sortOrder: 0,
          lat: 20,
          lng: 20,
        },
        {
          tripDayId: "day_1",
          spanEndDayId: null,
          status: "scheduled",
          bookingStatus: "booked",
          isPlanB: false,
          sortOrder: 1,
          lat: 43.06,
          lng: 141.35,
        },
      ],
      { centerLat: 35.68, centerLng: 139.76 },
    );

    expect(coordsFromItem).toEqual({
      lat: 43.06,
      lng: 141.35,
      source: "item",
    });

    const fallbackTripCenter = resolveDayWeatherCoordinates(
      "day_2",
      [],
      { centerLat: 35.68, centerLng: 139.76 },
    );
    expect(fallbackTripCenter).toEqual({
      lat: 35.68,
      lng: 139.76,
      source: "trip_center",
    });

    const noCoords = resolveDayWeatherCoordinates(
      "day_3",
      [],
      { centerLat: null, centerLng: null },
    );
    expect(noCoords).toBeNull();
  });

  it("caches Open-Meteo responses by 10km key and silently degrades to null on timeout or non-2xx", async () => {
    const cache = createInMemoryWeatherCache(10);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          daily: {
            time: ["2026-12-10"],
            weather_code: [75],
            temperature_2m_max: [-1.2],
            temperature_2m_min: [-6.8],
            apparent_temperature_max: [-5.1],
            apparent_temperature_min: [-11.3],
            precipitation_probability_max: [85],
            snowfall_sum: [14.2],
            wind_gusts_10m_max: [52],
            wind_speed_10m_max: [28],
            sunrise: ["2026-12-10T06:54"],
            sunset: ["2026-12-10T16:02"],
          },
          hourly: {
            time: ["2026-12-10T06:00", "2026-12-10T12:00"],
            snow_depth: [0.35, 0.49],
          },
        }),
        { status: 200 },
      ),
    );

    const first = await fetchOpenMeteoRange(
      {
        mode: "forecast",
        lat: 43.061,
        lng: 141.352,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        timezone: "Asia/Tokyo",
      },
      { fetchFn: fetchMock as unknown as typeof fetch, cache },
    );
    expect(first?.dailyByDate["2026-12-10"]?.snowfallCm).toBe(14.2);
    expect(first?.dailyByDate["2026-12-10"]?.snowDepthCm).toBe(49);
    expect(first?.dailyByDate["2026-12-10"]?.sunrise).toBe("06:54");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Nearby coordinate within same 10km grid hits cache without calling fetch again
    const second = await fetchOpenMeteoRange(
      {
        mode: "forecast",
        lat: 43.08,
        lng: 141.39,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        timezone: "Asia/Tokyo",
      },
      { fetchFn: fetchMock as unknown as typeof fetch, cache },
    );
    expect(second?.dailyByDate["2026-12-10"]?.snowDepthCm).toBe(49);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Timeout / network error degrades silently to null
    const failingFetch = vi
      .fn()
      .mockRejectedValue(new Error("AbortError: timeout"));
    const failed = await fetchOpenMeteoRange(
      {
        mode: "historical",
        lat: 35.68,
        lng: 139.76,
        startDate: "2025-12-20",
        endDate: "2025-12-20",
        timezone: "Asia/Tokyo",
      },
      { fetchFn: failingFetch as unknown as typeof fetch, cache },
    );
    expect(failed).toBeNull();

    // Non-2xx response degrades silently to null
    const errorStatusFetch = vi
      .fn()
      .mockResolvedValue(new Response("upstream error", { status: 502 }));
    const non2xx = await fetchOpenMeteoRange(
      {
        mode: "forecast",
        lat: 34.69,
        lng: 135.5,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        timezone: "Asia/Tokyo",
      },
      { fetchFn: errorStatusFetch as unknown as typeof fetch, cache },
    );
    expect(non2xx).toBeNull();
  });
});
