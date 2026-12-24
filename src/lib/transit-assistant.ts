import type { TransitLegMode } from "@/db/schema";
import { isSafeHttpUrl, isValidCoordinates } from "@/lib/maps";
import { isInSouthKorea } from "@/lib/navigation-routing";
import { parseHhMmToMinutes } from "@/lib/schedule-shift";
import { getZonedDateAndTime } from "@/lib/today-view";
import type { DayWeatherForecast } from "@/lib/weather";

export const TRANSIT_LEG_MODE_META: Record<
  TransitLegMode,
  { label: string; shortLabel: string; googleTravelMode: string }
> = {
  walk: { label: "步行", shortLabel: "步", googleTravelMode: "walking" },
  transit: { label: "大眾運輸", shortLabel: "乘", googleTravelMode: "transit" },
  taxi: { label: "的士／計程車", shortLabel: "的", googleTravelMode: "driving" },
  drive: { label: "自駕", shortLabel: "駕", googleTravelMode: "driving" },
  shuttle: { label: "接駁車", shortLabel: "駁", googleTravelMode: "transit" },
};

const WALKABLE_MAX_KM = 1.8;
const NORMAL_WALK_KMH = 4.5;
const ADVERSE_WALK_MULTIPLIER = 1.35;
const HEAVY_RAIN_WMO_CODES = new Set([63, 65, 81, 82, 95, 96, 99]);

export interface TransitTimeFields {
  plannedDepartureTime: string | null;
  plannedArrivalTime: string | null;
  backupDepartureTime: string | null;
  backupArrivalTime: string | null;
}

/**
 * Automatically derives estimated travel minutes from planned departure and arrival HH:MM.
 * Returns null if either is missing or non-positive.
 */
export function computeAutoEstimatedMinutes(
  plannedDepartureTime: string | null | undefined,
  plannedArrivalTime: string | null | undefined,
): number | null {
  const depMin = parseHhMmToMinutes(plannedDepartureTime);
  const arrMin = parseHhMmToMinutes(plannedArrivalTime);
  if (depMin === null || arrMin === null) {
    return null;
  }
  const diff = arrMin - depMin;
  if (diff <= 0 || diff > 1440) {
    return null;
  }
  return diff;
}

/**
 * Computes delay in minutes when switching from planned transit leg to backup next departure/arrival.
 * Priority:
 *   1. backupArrivalTime - plannedArrivalTime
 *   2. backupDepartureTime - plannedDepartureTime (when arrival pair is unavailable)
 */
export function computeBackupDelayMinutes(
  leg: TransitTimeFields,
): number | null {
  const plannedArr = parseHhMmToMinutes(leg.plannedArrivalTime);
  const backupArr = parseHhMmToMinutes(leg.backupArrivalTime);
  if (plannedArr !== null && backupArr !== null) {
    return backupArr - plannedArr;
  }

  const plannedDep = parseHhMmToMinutes(leg.plannedDepartureTime);
  const backupDep = parseHhMmToMinutes(leg.backupDepartureTime);
  if (plannedDep !== null && backupDep !== null) {
    return backupDep - plannedDep;
  }

  return null;
}

export interface AdverseTransitWeatherResult {
  isAdverse: boolean;
  reasons: string[];
  kind: "clear" | "snow" | "rain" | "wind" | "mixed";
}

/**
 * Detects whether a day's Open-Meteo weather forecast warrants adverse transit precautions.
 * Silently degrades to `{ isAdverse: false }` when forecast is missing or unavailable.
 */
export function detectAdverseTransitWeather(
  weather: DayWeatherForecast | null | undefined,
): AdverseTransitWeatherResult {
  if (!weather || weather.status !== "ok") {
    return { isAdverse: false, reasons: [], kind: "clear" };
  }

  const reasons: string[] = [];
  let hasSnow = false;
  let hasRain = false;
  let hasWind = false;

  if (
    weather.isSnow ||
    weather.weatherKind === "snow" ||
    weather.weatherKind === "blizzard" ||
    weather.weatherKind === "freezing" ||
    (typeof weather.snowfallCm === "number" &&
      Number.isFinite(weather.snowfallCm) &&
      weather.snowfallCm >= 1)
  ) {
    hasSnow = true;
    if (
      typeof weather.snowfallCm === "number" &&
      Number.isFinite(weather.snowfallCm) &&
      weather.snowfallCm >= 1
    ) {
      reasons.push(`預報降雪 ${weather.snowfallCm.toFixed(1)} cm`);
    } else {
      reasons.push(`預報天氣為${weather.weatherLabel ?? "降雪／結冰"}`);
    }
  }

  const code = weather.weatherCode;
  if (
    weather.weatherKind === "storm" ||
    (typeof code === "number" && HEAVY_RAIN_WMO_CODES.has(code)) ||
    (weather.weatherKind === "rain" &&
      typeof weather.precipitationProbabilityMax === "number" &&
      weather.precipitationProbabilityMax >= 60)
  ) {
    hasRain = true;
    if (weather.weatherKind === "storm") {
      reasons.push(`預報${weather.weatherLabel ?? "雷暴"}`);
    } else if (
      typeof weather.precipitationProbabilityMax === "number" &&
      weather.precipitationProbabilityMax >= 60
    ) {
      reasons.push(`降雨機率 ${Math.round(weather.precipitationProbabilityMax)}%`);
    } else {
      reasons.push(`預報${weather.weatherLabel ?? "較大雨勢"}`);
    }
  }

  const maxWind = Math.max(
    typeof weather.windGustsMaxKmh === "number" &&
      Number.isFinite(weather.windGustsMaxKmh)
      ? weather.windGustsMaxKmh
      : 0,
    typeof weather.windSpeedMaxKmh === "number" &&
      Number.isFinite(weather.windSpeedMaxKmh)
      ? weather.windSpeedMaxKmh
      : 0,
  );
  if (maxWind >= 40) {
    hasWind = true;
    reasons.push(`強陣風 ${Math.round(maxWind)} km/h`);
  }

  if (reasons.length === 0) {
    return { isAdverse: false, reasons: [], kind: "clear" };
  }

  const activeKinds = [hasSnow, hasRain, hasWind].filter(Boolean).length;
  const kind =
    activeKinds > 1 ? "mixed" : hasSnow ? "snow" : hasRain ? "rain" : "wind";

  return { isAdverse: true, reasons, kind };
}

export interface WeatherAwareTransitEvaluation {
  recommendedMode: TransitLegMode;
  recommendationLabel: string;
  isAdverseWeather: boolean;
  weatherReasons: string[];
  weatherKind: AdverseTransitWeatherResult["kind"];
  weatherSwitchedToRide: boolean;
  baseWalkMinutes: number | null;
  effectiveWalkMinutes: number | null;
  effectiveTransitMinutes: number | null;
  walkMultiplier: number;
}

/**
 * Computes weather-aware transit recommendations using Haversine distance and existing Open-Meteo data.
 * - Normal weather & distance <= 1.8 km: recommends walking (~4.5 km/h).
 * - Adverse weather (snow / heavy rain / strong wind) & distance <= 1.8 km:
 *   switches recommendation to taxi/ride ("建議搭車／的士") and applies 1.35x buffer to walk estimate.
 */
export function evaluateWeatherAwareTransit(params: {
  distanceKm: number | null | undefined;
  weather?: DayWeatherForecast | null;
  savedMode?: TransitLegMode | null;
  savedEstimatedMinutes?: number | null;
}): WeatherAwareTransitEvaluation {
  const weatherEval = detectAdverseTransitWeather(params.weather);
  const hasDistance =
    typeof params.distanceKm === "number" &&
    Number.isFinite(params.distanceKm) &&
    params.distanceKm >= 0;

  const baseWalkMinutes = hasDistance
    ? Math.max(3, Math.round((params.distanceKm! / NORMAL_WALK_KMH) * 60))
    : null;

  const walkMultiplier = weatherEval.isAdverse ? ADVERSE_WALK_MULTIPLIER : 1;
  const effectiveWalkMinutes =
    baseWalkMinutes !== null
      ? Math.ceil(baseWalkMinutes * walkMultiplier)
      : null;

  let recommendedMode: TransitLegMode = params.savedMode ?? "transit";
  let weatherSwitchedToRide = false;

  if (hasDistance && params.distanceKm! <= WALKABLE_MAX_KM) {
    if (weatherEval.isAdverse) {
      if (!params.savedMode || params.savedMode === "walk") {
        recommendedMode = "taxi";
        weatherSwitchedToRide = true;
      }
    } else if (!params.savedMode) {
      recommendedMode = "walk";
    }
  } else if (hasDistance && !params.savedMode) {
    recommendedMode = "transit";
  }

  let recommendationLabel = TRANSIT_LEG_MODE_META[recommendedMode].label;
  if (weatherSwitchedToRide) {
    recommendationLabel = "建議搭車／的士";
  } else if (
    hasDistance &&
    params.distanceKm! <= WALKABLE_MAX_KM &&
    !weatherEval.isAdverse &&
    recommendedMode === "walk"
  ) {
    recommendationLabel = "建議步行";
  } else if (weatherEval.isAdverse && params.savedMode === "walk") {
    recommendationLabel = "建議搭車／的士";
    weatherSwitchedToRide = true;
  }

  let effectiveTransitMinutes: number | null = null;
  if (
    typeof params.savedEstimatedMinutes === "number" &&
    Number.isInteger(params.savedEstimatedMinutes) &&
    params.savedEstimatedMinutes > 0
  ) {
    effectiveTransitMinutes =
      params.savedMode === "walk" && weatherEval.isAdverse
        ? Math.ceil(params.savedEstimatedMinutes * ADVERSE_WALK_MULTIPLIER)
        : params.savedEstimatedMinutes;
  } else if (params.savedMode === "walk" && effectiveWalkMinutes !== null) {
    effectiveTransitMinutes = effectiveWalkMinutes;
  } else if (!params.savedMode && hasDistance) {
    if (params.distanceKm! <= WALKABLE_MAX_KM) {
      effectiveTransitMinutes = effectiveWalkMinutes;
    } else {
      // Heuristic transit estimate (~24 km/h avg + 8m wait/transfer buffer)
      effectiveTransitMinutes = Math.max(
        10,
        Math.round((params.distanceKm! / 24) * 60) + 8,
      );
    }
  }

  return {
    recommendedMode,
    recommendationLabel,
    isAdverseWeather: weatherEval.isAdverse,
    weatherReasons: weatherEval.reasons,
    weatherKind: weatherEval.kind,
    weatherSwitchedToRide,
    baseWalkMinutes,
    effectiveWalkMinutes,
    effectiveTransitMinutes,
    walkMultiplier,
  };
}

export type TransferBufferStatus = "ok" | "tight" | "overdue" | "unknown";

export interface TransferBufferEvaluation {
  status: TransferBufferStatus;
  bufferMinutes: number | null;
  requiredBufferMinutes: number;
  isHighAlert: boolean;
  label: string | null;
}

/**
 * Checks whether the transfer buffer between `fromItem.endTime + transitMinutes` (or planned arrival)
 * and `toItem.startTime` is sufficient.
 * - Normal weather threshold: < 15 min -> tight warning.
 * - Adverse weather threshold: < 25 min -> tight warning.
 * - If `toIsTimeLocked` is true and tight/overdue -> escalates to `isHighAlert: true`.
 */
export function evaluateTransferBuffer(params: {
  fromEndTime: string | null | undefined;
  toStartTime: string | null | undefined;
  transitMinutes: number | null | undefined;
  plannedArrivalTime?: string | null | undefined;
  isAdverseWeather?: boolean;
  toIsTimeLocked?: boolean;
}): TransferBufferEvaluation {
  const requiredBufferMinutes = params.isAdverseWeather ? 25 : 15;
  const toStartMin = parseHhMmToMinutes(params.toStartTime);

  if (toStartMin === null) {
    return {
      status: "unknown",
      bufferMinutes: null,
      requiredBufferMinutes,
      isHighAlert: false,
      label: null,
    };
  }

  let arrivalMin: number | null = null;
  const fromEndMin = parseHhMmToMinutes(params.fromEndTime);
  if (
    fromEndMin !== null &&
    typeof params.transitMinutes === "number" &&
    Number.isFinite(params.transitMinutes) &&
    params.transitMinutes > 0
  ) {
    arrivalMin = fromEndMin + Math.round(params.transitMinutes);
  } else {
    arrivalMin = parseHhMmToMinutes(params.plannedArrivalTime);
  }

  if (arrivalMin === null) {
    return {
      status: "unknown",
      bufferMinutes: null,
      requiredBufferMinutes,
      isHighAlert: false,
      label: null,
    };
  }

  const bufferMinutes = toStartMin - arrivalMin;
  const toLocked = Boolean(params.toIsTimeLocked);

  if (bufferMinutes < 0) {
    const lateMins = Math.abs(bufferMinutes);
    return {
      status: "overdue",
      bufferMinutes,
      requiredBufferMinutes,
      isHighAlert: toLocked,
      label: toLocked
        ? `鎖定站點超時 ${lateMins} 分鐘`
        : `預計超時 ${lateMins} 分鐘`,
    };
  }

  if (bufferMinutes < requiredBufferMinutes) {
    return {
      status: "tight",
      bufferMinutes,
      requiredBufferMinutes,
      isHighAlert: toLocked,
      label: toLocked
        ? `鎖定轉乘緩衝不足（僅 ${bufferMinutes} 分鐘）`
        : `轉乘緩衝不足（僅 ${bufferMinutes} 分鐘）`,
    };
  }

  return {
    status: "ok",
    bufferMinutes,
    requiredBufferMinutes,
    isHighAlert: false,
    label: `緩衝 ${bufferMinutes} 分鐘`,
  };
}

/**
 * Pure bounding-box check for Japan (Hokkaido through Okinawa),
 * excluding South Korea (via `isInSouthKorea`) and Taiwan.
 */
export function isInJapan(
  lat: number | null | undefined,
  lng: number | null | undefined,
): boolean {
  if (!isValidCoordinates(lat, lng)) {
    return false;
  }
  if (isInSouthKorea(lat, lng)) {
    return false;
  }
  const numLat = lat as number;
  const numLng = lng as number;

  // Okinawa / Ryukyu Islands
  if (numLat >= 24.0 && numLat <= 27.5 && numLng >= 122.8 && numLng <= 130.5) {
    return true;
  }

  // Main islands (Kyushu, Shikoku, Honshu, Hokkaido, Tsushima)
  if (numLat >= 30.0 && numLat <= 45.7 && numLng >= 129.15 && numLng <= 146.0) {
    return true;
  }

  return false;
}

export interface TransitEndpoint {
  name?: string | null;
  localName?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface TransitDeepLinksResult {
  region: "south_korea" | "japan" | "global";
  primaryLabel: string;
  primaryUrl: string | null;
  naverWebUrl: string | null;
  googleMapsUrl: string | null;
  yahooTransitUrl: string | null;
  copyOriginText: string | null;
  copyDestinationText: string | null;
  copyPairText: string | null;
}

function resolveEndpointLabel(endpoint: TransitEndpoint): string | null {
  const candidate =
    endpoint.localName?.trim() ||
    endpoint.name?.trim() ||
    endpoint.address?.trim() ||
    null;
  if (candidate) {
    return candidate;
  }
  if (isValidCoordinates(endpoint.lat, endpoint.lng)) {
    return `${(endpoint.lat as number).toFixed(6)},${(endpoint.lng as number).toFixed(6)}`;
  }
  return null;
}

function resolveGoogleEndpointParam(endpoint: TransitEndpoint): string | null {
  if (isValidCoordinates(endpoint.lat, endpoint.lng)) {
    return `${(endpoint.lat as number).toFixed(6)},${(endpoint.lng as number).toFixed(6)}`;
  }
  return resolveEndpointLabel(endpoint);
}

function toZonedEpochSeconds(
  dateIso: string,
  timeHhMm: string,
  timezone: string,
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeHhMm);
  if (!dateMatch || !timeMatch) {
    return null;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  try {
    const naiveUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
    // Compute offset between UTC instant and formatted wall clock in `timezone`
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date(naiveUtcMs));
    const map = new Map(parts.map((p) => [p.type, p.value]));
    const formattedHour = map.get("hour") === "24" ? "00" : map.get("hour");
    const zonedAsUtcMs = Date.UTC(
      Number(map.get("year")),
      Number(map.get("month")) - 1,
      Number(map.get("day")),
      Number(formattedHour),
      Number(map.get("minute")),
      0,
    );
    const offsetMs = zonedAsUtcMs - naiveUtcMs;
    return Math.floor((naiveUtcMs - offsetMs) / 1000);
  } catch {
    return null;
  }
}

/**
 * Generates zero-API HTTPS web deep links for live next-departure transit lookup.
 * - South Korea: Naver Map Web URL (`https://map.naver.com/...`, NEVER `nmap://`) + copy texts + Google Maps fallback.
 * - Japan: Google Maps Web Transit URL + Yahoo! Transit Japan Web URL.
 * - Global: Google Maps Web Transit URL.
 */
export function buildTransitDeepLinks(params: {
  origin: TransitEndpoint;
  destination: TransitEndpoint;
  mode?: TransitLegMode | null;
  departureOption?: "now" | "planned";
  plannedDateIso?: string | null;
  plannedTimeHhMm?: string | null;
  timezone?: string | null;
}): TransitDeepLinksResult {
  const isSk =
    isInSouthKorea(params.origin.lat, params.origin.lng) ||
    isInSouthKorea(params.destination.lat, params.destination.lng);
  const isJp =
    !isSk &&
    (isInJapan(params.origin.lat, params.origin.lng) ||
      isInJapan(params.destination.lat, params.destination.lng));

  const region: TransitDeepLinksResult["region"] = isSk
    ? "south_korea"
    : isJp
      ? "japan"
      : "global";

  const copyOriginText = resolveEndpointLabel(params.origin);
  const copyDestinationText = resolveEndpointLabel(params.destination);
  const copyPairText =
    copyOriginText && copyDestinationText
      ? `${copyOriginText} → ${copyDestinationText}`
      : (copyDestinationText ?? copyOriginText);

  const googleOrigin = resolveGoogleEndpointParam(params.origin);
  const googleDest = resolveGoogleEndpointParam(params.destination);
  const travelMode =
    TRANSIT_LEG_MODE_META[params.mode ?? "transit"].googleTravelMode;

  let googleMapsUrl: string | null = null;
  if (googleOrigin && googleDest) {
    const query = new URLSearchParams({
      api: "1",
      origin: googleOrigin,
      destination: googleDest,
      travelmode: travelMode,
    });
    if (
      params.departureOption === "planned" &&
      params.plannedDateIso &&
      params.plannedTimeHhMm &&
      params.timezone
    ) {
      const epoch = toZonedEpochSeconds(
        params.plannedDateIso,
        params.plannedTimeHhMm,
        params.timezone,
      );
      if (epoch !== null && epoch > 0) {
        query.set("departure_time", String(epoch));
      }
    }
    const candidate = `https://www.google.com/maps/dir/?${query.toString()}`;
    if (isSafeHttpUrl(candidate)) {
      googleMapsUrl = candidate;
    }
  }

  let naverWebUrl: string | null = null;
  if (region === "south_korea") {
    const hasBothCoords =
      isValidCoordinates(params.origin.lat, params.origin.lng) &&
      isValidCoordinates(params.destination.lat, params.destination.lng);

    if (hasBothCoords) {
      const oLabel = encodeURIComponent(copyOriginText ?? "Origin");
      const dLabel = encodeURIComponent(copyDestinationText ?? "Destination");
      const naverMode =
        params.mode === "walk"
          ? "walk"
          : params.mode === "drive" || params.mode === "taxi"
            ? "car"
            : "transit";
      const candidate = `https://map.naver.com/p/directions/${params.origin.lng},${params.origin.lat},${oLabel},,/${params.destination.lng},${params.destination.lat},${dLabel},,/-/${naverMode}`;
      if (isSafeHttpUrl(candidate)) {
        naverWebUrl = candidate;
      }
    } else if (copyDestinationText) {
      const candidate = `https://map.naver.com/p/search/${encodeURIComponent(copyDestinationText)}`;
      if (isSafeHttpUrl(candidate)) {
        naverWebUrl = candidate;
      }
    }
  }

  let yahooTransitUrl: string | null = null;
  if (region === "japan" && copyOriginText && copyDestinationText) {
    const yParams = new URLSearchParams({
      from: copyOriginText,
      to: copyDestinationText,
      type: "1",
    });
    if (
      params.departureOption === "planned" &&
      params.plannedDateIso &&
      params.plannedTimeHhMm
    ) {
      const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.plannedDateIso);
      const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
        params.plannedTimeHhMm,
      );
      if (dateMatch && timeMatch) {
        yParams.set("y", dateMatch[1]!);
        yParams.set("m", dateMatch[2]!);
        yParams.set("d", dateMatch[3]!);
        yParams.set("hh", timeMatch[1]!);
        yParams.set("m1", timeMatch[2]![0]!);
        yParams.set("m2", timeMatch[2]![1]!);
      }
    }
    const candidate = `https://transit.yahoo.co.jp/search/result?${yParams.toString()}`;
    if (isSafeHttpUrl(candidate)) {
      yahooTransitUrl = candidate;
    }
  }

  const primaryLabel =
    region === "south_korea" ? "Naver Map 網頁路線" : "Google Maps 即時路線";
  const primaryUrl =
    region === "south_korea"
      ? (naverWebUrl ?? googleMapsUrl)
      : googleMapsUrl;

  return {
    region,
    primaryLabel,
    primaryUrl,
    naverWebUrl,
    googleMapsUrl,
    yahooTransitUrl,
    copyOriginText,
    copyDestinationText,
    copyPairText,
  };
}

/**
 * Returns remaining minutes until a planned departure time on the trip's current local day.
 * Returns null if not today, invalid time, or departure has already passed.
 */
export function computeDepartureCountdownMinutes(params: {
  targetTimeHhMm: string | null | undefined;
  tripTimezone: string;
  calendarDate: string;
  now?: Date;
}): number | null {
  const targetMin = parseHhMmToMinutes(params.targetTimeHhMm);
  if (targetMin === null) {
    return null;
  }

  let zonedNow: { date: string; time: string };
  try {
    zonedNow = getZonedDateAndTime(params.tripTimezone, params.now ?? new Date());
  } catch {
    return null;
  }

  if (zonedNow.date !== params.calendarDate) {
    return null;
  }

  const nowMin = parseHhMmToMinutes(zonedNow.time);
  if (nowMin === null) {
    return null;
  }

  const diff = targetMin - nowMin;
  return diff >= 0 ? diff : null;
}
