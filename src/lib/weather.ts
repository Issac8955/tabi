import { addDaysToIsoDate, calculateTripDayCount } from "@/lib/date";
import { isValidCoordinates } from "@/lib/maps";

export type WeatherConditionKind =
  | "clear"
  | "cloudy"
  | "fog"
  | "rain"
  | "freezing"
  | "snow"
  | "blizzard"
  | "storm"
  | "unknown";

export interface WmoWeatherInfo {
  code: number;
  label: string;
  kind: WeatherConditionKind;
  isSnow: boolean;
  isSevere: boolean;
}

const SEVERE_WMO_CODES = new Set([56, 57, 66, 67, 75, 86, 95, 96, 99]);

export function mapWmoWeatherCode(code: number | null | undefined): WmoWeatherInfo {
  if (typeof code !== "number" || !Number.isFinite(code)) {
    return {
      code: -1,
      label: "天氣未知",
      kind: "unknown",
      isSnow: false,
      isSevere: false,
    };
  }

  const normalized = Math.trunc(code);
  const isSevere = SEVERE_WMO_CODES.has(normalized);

  switch (normalized) {
    case 0:
      return { code: 0, label: "晴朗", kind: "clear", isSnow: false, isSevere };
    case 1:
      return { code: 1, label: "大致晴朗", kind: "clear", isSnow: false, isSevere };
    case 2:
      return { code: 2, label: "多雲", kind: "cloudy", isSnow: false, isSevere };
    case 3:
      return { code: 3, label: "陰天", kind: "cloudy", isSnow: false, isSevere };
    case 45:
    case 48:
      return { code: normalized, label: "有霧", kind: "fog", isSnow: false, isSevere };
    case 51:
    case 53:
    case 55:
      return { code: normalized, label: "毛毛雨", kind: "rain", isSnow: false, isSevere };
    case 56:
    case 57:
      return { code: normalized, label: "凍毛雨", kind: "freezing", isSnow: false, isSevere };
    case 61:
      return { code: 61, label: "小雨", kind: "rain", isSnow: false, isSevere };
    case 63:
      return { code: 63, label: "中雨", kind: "rain", isSnow: false, isSevere };
    case 65:
      return { code: 65, label: "大雨", kind: "rain", isSnow: false, isSevere };
    case 66:
    case 67:
      return { code: normalized, label: "凍雨", kind: "freezing", isSnow: false, isSevere };
    case 71:
      return { code: 71, label: "小雪", kind: "snow", isSnow: true, isSevere };
    case 73:
      return { code: 73, label: "中雪", kind: "snow", isSnow: true, isSevere };
    case 75:
      return { code: 75, label: "大雪", kind: "snow", isSnow: true, isSevere };
    case 77:
      return { code: 77, label: "雨夾雪／米雪", kind: "snow", isSnow: true, isSevere };
    case 80:
    case 81:
    case 82:
      return { code: normalized, label: "陣雨", kind: "rain", isSnow: false, isSevere };
    case 85:
      return { code: 85, label: "陣雪", kind: "snow", isSnow: true, isSevere };
    case 86:
      return { code: 86, label: "強陣雪／暴雪", kind: "blizzard", isSnow: true, isSevere };
    case 95:
      return { code: 95, label: "雷暴", kind: "storm", isSnow: false, isSevere };
    case 96:
    case 99:
      return { code: normalized, label: "強雷暴／冰雹", kind: "storm", isSnow: false, isSevere };
    default:
      return {
        code: normalized,
        label: `氣象代碼 ${normalized}`,
        kind: "unknown",
        isSnow: false,
        isSevere,
      };
  }
}

export function computeDailyMaxSnowDepthCm(
  hourlyTimes: readonly string[] | null | undefined,
  hourlySnowDepthMeters: readonly (number | null | undefined)[] | null | undefined,
): Map<string, number> {
  const result = new Map<string, number>();
  if (!hourlyTimes || !hourlySnowDepthMeters) {
    return result;
  }

  const len = Math.min(hourlyTimes.length, hourlySnowDepthMeters.length);
  for (let i = 0; i < len; i += 1) {
    const timeStr = hourlyTimes[i];
    const depthMeters = hourlySnowDepthMeters[i];
    if (
      typeof timeStr !== "string" ||
      timeStr.length < 10 ||
      typeof depthMeters !== "number" ||
      !Number.isFinite(depthMeters) ||
      depthMeters < 0
    ) {
      continue;
    }

    const isoDate = timeStr.slice(0, 10);
    const depthCm = Math.round(depthMeters * 100 * 10) / 10;
    const prev = result.get(isoDate);
    if (prev === undefined || depthCm > prev) {
      result.set(isoDate, depthCm);
    }
  }

  return result;
}

export function evaluatePlanBWeatherAlert(params: {
  snowfallCm: number | null;
  weatherCode: number | null;
  windGustsMaxKmh: number | null;
  windSpeedMaxKmh: number | null;
  precipitationProbabilityMax: number | null;
}): { recommended: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (
    typeof params.snowfallCm === "number" &&
    Number.isFinite(params.snowfallCm) &&
    params.snowfallCm >= 5
  ) {
    reasons.push(`預估降雪達 ${params.snowfallCm.toFixed(1)} cm`);
  }

  const wmo = mapWmoWeatherCode(params.weatherCode);
  if (wmo.isSevere) {
    reasons.push(`天氣型態為「${wmo.label}」`);
  }

  const maxWind = Math.max(
    typeof params.windGustsMaxKmh === "number" &&
      Number.isFinite(params.windGustsMaxKmh)
      ? params.windGustsMaxKmh
      : 0,
    typeof params.windSpeedMaxKmh === "number" &&
      Number.isFinite(params.windSpeedMaxKmh)
      ? params.windSpeedMaxKmh
      : 0,
  );
  if (maxWind >= 50) {
    reasons.push(`強風陣風達 ${Math.round(maxWind)} km/h`);
  }

  if (
    typeof params.precipitationProbabilityMax === "number" &&
    Number.isFinite(params.precipitationProbabilityMax) &&
    params.precipitationProbabilityMax >= 70
  ) {
    reasons.push(`降水機率高達 ${Math.round(params.precipitationProbabilityMax)}%`);
  }

  return {
    recommended: reasons.length > 0,
    reasons,
  };
}

export function roundCoord10km(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export type WeatherQueryMode = "forecast" | "historical" | "archive";

export function buildWeatherCacheKey(params: {
  mode: WeatherQueryMode;
  lat: number;
  lng: number;
  startDate: string;
  endDate: string;
  timezone: string;
}): string {
  const lat = roundCoord10km(params.lat).toFixed(1);
  const lng = roundCoord10km(params.lng).toFixed(1);
  return `${params.mode}|${lat}|${lng}|${params.startDate}|${params.endDate}|${params.timezone}`;
}

export function subtractOneYearIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date format: ${isoDate}`);
  }
  const year = Number(match[1]) - 1;
  const month = match[2]!;
  const day = match[3]!;
  if (month === "02" && day === "29") {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return `${year}-02-${isLeap ? "29" : "28"}`;
  }
  return `${String(year).padStart(4, "0")}-${month}-${day}`;
}

export function resolveWeatherModeForDate(
  calendarDate: string,
  todayIso: string,
): {
  mode: WeatherQueryMode;
  queryDate: string;
  isHistoricalReference: boolean;
} {
  // calculateTripDayCount(today, target) - 1 gives signed day offset: target - today
  const diffDays = calculateTripDayCount(todayIso, calendarDate) - 1;

  if (diffDays > 15) {
    return {
      mode: "historical",
      queryDate: subtractOneYearIsoDate(calendarDate),
      isHistoricalReference: true,
    };
  }

  if (diffDays < -5) {
    return {
      mode: "archive",
      queryDate: calendarDate,
      isHistoricalReference: false,
    };
  }

  return {
    mode: "forecast",
    queryDate: calendarDate,
    isHistoricalReference: false,
  };
}

export function resolveDayWeatherCoordinates(
  dayId: string,
  items: ReadonlyArray<{
    tripDayId: string | null;
    spanEndDayId: string | null;
    status: string;
    bookingStatus?: string;
    isPlanB: boolean;
    sortOrder: number;
    lat: number | null;
    lng: number | null;
  }>,
  trip: { centerLat: number | null; centerLng: number | null },
): {
  lat: number;
  lng: number;
  source: "item" | "trip_center";
} | null {
  const candidates = items
    .filter(
      (item) =>
        item.tripDayId === dayId &&
        item.status === "scheduled" &&
        !item.isPlanB &&
        item.bookingStatus !== "cancelled" &&
        isValidCoordinates(item.lat, item.lng),
    )
    .sort((a, b) => {
      const aSpan = a.spanEndDayId ? 1 : 0;
      const bSpan = b.spanEndDayId ? 1 : 0;
      if (aSpan !== bSpan) {
        return aSpan - bSpan;
      }
      return a.sortOrder - b.sortOrder;
    });

  const firstItem = candidates[0];
  if (firstItem && firstItem.lat !== null && firstItem.lng !== null) {
    return {
      lat: firstItem.lat,
      lng: firstItem.lng,
      source: "item",
    };
  }

  if (isValidCoordinates(trip.centerLat, trip.centerLng)) {
    return {
      lat: trip.centerLat!,
      lng: trip.centerLng!,
      source: "trip_center",
    };
  }

  return null;
}

export function getTodayIsoInTimezone(
  timezone: string,
  now: Date = new Date(),
): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC date
  }
  return now.toISOString().slice(0, 10);
}

export function formatIsoDateTimeToHm(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") {
    return null;
  }
  const match = /T(\d{2}:\d{2})/.exec(value);
  return match?.[1] ?? null;
}

export function chunkConsecutiveIsoDates(dates: readonly string[], maxSpanDays = 31): Array<{
  startDate: string;
  endDate: string;
  dates: string[];
}> {
  if (dates.length === 0) {
    return [];
  }
  const sorted = [...new Set(dates)].sort();
  const chunks: Array<{ startDate: string; endDate: string; dates: string[] }> = [];
  let current: string[] = [sorted[0]!];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = current[current.length - 1]!;
    const next = sorted[i]!;
    const expectedNext = addDaysToIsoDate(prev, 1);
    const spanLength = calculateTripDayCount(current[0]!, next);

    if (next === expectedNext && spanLength <= maxSpanDays) {
      current.push(next);
    } else {
      chunks.push({
        startDate: current[0]!,
        endDate: current[current.length - 1]!,
        dates: current,
      });
      current = [next];
    }
  }

  chunks.push({
    startDate: current[0]!,
    endDate: current[current.length - 1]!,
    dates: current,
  });

  return chunks;
}

export interface DayWeatherForecast {
  dayId: string;
  dayNumber: number;
  calendarDate: string;
  status: "ok" | "no_coordinates" | "unavailable";
  coordinateSource: "item" | "trip_center" | "none";
  isHistoricalReference: boolean;
  referenceDate: string | null;
  weatherCode: number | null;
  weatherLabel: string | null;
  weatherKind: WeatherConditionKind;
  isSnow: boolean;
  tempMinC: number | null;
  tempMaxC: number | null;
  apparentTempMinC: number | null;
  apparentTempMaxC: number | null;
  precipitationProbabilityMax: number | null;
  snowfallCm: number | null;
  snowDepthCm: number | null;
  windSpeedMaxKmh: number | null;
  windGustsMaxKmh: number | null;
  sunrise: string | null;
  sunset: string | null;
  planBRecommended: boolean;
  planBReasons: string[];
}
