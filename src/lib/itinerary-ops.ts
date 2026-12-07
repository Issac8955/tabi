import { isValidCoordinates } from "@/lib/maps";
import type { ItineraryCategory } from "@/lib/constants";

const LOCAL_PHONE_ALLOWED_CHARS_RE = /^[0-9+\-()\s]{3,32}$/;

/**
 * Validates a local phone number string.
 * Only digits, +, -, (), and spaces are permitted (3–32 chars, at least 3 digits)
 * to strictly prevent tel: scheme injection (e.g., ';', '#', '*', letters, newlines).
 */
export function isValidLocalPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!LOCAL_PHONE_ALLOWED_CHARS_RE.test(trimmed)) {
    return false;
  }
  const digitMatches = trimmed.match(/\d/g);
  return Boolean(digitMatches && digitMatches.length >= 3);
}

/**
 * Builds a sanitized `tel:` href from a raw local phone string, or null if invalid.
 */
export function buildSafeTelHref(
  raw: string | null | undefined,
): string | null {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!isValidLocalPhone(trimmed)) {
    return null;
  }
  const hasLeadingPlus = trimmed.startsWith("+");
  const stripped = trimmed.replace(/[^0-9-]/g, "").replace(/-+/g, "-");
  const cleanDigits = stripped.replace(/^-+|-+$/g, "");
  if (cleanDigits.replace(/-/g, "").length < 3) {
    return null;
  }
  return `tel:${hasLeadingPlus ? `+${cleanDigits}` : cleanDigits}`;
}

export type SpanDayPosition = "start" | "middle" | "end";

export interface SpanBannerSourceItem {
  id: string;
  tripDayId: string | null;
  spanEndDayId: string | null;
  status: "scheduled" | "wishlist";
  isPlanB: boolean;
  category: ItineraryCategory;
}

export interface SpanBannerEntry<T extends SpanBannerSourceItem = SpanBannerSourceItem> {
  item: T;
  position: SpanDayPosition;
  positionLabel: string;
  startDayNumber: number;
  endDayNumber: number;
}

export interface SpanBannerDayLike {
  id: string;
  dayNumber: number;
}

function getSpanPositionLabel(
  category: ItineraryCategory,
  position: SpanDayPosition,
): string {
  if (category === "lodging") {
    if (position === "start") return "入住";
    if (position === "end") return "退房";
    return "連住";
  }
  if (category === "flight" || category === "transit") {
    if (position === "start") return "出發（過夜）";
    if (position === "end") return "抵達";
    return "跨日中";
  }
  if (position === "start") return "跨日開始";
  if (position === "end") return "跨日結束";
  return "跨日中";
}

/**
 * Computes multi-day span banners indexed by tripDayId for all covered days.
 * Excludes wishlist items, Plan B items, and invalid/reversed spans.
 */
export function computeSpanBannersByDayId<T extends SpanBannerSourceItem>(
  days: SpanBannerDayLike[],
  items: T[],
): Map<string, Array<SpanBannerEntry<T>>> {
  const result = new Map<string, Array<SpanBannerEntry<T>>>();
  const sortedDays = [...days].sort((a, b) => a.dayNumber - b.dayNumber);
  const dayById = new Map(sortedDays.map((d) => [d.id, d]));

  for (const day of sortedDays) {
    result.set(day.id, []);
  }

  for (const item of items) {
    if (
      item.status !== "scheduled" ||
      item.isPlanB ||
      !item.tripDayId ||
      !item.spanEndDayId
    ) {
      continue;
    }

    const startDay = dayById.get(item.tripDayId);
    const endDay = dayById.get(item.spanEndDayId);
    if (!startDay || !endDay || endDay.dayNumber <= startDay.dayNumber) {
      continue;
    }

    for (const day of sortedDays) {
      if (day.dayNumber < startDay.dayNumber || day.dayNumber > endDay.dayNumber) {
        continue;
      }

      const position: SpanDayPosition =
        day.dayNumber === startDay.dayNumber
          ? "start"
          : day.dayNumber === endDay.dayNumber
            ? "end"
            : "middle";

      const bucket = result.get(day.id) ?? [];
      bucket.push({
        item,
        position,
        positionLabel: getSpanPositionLabel(item.category, position),
        startDayNumber: startDay.dayNumber,
        endDayNumber: endDay.dayNumber,
      });
      result.set(day.id, bucket);
    }
  }

  return result;
}

export interface SpanBannerByDayNumberItem {
  category: ItineraryCategory;
  dayNumber: number;
  spanEndDayNumber: number | null;
  isPlanB?: boolean;
}

/**
 * Computes multi-day span banners indexed by dayNumber (used by public share pages
 * where internal tripDayId UUIDs/CUIDs are not exposed).
 */
export function computeSpanBannersByDayNumber<T extends SpanBannerByDayNumberItem>(
  dayNumbers: number[],
  items: T[],
): Map<number, Array<SpanBannerEntry<T & SpanBannerSourceItem>>> {
  const result = new Map<number, Array<SpanBannerEntry<T & SpanBannerSourceItem>>>();
  const sortedDayNumbers = [...dayNumbers].sort((a, b) => a - b);

  for (const dayNumber of sortedDayNumbers) {
    result.set(dayNumber, []);
  }

  for (const item of items) {
    if (
      item.isPlanB ||
      item.spanEndDayNumber === null ||
      item.spanEndDayNumber <= item.dayNumber
    ) {
      continue;
    }

    for (const dayNumber of sortedDayNumbers) {
      if (dayNumber < item.dayNumber || dayNumber > item.spanEndDayNumber) {
        continue;
      }

      const position: SpanDayPosition =
        dayNumber === item.dayNumber
          ? "start"
          : dayNumber === item.spanEndDayNumber
            ? "end"
            : "middle";

      const bucket = result.get(dayNumber) ?? [];
      bucket.push({
        item: {
          ...item,
          id: `${item.dayNumber}-${item.spanEndDayNumber}`,
          tripDayId: String(item.dayNumber),
          spanEndDayId: String(item.spanEndDayNumber),
          status: "scheduled",
          isPlanB: Boolean(item.isPlanB),
        },
        position,
        positionLabel: getSpanPositionLabel(item.category, position),
        startDayNumber: item.dayNumber,
        endDayNumber: item.spanEndDayNumber,
      });
      result.set(dayNumber, bucket);
    }
  }

  return result;
}

export interface LocalsCardInput {
  title: string;
  localName?: string | null;
  localAddress?: string | null;
  localPhone?: string | null;
  address?: string | null;
  locationName?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface LocalsCardData {
  primaryName: string;
  primaryAddress: string;
  secondaryAddress: string | null;
  coordinatesLabel: string | null;
  phoneDisplay: string | null;
  telHref: string | null;
  usedFallback: boolean;
}

/**
 * Resolves high-contrast Locals / Taxi card display data with clean fallbacks
 * for M1 legacy items that lack `localName` / `localAddress`.
 */
export function buildLocalsCardData(input: LocalsCardInput): LocalsCardData {
  const localName = input.localName?.trim() || null;
  const localAddress = input.localAddress?.trim() || null;
  const locationName = input.locationName?.trim() || null;
  const address = input.address?.trim() || null;
  const title = input.title.trim();

  const coordinatesLabel = isValidCoordinates(input.lat, input.lng)
    ? `${input.lat!.toFixed(5)}, ${input.lng!.toFixed(5)}`
    : null;

  const primaryName = localName || locationName || title;
  const primaryAddress =
    localAddress || address || locationName || coordinatesLabel || title;

  let secondaryAddress: string | null = null;
  if (localAddress) {
    const candidate = address || locationName || null;
    if (candidate && candidate !== localAddress && candidate !== primaryName) {
      secondaryAddress = candidate;
    }
  } else if (address && locationName && address !== primaryName && address !== primaryAddress) {
    secondaryAddress = address;
  }

  const rawPhone = input.localPhone?.trim() || null;
  const telHref = buildSafeTelHref(rawPhone);
  const phoneDisplay = telHref ? rawPhone : null;

  return {
    primaryName,
    primaryAddress,
    secondaryAddress,
    coordinatesLabel,
    phoneDisplay,
    telHref,
    usedFallback: !localName && !localAddress,
  };
}
