import { calculateTripDayCount } from "@/lib/date";
import {
  computeSpanBannersByDayId,
  type SpanBannerEntry,
} from "@/lib/itinerary-ops";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripDayRecord, TripRecord } from "@/services/trips";

export type TodayViewState =
  | {
      phase: "before";
      todayDate: string;
      currentTime: string;
      daysUntilDeparture: number;
      dayOne: TripDayRecord | null;
      dayOneItems: ItineraryItemRecord[];
      dayOnePlanBItems: ItineraryItemRecord[];
      dayOneSpanBanners: Array<SpanBannerEntry<ItineraryItemRecord>>;
    }
  | {
      phase: "during";
      todayDate: string;
      currentTime: string;
      currentDayNumber: number;
      currentDay: TripDayRecord | null;
      todayItems: ItineraryItemRecord[];
      todayPlanBItems: ItineraryItemRecord[];
      todaySpanBanners: Array<SpanBannerEntry<ItineraryItemRecord>>;
      nextUpItem: ItineraryItemRecord | null;
    }
  | {
      phase: "after";
      todayDate: string;
      currentTime: string;
      daysSinceReturn: number;
      scheduledCount: number;
      wishlistCount: number;
      days: TripDayRecord[];
      itemsByDayId: Record<string, ItineraryItemRecord[]>;
      planBByDayId: Record<string, ItineraryItemRecord[]>;
      spanBannersByDayId: Record<string, Array<SpanBannerEntry<ItineraryItemRecord>>>;
    };

export function getZonedDateAndTime(
  timeZone: string,
  now: Date = new Date(),
): { date: string; time: string } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(now);
  const map = new Map(parts.map((part) => [part.type, part.value]));

  const year = map.get("year") ?? "1970";
  const month = map.get("month") ?? "01";
  const day = map.get("day") ?? "01";
  const rawHour = map.get("hour") ?? "00";
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = map.get("minute") ?? "00";

  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
  };
}

function selectNextUpItem(
  todayItems: ItineraryItemRecord[],
  currentTime: string,
): ItineraryItemRecord | null {
  if (todayItems.length === 0) {
    return null;
  }

  const ongoing = todayItems.find(
    (item) =>
      item.startTime !== null &&
      item.endTime !== null &&
      item.startTime <= currentTime &&
      currentTime <= item.endTime,
  );
  if (ongoing) {
    return ongoing;
  }

  const upcomingTimed = todayItems.find(
    (item) => item.startTime !== null && item.startTime >= currentTime,
  );
  if (upcomingTimed) {
    return upcomingTimed;
  }

  const hasAnyTimedItem = todayItems.some((item) => item.startTime !== null);
  if (!hasAnyTimedItem) {
    return todayItems[0] ?? null;
  }

  return null;
}

export function computeTodayViewState(params: {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemRecord[];
  now?: Date;
}): TodayViewState {
  const { trip, days, items, now = new Date() } = params;
  const { date: todayDate, time: currentTime } = getZonedDateAndTime(
    trip.timezone,
    now,
  );

  const itemsByDayId: Record<string, ItineraryItemRecord[]> = {};
  const planBByDayId: Record<string, ItineraryItemRecord[]> = {};
  let scheduledCount = 0;
  let wishlistCount = 0;

  for (const item of items) {
    if (item.status === "scheduled" && item.tripDayId) {
      if (item.isPlanB) {
        const planBBucket = planBByDayId[item.tripDayId] ?? [];
        planBBucket.push(item);
        planBByDayId[item.tripDayId] = planBBucket;
      } else if (!item.spanEndDayId) {
        scheduledCount += 1;
        const bucket = itemsByDayId[item.tripDayId] ?? [];
        bucket.push(item);
        itemsByDayId[item.tripDayId] = bucket;
      } else {
        scheduledCount += 1;
      }
    } else {
      wishlistCount += 1;
    }
  }

  const spanBannerMap = computeSpanBannersByDayId(days, items);
  const spanBannersByDayId: Record<
    string,
    Array<SpanBannerEntry<ItineraryItemRecord>>
  > = {};
  for (const [dayId, list] of spanBannerMap.entries()) {
    spanBannersByDayId[dayId] = list;
  }

  if (todayDate < trip.startDate) {
    const daysUntilDeparture =
      calculateTripDayCount(todayDate, trip.startDate) - 1;
    const dayOne = days.find((day) => day.dayNumber === 1) ?? null;
    const dayOneItems = dayOne ? (itemsByDayId[dayOne.id] ?? []) : [];
    const dayOnePlanBItems = dayOne ? (planBByDayId[dayOne.id] ?? []) : [];
    const dayOneSpanBanners = dayOne
      ? (spanBannersByDayId[dayOne.id] ?? [])
      : [];

    return {
      phase: "before",
      todayDate,
      currentTime,
      daysUntilDeparture,
      dayOne,
      dayOneItems,
      dayOnePlanBItems,
      dayOneSpanBanners,
    };
  }

  if (todayDate > trip.endDate) {
    const daysSinceReturn = calculateTripDayCount(trip.endDate, todayDate) - 1;

    return {
      phase: "after",
      todayDate,
      currentTime,
      daysSinceReturn,
      scheduledCount,
      wishlistCount,
      days,
      itemsByDayId,
      planBByDayId,
      spanBannersByDayId,
    };
  }

  const currentDayNumber = calculateTripDayCount(trip.startDate, todayDate);
  const currentDay =
    days.find((day) => day.dayNumber === currentDayNumber) ?? null;
  const todayItems = currentDay ? (itemsByDayId[currentDay.id] ?? []) : [];
  const todayPlanBItems = currentDay
    ? (planBByDayId[currentDay.id] ?? [])
    : [];
  const todaySpanBanners = currentDay
    ? (spanBannersByDayId[currentDay.id] ?? [])
    : [];

  return {
    phase: "during",
    todayDate,
    currentTime,
    currentDayNumber,
    currentDay,
    todayItems,
    todayPlanBItems,
    todaySpanBanners,
    nextUpItem: selectNextUpItem(todayItems, currentTime),
  };
}
