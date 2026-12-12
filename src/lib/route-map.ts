import type { BookingStatus } from "@/db/schema";
import type { ItineraryCategory } from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import { isValidCoordinates } from "@/lib/maps";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { PublicSharedDay, PublicSharedItem } from "@/services/public-share";
import type { TripDayRecord } from "@/services/trips";

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_TILE_REFERRER_POLICY = "strict-origin" as const;

export const DAY_ROUTE_COLORS = [
  "#2B4C7E",
  "#C84B31",
  "#2D6A4F",
  "#C97B2A",
  "#4A5D73",
  "#7B4B6A",
  "#5C574F",
] as const;

export const DEFAULT_MAP_CENTER = {
  lat: 35.6762,
  lng: 139.6503,
  zoom: 11,
} as const;

const TIMEZONE_CENTERS: Record<string, { lat: number; lng: number }> = {
  "Asia/Tokyo": { lat: 35.6762, lng: 139.6503 },
  "Asia/Hong_Kong": { lat: 22.3193, lng: 114.1694 },
  "Asia/Taipei": { lat: 25.033, lng: 121.5654 },
  "Asia/Seoul": { lat: 37.5665, lng: 126.978 },
  "Asia/Bangkok": { lat: 13.7563, lng: 100.5018 },
  "Asia/Singapore": { lat: 1.3521, lng: 103.8198 },
  "Europe/London": { lat: 51.5072, lng: -0.1276 },
  "Europe/Paris": { lat: 48.8566, lng: 2.3522 },
  "America/New_York": { lat: 40.7128, lng: -74.006 },
};

export function getInitialCenterForTimezone(timezone: string): {
  lat: number;
  lng: number;
  zoom: number;
} {
  const matched = TIMEZONE_CENTERS[timezone];
  if (!matched) {
    return DEFAULT_MAP_CENTER;
  }
  return {
    lat: matched.lat,
    lng: matched.lng,
    zoom: 11,
  };
}

export function getInitialCenterForTrip(trip: {
  centerLat?: number | null;
  centerLng?: number | null;
  timezone: string;
}): {
  lat: number;
  lng: number;
  zoom: number;
} {
  if (isValidCoordinates(trip.centerLat, trip.centerLng)) {
    return {
      lat: trip.centerLat!,
      lng: trip.centerLng!,
      zoom: 12,
    };
  }
  return getInitialCenterForTimezone(trip.timezone);
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  if (lat1 === lat2 && lng1 === lng2) {
    return 0;
  }

  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

export function formatDistanceKm(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function sortItemsByDistanceFromCoords<
  T extends { lat?: number | null; lng?: number | null },
>(
  items: readonly T[],
  userCoords: { lat: number; lng: number } | null | undefined,
): Array<{ item: T; distanceKm: number | null }> {
  if (!userCoords || !isValidCoordinates(userCoords.lat, userCoords.lng)) {
    return items.map((item) => ({ item, distanceKm: null }));
  }

  return items
    .map((item, idx) => {
      const distanceKm = isValidCoordinates(item.lat, item.lng)
        ? haversineDistanceKm(
            userCoords.lat,
            userCoords.lng,
            item.lat as number,
            item.lng as number,
          )
        : null;
      return { item, distanceKm, idx };
    })
    .sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null) {
        if (a.distanceKm !== b.distanceKm) {
          return a.distanceKm - b.distanceKm;
        }
        return a.idx - b.idx;
      }
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return a.idx - b.idx;
    })
    .map(({ item, distanceKm }) => ({ item, distanceKm }));
}

export interface MapRouteItem {
  id: string;
  title: string;
  category: ItineraryCategory;
  bookingStatus: BookingStatus;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  address: string | null;
  localName: string | null;
  localAddress: string | null;
  localPhone: string | null;
  mapUrl: string | null;
  lat: number | null;
  lng: number | null;
  sortOrder: number;
}

export interface PinnedRouteStop<T extends MapRouteItem = ItineraryItemWithVotes> {
  item: T;
  lat: number;
  lng: number;
  stopNumber: number;
  dayNumber: number;
  dayColor: string;
  distanceFromPrevKm: number | null;
}

export interface DayRoute<T extends MapRouteItem = ItineraryItemWithVotes> {
  day: TripDayRecord;
  calendarDate: string;
  color: string;
  pinnedStops: PinnedRouteStop<T>[];
  unpinnedItems: T[];
  polylinePoints: Array<[number, number]>;
  totalDistanceKm: number;
}

export interface RouteViewSummary<T extends MapRouteItem = ItineraryItemWithVotes> {
  visibleRoutes: DayRoute<T>[];
  totalPinnedCount: number;
  totalUnpinnedCount: number;
  totalDistanceKm: number;
  boundsPoints: Array<[number, number]>;
}

export function buildDayRoutes(
  days: TripDayRecord[],
  items: ItineraryItemWithVotes[],
  tripStartDate: string,
): DayRoute[] {
  const scheduledByDayId = new Map<string, ItineraryItemWithVotes[]>();
  for (const day of days) {
    scheduledByDayId.set(day.id, []);
  }

  for (const item of items) {
    if (item.status === "scheduled" && item.tripDayId && !item.isPlanB) {
      const list = scheduledByDayId.get(item.tripDayId);
      if (list) {
        list.push(item);
      }
    }
  }

  return days.map((day, dayIndex) => {
    const color =
      DAY_ROUTE_COLORS[dayIndex % DAY_ROUTE_COLORS.length] ?? "#2B4C7E";
    const calendarDate = addDaysToIsoDate(tripStartDate, day.dayNumber - 1);
    const dayItems = [...(scheduledByDayId.get(day.id) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );

    const pinnedStops: PinnedRouteStop[] = [];
    const unpinnedItems: ItineraryItemWithVotes[] = [];
    const polylinePoints: Array<[number, number]> = [];
    let totalDistanceKm = 0;

    for (const item of dayItems) {
      if (isValidCoordinates(item.lat, item.lng)) {
        const lat = item.lat!;
        const lng = item.lng!;
        const prevStop = pinnedStops[pinnedStops.length - 1];
        const distanceFromPrevKm = prevStop
          ? haversineDistanceKm(prevStop.lat, prevStop.lng, lat, lng)
          : null;

        if (distanceFromPrevKm !== null) {
          totalDistanceKm += distanceFromPrevKm;
        }

        pinnedStops.push({
          item,
          lat,
          lng,
          stopNumber: pinnedStops.length + 1,
          dayNumber: day.dayNumber,
          dayColor: color,
          distanceFromPrevKm,
        });
        polylinePoints.push([lat, lng]);
      } else {
        unpinnedItems.push(item);
      }
    }

    return {
      day,
      calendarDate,
      color,
      pinnedStops,
      unpinnedItems,
      polylinePoints,
      totalDistanceKm,
    };
  });
}

export function filterRouteView<T extends MapRouteItem = ItineraryItemWithVotes>(
  routes: DayRoute<T>[],
  selectedDayId: string | "all",
): RouteViewSummary<T> {
  const visibleRoutes =
    selectedDayId === "all"
      ? routes
      : routes.filter((route) => route.day.id === selectedDayId);

  return summarizeVisibleRoutes(visibleRoutes);
}

export function filterRouteViewByDayIds<
  T extends MapRouteItem = ItineraryItemWithVotes,
>(
  routes: DayRoute<T>[],
  visibleDayIds: ReadonlySet<string>,
): RouteViewSummary<T> {
  const visibleRoutes = routes.filter((route) =>
    visibleDayIds.has(route.day.id),
  );
  return summarizeVisibleRoutes(visibleRoutes);
}

function summarizeVisibleRoutes<T extends MapRouteItem>(
  visibleRoutes: DayRoute<T>[],
): RouteViewSummary<T> {
  let totalPinnedCount = 0;
  let totalUnpinnedCount = 0;
  let totalDistanceKm = 0;
  const boundsPoints: Array<[number, number]> = [];

  for (const route of visibleRoutes) {
    totalPinnedCount += route.pinnedStops.length;
    totalUnpinnedCount += route.unpinnedItems.length;
    totalDistanceKm += route.totalDistanceKm;
    for (const point of route.polylinePoints) {
      boundsPoints.push(point);
    }
  }

  return {
    visibleRoutes,
    totalPinnedCount,
    totalUnpinnedCount,
    totalDistanceKm,
    boundsPoints,
  };
}

export type PublicMapRouteItem = PublicSharedItem & { id: string };

export function buildPublicDayRoutes(
  days: PublicSharedDay[],
  items: PublicSharedItem[],
): DayRoute<PublicMapRouteItem>[] {
  const now = new Date(0);
  const byDayNumber = new Map<number, PublicMapRouteItem[]>();
  for (const day of days) {
    byDayNumber.set(day.dayNumber, []);
  }

  items.forEach((item, index) => {
    if (!item.isPlanB && !item.spanEndDayNumber) {
      const list = byDayNumber.get(item.dayNumber);
      if (list) {
        list.push({
          ...item,
          id: `share-${item.dayNumber}-${item.sortOrder}-${index}`,
        });
      }
    }
  });

  return days.map((day, dayIndex) => {
    const color =
      DAY_ROUTE_COLORS[dayIndex % DAY_ROUTE_COLORS.length] ?? "#2B4C7E";
    const dayItems = [...(byDayNumber.get(day.dayNumber) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );

    const pinnedStops: PinnedRouteStop<PublicMapRouteItem>[] = [];
    const unpinnedItems: PublicMapRouteItem[] = [];
    const polylinePoints: Array<[number, number]> = [];
    let totalDistanceKm = 0;

    for (const item of dayItems) {
      if (isValidCoordinates(item.lat, item.lng)) {
        const lat = item.lat!;
        const lng = item.lng!;
        const prevStop = pinnedStops[pinnedStops.length - 1];
        const distanceFromPrevKm = prevStop
          ? haversineDistanceKm(prevStop.lat, prevStop.lng, lat, lng)
          : null;

        if (distanceFromPrevKm !== null) {
          totalDistanceKm += distanceFromPrevKm;
        }

        pinnedStops.push({
          item,
          lat,
          lng,
          stopNumber: pinnedStops.length + 1,
          dayNumber: day.dayNumber,
          dayColor: color,
          distanceFromPrevKm,
        });
        polylinePoints.push([lat, lng]);
      } else {
        unpinnedItems.push(item);
      }
    }

    return {
      day: {
        id: `share-day-${day.dayNumber}`,
        tripId: "public-share",
        dayNumber: day.dayNumber,
        title: day.title,
        notes: null,
        createdAt: now,
        updatedAt: now,
      },
      calendarDate: `DAY ${String(day.dayNumber).padStart(2, "0")}`,
      color,
      pinnedStops,
      unpinnedItems,
      polylinePoints,
      totalDistanceKm,
    };
  });
}
