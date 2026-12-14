import { calculateTripDayCount, isValidIanaTimeZone } from "@/lib/date";
import { getZonedDateAndTime } from "@/lib/today-view";

export type ItineraryTopView = "timeline" | "wishlist" | "map";

export interface ParsedItineraryNavState {
  view: ItineraryTopView;
  focusedDayNumber: number | null;
  highlightItemId: string | null;
  highlightPinId: string | null;
}

export interface CollapsedDaySummaryItem {
  title: string;
  arrivedAt?: Date | string | null;
  isTimeLocked?: boolean | null;
}

export interface CollapsedDaySummary {
  dayLabel: string;
  dateLabel: string;
  stopCount: number;
  stopCountLabel: string;
  previewTitles: string[];
  hasMoreItems: boolean;
  previewText: string;
  allArrived: boolean;
  arrivedCount: number;
  lockedCount: number;
  spanBannerCount: number;
  planBCount: number;
  summaryLine: string;
}

export interface HighlightItemTarget {
  view: "timeline" | "wishlist";
  dayNumber: number | null;
  isPlanB: boolean;
  dayId: string | null;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ZH_WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"] as const;

function pickFirst(
  value: string | string[] | null | undefined,
): string | null {
  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : null;
  }
  return typeof value === "string" ? value : null;
}

/**
 * Detects the active trip day number (1-indexed) when the current date in the trip's
 * timezone falls within [startDate, endDate]. Returns null otherwise.
 */
export function detectOngoingTripDayNumber(params: {
  startDate: string;
  endDate: string;
  timezone: string;
  dayNumbers: number[];
  now?: Date;
}): number | null {
  const { startDate, endDate, timezone, dayNumbers, now = new Date() } = params;
  const safeTimezone = isValidIanaTimeZone(timezone) ? timezone.trim() : "UTC";

  let todayDate: string;
  try {
    todayDate = getZonedDateAndTime(safeTimezone, now).date;
  } catch {
    todayDate = getZonedDateAndTime("UTC", now).date;
  }

  if (todayDate < startDate || todayDate > endDate) {
    return null;
  }

  const dayNumber = calculateTripDayCount(startDate, todayDate);
  return dayNumbers.includes(dayNumber) ? dayNumber : null;
}

/**
 * Parses URL query parameters (`view`, `day`, `highlightItem`, `highlightPin`)
 * with silent fallback for out-of-bounds or malformed values.
 */
export function parseItineraryNavQuery(params: {
  viewParam?: string | string[] | null;
  dayParam?: string | string[] | null;
  highlightItemParam?: string | string[] | null;
  highlightPinParam?: string | string[] | null;
  validDayNumbers: number[];
  defaultTodayDayNumber: number | null;
}): ParsedItineraryNavState {
  const {
    viewParam,
    dayParam,
    highlightItemParam,
    highlightPinParam,
    validDayNumbers,
    defaultTodayDayNumber,
  } = params;

  const highlightItemId = pickFirst(highlightItemParam)?.trim() || null;
  const highlightPinId = pickFirst(highlightPinParam)?.trim() || null;
  const rawView = pickFirst(viewParam)?.trim().toLowerCase();

  if (rawView === "wishlist") {
    return {
      view: "wishlist",
      focusedDayNumber: null,
      highlightItemId,
      highlightPinId,
    };
  }

  if (rawView === "map") {
    return {
      view: "map",
      focusedDayNumber: null,
      highlightItemId,
      highlightPinId,
    };
  }

  const safeDefaultDay =
    defaultTodayDayNumber !== null &&
    validDayNumbers.includes(defaultTodayDayNumber)
      ? defaultTodayDayNumber
      : null;

  const rawDay = pickFirst(dayParam)?.trim().toLowerCase();
  if (rawDay === "all") {
    return {
      view: "timeline",
      focusedDayNumber: null,
      highlightItemId,
      highlightPinId,
    };
  }

  if (rawDay && /^\d+$/.test(rawDay)) {
    const parsed = Number(rawDay);
    return {
      view: "timeline",
      focusedDayNumber: validDayNumbers.includes(parsed)
        ? parsed
        : safeDefaultDay,
      highlightItemId,
      highlightPinId,
    };
  }

  return {
    view: "timeline",
    focusedDayNumber: safeDefaultDay,
    highlightItemId,
    highlightPinId,
  };
}

/**
 * Builds the synchronized URL for router.replace(..., { scroll: false }).
 */
export function buildItineraryNavUrl(
  pathname: string,
  options: {
    view: ItineraryTopView;
    focusedDayNumber: number | null;
    isOngoingTrip?: boolean;
    explicitAll?: boolean;
  },
): string {
  const {
    view,
    focusedDayNumber,
    isOngoingTrip = false,
    explicitAll = false,
  } = options;

  if (view === "wishlist") {
    return `${pathname}?view=wishlist`;
  }

  if (view === "map") {
    return `${pathname}?view=map`;
  }

  if (focusedDayNumber !== null) {
    return `${pathname}?day=${focusedDayNumber}`;
  }

  if (isOngoingTrip || explicitAll) {
    return `${pathname}?day=all`;
  }

  return pathname;
}

/**
 * Formats an ISO date (`YYYY-MM-DD`) into compact `M/D` (e.g. `3/1`).
 */
export function formatShortMonthDay(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  const month = Number(match[2]);
  const day = Number(match[3]);
  return `${month}/${day}`;
}

/**
 * Formats an ISO date (`YYYY-MM-DD`) into Traditional Chinese weekday (e.g. `週日`).
 */
export function formatShortWeekdayZh(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) {
    return "";
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return ZH_WEEKDAYS[utcDay] ?? "";
}

/**
 * Formats the collapsed single-day accordion summary line and status counts.
 */
export function formatCollapsedDaySummary(params: {
  dayNumber: number;
  calendarDate: string;
  items: CollapsedDaySummaryItem[];
  spanBannerCount?: number;
  planBCount?: number;
  maxPreviewItems?: number;
}): CollapsedDaySummary {
  const {
    dayNumber,
    calendarDate,
    items,
    spanBannerCount = 0,
    planBCount = 0,
    maxPreviewItems = 3,
  } = params;

  const dayLabel = `Day ${dayNumber}`;
  const shortDate = formatShortMonthDay(calendarDate);
  const weekday = formatShortWeekdayZh(calendarDate);
  const dateLabel = weekday ? `${shortDate} (${weekday})` : shortDate;
  const stopCount = items.length;
  const stopCountLabel = `${stopCount} 站`;

  const previewTitles = items
    .slice(0, maxPreviewItems)
    .map((item) => item.title.trim())
    .filter(Boolean);
  const hasMoreItems = items.length > maxPreviewItems;

  const previewText =
    stopCount === 0
      ? "尚無排程"
      : `${previewTitles.join("、")}${hasMoreItems ? "…" : ""}`;

  const arrivedCount = items.filter((item) => Boolean(item.arrivedAt)).length;
  const allArrived = stopCount > 0 && arrivedCount === stopCount;
  const lockedCount = items.filter((item) => Boolean(item.isTimeLocked)).length;

  const summaryLine = `${dayLabel} · ${dateLabel} · ${stopCountLabel} · ${previewText}`;

  return {
    dayLabel,
    dateLabel,
    stopCount,
    stopCountLabel,
    previewTitles,
    hasMoreItems,
    previewText,
    allArrived,
    arrivedCount,
    lockedCount,
    spanBannerCount,
    planBCount,
    summaryLine,
  };
}

/**
 * Resolves a searched itinerary item ID (from Cmd+K) into its target view and day.
 */
export function resolveHighlightItemTarget(params: {
  itemId: string;
  items: Array<{
    id: string;
    status: string;
    tripDayId: string | null;
    isPlanB?: boolean;
  }>;
  days: Array<{ id: string; dayNumber: number }>;
}): HighlightItemTarget | null {
  const { itemId, items, days } = params;
  const targetItem = items.find((item) => item.id === itemId);
  if (!targetItem) {
    return null;
  }

  if (targetItem.status === "wishlist") {
    return {
      view: "wishlist",
      dayNumber: null,
      isPlanB: false,
      dayId: null,
    };
  }

  if (targetItem.status === "scheduled" && targetItem.tripDayId) {
    const day = days.find((d) => d.id === targetItem.tripDayId);
    return {
      view: "timeline",
      dayNumber: day?.dayNumber ?? null,
      isPlanB: Boolean(targetItem.isPlanB),
      dayId: day?.id ?? null,
    };
  }

  return null;
}
