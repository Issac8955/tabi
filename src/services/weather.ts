import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { itineraryItems, tripDays, trips } from "@/db/schema";
import { addDaysToIsoDate } from "@/lib/date";
import {
  buildWeatherCacheKey,
  chunkConsecutiveIsoDates,
  computeDailyMaxSnowDepthCm,
  evaluatePlanBWeatherAlert,
  formatIsoDateTimeToHm,
  getTodayIsoInTimezone,
  mapWmoWeatherCode,
  resolveDayWeatherCoordinates,
  resolveWeatherModeForDate,
  roundCoord10km,
  type DayWeatherForecast,
  type WeatherQueryMode,
} from "@/lib/weather";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

const FORECAST_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes
const HISTORICAL_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const OPEN_METEO_TIMEOUT_MS = 4000;

export interface OpenMeteoRangeData {
  dailyByDate: Record<
    string,
    {
      weatherCode: number | null;
      tempMinC: number | null;
      tempMaxC: number | null;
      apparentTempMinC: number | null;
      apparentTempMaxC: number | null;
      precipitationProbabilityMax: number | null;
      snowfallCm: number | null;
      windSpeedMaxKmh: number | null;
      windGustsMaxKmh: number | null;
      sunrise: string | null;
      sunset: string | null;
      snowDepthCm: number | null;
    }
  >;
}

export interface WeatherCacheStore {
  get(key: string): OpenMeteoRangeData | null;
  set(key: string, value: OpenMeteoRangeData, ttlMs: number): void;
  clear(): void;
}

interface CacheEntry {
  value: OpenMeteoRangeData;
  expiresAt: number;
}

export function createInMemoryWeatherCache(
  maxEntries: number = 500,
): WeatherCacheStore {
  const store = new Map<string, CacheEntry>();

  return {
    get(key: string): OpenMeteoRangeData | null {
      const entry = store.get(key);
      if (!entry) {
        return null;
      }
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key: string, value: OpenMeteoRangeData, ttlMs: number): void {
      if (store.size >= maxEntries && !store.has(key)) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, {
        value,
        expiresAt: Date.now() + ttlMs,
      });
    },
    clear(): void {
      store.clear();
    },
  };
}

const globalForWeather = globalThis as typeof globalThis & {
  __tabiWeatherCache?: WeatherCacheStore;
};

export function getDefaultWeatherCache(): WeatherCacheStore {
  if (!globalForWeather.__tabiWeatherCache) {
    globalForWeather.__tabiWeatherCache = createInMemoryWeatherCache(500);
  }
  return globalForWeather.__tabiWeatherCache;
}

export interface WeatherServiceDeps {
  fetchFn?: typeof fetch;
  cache?: WeatherCacheStore;
  now?: Date;
  timeoutMs?: number;
  forceRefresh?: boolean;
}

interface OpenMeteoRawResponse {
  daily?: {
    time?: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    apparent_temperature_max?: Array<number | null>;
    apparent_temperature_min?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    snowfall_sum?: Array<number | null>;
    wind_gusts_10m_max?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
    sunrise?: Array<string | null>;
    sunset?: Array<string | null>;
  };
  hourly?: {
    time?: string[];
    snow_depth?: Array<number | null>;
  };
}

function readNum(
  arr: Array<number | null> | undefined,
  index: number,
): number | null {
  const val = arr?.[index];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function readStr(
  arr: Array<string | null> | undefined,
  index: number,
): string | null {
  const val = arr?.[index];
  return typeof val === "string" && val.length > 0 ? val : null;
}

export async function fetchOpenMeteoRange(
  params: {
    mode: WeatherQueryMode;
    lat: number;
    lng: number;
    startDate: string;
    endDate: string;
    timezone: string;
  },
  deps?: Pick<
    WeatherServiceDeps,
    "fetchFn" | "cache" | "timeoutMs" | "forceRefresh"
  >,
): Promise<OpenMeteoRangeData | null> {
  const cache = deps?.cache ?? getDefaultWeatherCache();
  const roundedLat = roundCoord10km(params.lat);
  const roundedLng = roundCoord10km(params.lng);
  const cacheKey = buildWeatherCacheKey({
    mode: params.mode,
    lat: roundedLat,
    lng: roundedLng,
    startDate: params.startDate,
    endDate: params.endDate,
    timezone: params.timezone,
  });

  const cached = deps?.forceRefresh ? null : cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (!deps?.fetchFn && process.env.TABI_DISABLE_EXTERNAL_WEATHER === "1") {
    return null;
  }

  const fetchImpl = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? OPEN_METEO_TIMEOUT_MS;
  const isForecast = params.mode === "forecast";
  const baseUrl = isForecast
    ? "https://api.open-meteo.com/v1/forecast"
    : "https://archive-api.open-meteo.com/v1/archive";

  const dailyFields = [
    "weather_code",
    "temperature_2m_max",
    "temperature_2m_min",
    "apparent_temperature_max",
    "apparent_temperature_min",
    ...(isForecast ? ["precipitation_probability_max"] : []),
    "snowfall_sum",
    "wind_gusts_10m_max",
    "wind_speed_10m_max",
    "sunrise",
    "sunset",
  ].join(",");

  const search = new URLSearchParams({
    latitude: roundedLat.toFixed(1),
    longitude: roundedLng.toFixed(1),
    start_date: params.startDate,
    end_date: params.endDate,
    daily: dailyFields,
    hourly: "snow_depth",
    timezone: params.timezone || "auto",
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${baseUrl}?${search.toString()}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as OpenMeteoRawResponse;
    const times = payload?.daily?.time;
    if (!Array.isArray(times)) {
      return null;
    }

    const snowDepthMap = computeDailyMaxSnowDepthCm(
      payload.hourly?.time,
      payload.hourly?.snow_depth,
    );

    const dailyByDate: OpenMeteoRangeData["dailyByDate"] = {};
    for (let i = 0; i < times.length; i += 1) {
      const dateStr = times[i];
      if (typeof dateStr !== "string" || dateStr.length < 10) {
        continue;
      }

      dailyByDate[dateStr] = {
        weatherCode: readNum(payload.daily?.weather_code, i),
        tempMinC: readNum(payload.daily?.temperature_2m_min, i),
        tempMaxC: readNum(payload.daily?.temperature_2m_max, i),
        apparentTempMinC: readNum(payload.daily?.apparent_temperature_min, i),
        apparentTempMaxC: readNum(payload.daily?.apparent_temperature_max, i),
        precipitationProbabilityMax: readNum(
          payload.daily?.precipitation_probability_max,
          i,
        ),
        snowfallCm: readNum(payload.daily?.snowfall_sum, i),
        windSpeedMaxKmh: readNum(payload.daily?.wind_speed_10m_max, i),
        windGustsMaxKmh: readNum(payload.daily?.wind_gusts_10m_max, i),
        sunrise: formatIsoDateTimeToHm(readStr(payload.daily?.sunrise, i)),
        sunset: formatIsoDateTimeToHm(readStr(payload.daily?.sunset, i)),
        snowDepthCm: snowDepthMap.get(dateStr) ?? null,
      };
    }

    const parsed: OpenMeteoRangeData = { dailyByDate };
    const ttlMs = isForecast ? FORECAST_CACHE_TTL_MS : HISTORICAL_CACHE_TTL_MS;
    cache.set(cacheKey, parsed, ttlMs);
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildEmptyDayWeather(params: {
  dayId: string;
  dayNumber: number;
  calendarDate: string;
  status: "no_coordinates" | "unavailable";
  coordinateSource: "item" | "trip_center" | "none";
  isHistoricalReference: boolean;
  referenceDate: string | null;
}): DayWeatherForecast {
  return {
    dayId: params.dayId,
    dayNumber: params.dayNumber,
    calendarDate: params.calendarDate,
    status: params.status,
    coordinateSource: params.coordinateSource,
    isHistoricalReference: params.isHistoricalReference,
    referenceDate: params.referenceDate,
    weatherCode: null,
    weatherLabel: null,
    weatherKind: "unknown",
    isSnow: false,
    tempMinC: null,
    tempMaxC: null,
    apparentTempMinC: null,
    apparentTempMaxC: null,
    precipitationProbabilityMax: null,
    snowfallCm: null,
    snowDepthCm: null,
    windSpeedMaxKmh: null,
    windGustsMaxKmh: null,
    sunrise: null,
    sunset: null,
    planBRecommended: false,
    planBReasons: [],
  };
}

export async function getTripWeather(
  userId: string,
  tripId: string,
  deps?: WeatherServiceDeps,
): Promise<{ days: DayWeatherForecast[] }> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const [[trip], days, items] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber)),
    db
      .select({
        tripDayId: itineraryItems.tripDayId,
        spanEndDayId: itineraryItems.spanEndDayId,
        status: itineraryItems.status,
        bookingStatus: itineraryItems.bookingStatus,
        isPlanB: itineraryItems.isPlanB,
        sortOrder: itineraryItems.sortOrder,
        lat: itineraryItems.lat,
        lng: itineraryItems.lng,
      })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const todayIso = getTodayIsoInTimezone(trip.timezone, deps?.now ?? new Date());

  interface DayQueryPlan {
    dayId: string;
    dayNumber: number;
    calendarDate: string;
    coordinateSource: "item" | "trip_center" | "none";
    roundedLat: number | null;
    roundedLng: number | null;
    mode: WeatherQueryMode;
    queryDate: string;
    isHistoricalReference: boolean;
  }

  const plans: DayQueryPlan[] = days.map((day) => {
    const calendarDate = addDaysToIsoDate(trip.startDate, day.dayNumber - 1);
    const coords = resolveDayWeatherCoordinates(day.id, items, trip);
    const modeInfo = resolveWeatherModeForDate(calendarDate, todayIso);

    if (!coords) {
      return {
        dayId: day.id,
        dayNumber: day.dayNumber,
        calendarDate,
        coordinateSource: "none",
        roundedLat: null,
        roundedLng: null,
        mode: modeInfo.mode,
        queryDate: modeInfo.queryDate,
        isHistoricalReference: modeInfo.isHistoricalReference,
      };
    }

    return {
      dayId: day.id,
      dayNumber: day.dayNumber,
      calendarDate,
      coordinateSource: coords.source,
      roundedLat: roundCoord10km(coords.lat),
      roundedLng: roundCoord10km(coords.lng),
      mode: modeInfo.mode,
      queryDate: modeInfo.queryDate,
      isHistoricalReference: modeInfo.isHistoricalReference,
    };
  });

  // Group plans by (mode, roundedLat, roundedLng) to minimize Open-Meteo HTTP calls
  const groupMap = new Map<
    string,
    {
      mode: WeatherQueryMode;
      lat: number;
      lng: number;
      plans: DayQueryPlan[];
    }
  >();

  for (const plan of plans) {
    if (plan.roundedLat === null || plan.roundedLng === null) {
      continue;
    }
    const groupKey = `${plan.mode}|${plan.roundedLat.toFixed(1)}|${plan.roundedLng.toFixed(1)}`;
    const existing = groupMap.get(groupKey);
    if (existing) {
      existing.plans.push(plan);
    } else {
      groupMap.set(groupKey, {
        mode: plan.mode,
        lat: plan.roundedLat,
        lng: plan.roundedLng,
        plans: [plan],
      });
    }
  }

  const weatherByDayId = new Map<string, DayWeatherForecast>();

  await Promise.all(
    Array.from(groupMap.values()).map(async (group) => {
      const dateChunks = chunkConsecutiveIsoDates(
        group.plans.map((p) => p.queryDate),
      );
      const mergedDaily: OpenMeteoRangeData["dailyByDate"] = {};

      await Promise.all(
        dateChunks.map(async (chunk) => {
          const data = await fetchOpenMeteoRange(
            {
              mode: group.mode,
              lat: group.lat,
              lng: group.lng,
              startDate: chunk.startDate,
              endDate: chunk.endDate,
              timezone: trip.timezone,
            },
            deps,
          );
          if (data) {
            Object.assign(mergedDaily, data.dailyByDate);
          }
        }),
      );

      for (const plan of group.plans) {
        const entry = mergedDaily[plan.queryDate];
        if (!entry) {
          weatherByDayId.set(
            plan.dayId,
            buildEmptyDayWeather({
              dayId: plan.dayId,
              dayNumber: plan.dayNumber,
              calendarDate: plan.calendarDate,
              status: "unavailable",
              coordinateSource: plan.coordinateSource,
              isHistoricalReference: plan.isHistoricalReference,
              referenceDate: plan.isHistoricalReference ? plan.queryDate : null,
            }),
          );
          continue;
        }

        const wmo = mapWmoWeatherCode(entry.weatherCode);
        const alert = evaluatePlanBWeatherAlert({
          snowfallCm: entry.snowfallCm,
          weatherCode: entry.weatherCode,
          windGustsMaxKmh: entry.windGustsMaxKmh,
          windSpeedMaxKmh: entry.windSpeedMaxKmh,
          precipitationProbabilityMax: entry.precipitationProbabilityMax,
        });

        weatherByDayId.set(plan.dayId, {
          dayId: plan.dayId,
          dayNumber: plan.dayNumber,
          calendarDate: plan.calendarDate,
          status: "ok",
          coordinateSource: plan.coordinateSource,
          isHistoricalReference: plan.isHistoricalReference,
          referenceDate: plan.isHistoricalReference ? plan.queryDate : null,
          weatherCode: entry.weatherCode,
          weatherLabel: wmo.label,
          weatherKind: wmo.kind,
          isSnow: wmo.isSnow,
          tempMinC: entry.tempMinC,
          tempMaxC: entry.tempMaxC,
          apparentTempMinC: entry.apparentTempMinC,
          apparentTempMaxC: entry.apparentTempMaxC,
          precipitationProbabilityMax: entry.precipitationProbabilityMax,
          snowfallCm: entry.snowfallCm,
          snowDepthCm: entry.snowDepthCm,
          windSpeedMaxKmh: entry.windSpeedMaxKmh,
          windGustsMaxKmh: entry.windGustsMaxKmh,
          sunrise: entry.sunrise,
          sunset: entry.sunset,
          planBRecommended: alert.recommended,
          planBReasons: alert.reasons,
        });
      }
    }),
  );

  const orderedForecasts = plans.map(
    (plan) =>
      weatherByDayId.get(plan.dayId) ??
      buildEmptyDayWeather({
        dayId: plan.dayId,
        dayNumber: plan.dayNumber,
        calendarDate: plan.calendarDate,
        status: plan.coordinateSource === "none" ? "no_coordinates" : "unavailable",
        coordinateSource: plan.coordinateSource,
        isHistoricalReference: plan.isHistoricalReference,
        referenceDate: plan.isHistoricalReference ? plan.queryDate : null,
      }),
  );

  return { days: orderedForecasts };
}
