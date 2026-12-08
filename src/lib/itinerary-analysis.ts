import { isValidCoordinates } from "@/lib/maps";
import { haversineDistanceKm } from "@/lib/route-map";

export interface AnalyzableItineraryItem {
  id: string;
  title: string;
  status: string;
  bookingStatus?: string;
  isPlanB: boolean;
  spanEndDayId?: string | null;
  sortOrder: number;
  startTime: string | null;
  endTime: string | null;
  lat: number | null;
  lng: number | null;
}

export interface DayLegDistance {
  fromItemId: string;
  toItemId: string;
  fromTitle: string;
  toTitle: string;
  distanceKm: number;
  isLongJump: boolean;
  isBacktrack: boolean;
  hint: string | null;
}

export interface DayDistanceAnalysis {
  legs: DayLegDistance[];
  legByToItemId: Record<string, DayLegDistance>;
  totalDistanceKm: number;
}

export interface DayTimeOverlap {
  firstItemId: string;
  secondItemId: string;
  firstTitle: string;
  secondTitle: string;
  message: string;
}

export interface DayTimeOverlapAnalysis {
  overlaps: DayTimeOverlap[];
  overlappingItemIds: string[];
  missingTimeItemIds: string[];
}

function isActiveSingleDayMainItem(item: AnalyzableItineraryItem): boolean {
  return (
    item.status === "scheduled" &&
    !item.isPlanB &&
    item.bookingStatus !== "cancelled" &&
    item.bookingStatus !== "canceled" &&
    (item.spanEndDayId === null || item.spanEndDayId === undefined)
  );
}

export function calculateDayLegDistances(
  items: readonly AnalyzableItineraryItem[],
  options?: { longJumpThresholdKm?: number },
): DayDistanceAnalysis {
  const longJumpThresholdKm = options?.longJumpThresholdKm ?? 30;

  const pinnedMain = [...items]
    .filter(
      (item) =>
        isActiveSingleDayMainItem(item) && isValidCoordinates(item.lat, item.lng),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const legs: DayLegDistance[] = [];
  const legByToItemId: Record<string, DayLegDistance> = {};
  let totalDistanceKm = 0;

  for (let i = 1; i < pinnedMain.length; i += 1) {
    const prev = pinnedMain[i - 1]!;
    const curr = pinnedMain[i]!;
    const distanceKm = haversineDistanceKm(
      prev.lat!,
      prev.lng!,
      curr.lat!,
      curr.lng!,
    );
    totalDistanceKm += distanceKm;

    const isLongJump = distanceKm >= longJumpThresholdKm;
    let isBacktrack = false;

    if (i >= 2) {
      const prevPrev = pinnedMain[i - 2]!;
      const prevLegDist = legs[legs.length - 1]!.distanceKm;
      const directAC = haversineDistanceKm(
        prevPrev.lat!,
        prevPrev.lng!,
        curr.lat!,
        curr.lng!,
      );
      if (
        prevLegDist >= 5 &&
        distanceKm >= 5 &&
        directAC < 0.35 * (prevLegDist + distanceKm)
      ) {
        isBacktrack = true;
      }
    }

    let hint: string | null = null;
    if (isBacktrack && isLongJump) {
      hint = "跨區折返且移動距離較長，建議確認交通時間";
    } else if (isBacktrack) {
      hint = "路線可能存在折返，可考慮微調前後順序";
    } else if (isLongJump) {
      hint = "跨區長距離移動，建議預留充裕轉乘時間";
    }

    const leg: DayLegDistance = {
      fromItemId: prev.id,
      toItemId: curr.id,
      fromTitle: prev.title,
      toTitle: curr.title,
      distanceKm,
      isLongJump,
      isBacktrack,
      hint,
    };

    legs.push(leg);
    legByToItemId[curr.id] = leg;
  }

  return {
    legs,
    legByToItemId,
    totalDistanceKm,
  };
}

function parseTimeToMinutes(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function detectDayTimeOverlaps(
  items: readonly AnalyzableItineraryItem[],
): DayTimeOverlapAnalysis {
  const active = [...items]
    .filter(isActiveSingleDayMainItem)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const missingTimeItemIds: string[] = [];
  const timed: Array<{
    item: AnalyzableItineraryItem;
    startMin: number;
    endMin: number | null;
  }> = [];

  for (const item of active) {
    const startMin = parseTimeToMinutes(item.startTime);
    if (startMin === null) {
      missingTimeItemIds.push(item.id);
      continue;
    }
    const rawEndMin = parseTimeToMinutes(item.endTime);
    const endMin =
      rawEndMin !== null && rawEndMin >= startMin ? rawEndMin : null;
    timed.push({ item, startMin, endMin });
  }

  const overlaps: DayTimeOverlap[] = [];
  const overlappingSet = new Set<string>();

  for (let i = 0; i < timed.length; i += 1) {
    for (let j = i + 1; j < timed.length; j += 1) {
      const a = timed[i]!;
      const b = timed[j]!;

      let isOverlapping = false;
      if (a.startMin === b.startMin) {
        isOverlapping = true;
      } else {
        const earlier = a.startMin < b.startMin ? a : b;
        const later = a.startMin < b.startMin ? b : a;
        if (earlier.endMin !== null && later.startMin < earlier.endMin) {
          isOverlapping = true;
        }
      }

      if (isOverlapping) {
        overlappingSet.add(a.item.id);
        overlappingSet.add(b.item.id);
        const aRange = a.item.endTime
          ? `${a.item.startTime}–${a.item.endTime}`
          : a.item.startTime;
        const bRange = b.item.endTime
          ? `${b.item.startTime}–${b.item.endTime}`
          : b.item.startTime;

        overlaps.push({
          firstItemId: a.item.id,
          secondItemId: b.item.id,
          firstTitle: a.item.title,
          secondTitle: b.item.title,
          message: `「${a.item.title}」（${aRange}）與「${b.item.title}」（${bRange}）時段重疊`,
        });
      }
    }
  }

  return {
    overlaps,
    overlappingItemIds: Array.from(overlappingSet),
    missingTimeItemIds,
  };
}
