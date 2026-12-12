import { getTodayIsoInTimezone } from "@/lib/weather";

export type TripTimelineBucket = "ongoing" | "upcoming" | "archived";

export interface TripDashboardSortable {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  timezone?: string;
  archivedAt?: Date | string | null;
}

export type TripDashboardEntry<T> = T & {
  bucket: TripTimelineBucket;
  daysUntilStart: number;
};

export interface GroupedTripsResult<T> {
  availableYears: string[];
  ongoing: Array<TripDashboardEntry<T>>;
  upcoming: Array<TripDashboardEntry<T>>;
  archived: Array<TripDashboardEntry<T>>;
  totalFilteredCount: number;
}

function parseIsoDayUtcMs(isoDate: string): number {
  const parts = isoDate.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return NaN;
  }
  return Date.UTC(year, month - 1, day);
}

export function diffIsoDays(fromIso: string, toIso: string): number {
  const fromMs = parseIsoDayUtcMs(fromIso);
  const toMs = parseIsoDayUtcMs(toIso);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return 0;
  }
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function classifyTripTimeline(
  trip: Pick<
    TripDashboardSortable,
    "startDate" | "endDate" | "timezone" | "archivedAt"
  >,
  now: Date = new Date(),
): { bucket: TripTimelineBucket; daysUntilStart: number } {
  const todayIso = getTodayIsoInTimezone(trip.timezone || "UTC", now);
  const daysUntilStart = diffIsoDays(todayIso, trip.startDate);

  if (trip.archivedAt !== undefined && trip.archivedAt !== null) {
    return { bucket: "archived", daysUntilStart };
  }

  if (todayIso >= trip.startDate && todayIso <= trip.endDate) {
    return { bucket: "ongoing", daysUntilStart: 0 };
  }

  if (todayIso < trip.startDate) {
    return { bucket: "upcoming", daysUntilStart };
  }

  return { bucket: "archived", daysUntilStart };
}

export function extractTripYears<
  T extends Pick<TripDashboardSortable, "startDate" | "endDate">,
>(trips: readonly T[]): string[] {
  const years = new Set<string>();
  for (const trip of trips) {
    const startYear = trip.startDate.slice(0, 4);
    const endYear = trip.endDate.slice(0, 4);
    if (/^\d{4}$/.test(startYear)) {
      years.add(startYear);
    }
    if (/^\d{4}$/.test(endYear)) {
      years.add(endYear);
    }
  }
  return Array.from(years).sort((a, b) => b.localeCompare(a));
}

export function groupAndFilterTrips<T extends TripDashboardSortable>(
  trips: readonly T[],
  options?: {
    year?: string | null;
    query?: string;
    now?: Date;
  },
): GroupedTripsResult<T> {
  const now = options?.now ?? new Date();
  const availableYears = extractTripYears(trips);
  const selectedYear =
    options?.year && options.year !== "all" && /^\d{4}$/.test(options.year)
      ? options.year
      : null;
  const normalizedQuery = options?.query?.trim().toLowerCase() ?? "";

  const ongoing: Array<TripDashboardEntry<T>> = [];
  const upcoming: Array<TripDashboardEntry<T>> = [];
  const archived: Array<TripDashboardEntry<T>> = [];

  for (const trip of trips) {
    if (
      selectedYear &&
      !trip.startDate.startsWith(selectedYear) &&
      !trip.endDate.startsWith(selectedYear)
    ) {
      continue;
    }

    if (
      normalizedQuery.length > 0 &&
      !trip.title.toLowerCase().includes(normalizedQuery) &&
      !trip.destination.toLowerCase().includes(normalizedQuery)
    ) {
      continue;
    }

    const timeline = classifyTripTimeline(trip, now);
    const entry: TripDashboardEntry<T> = {
      ...trip,
      bucket: timeline.bucket,
      daysUntilStart: timeline.daysUntilStart,
    };

    if (timeline.bucket === "ongoing") {
      ongoing.push(entry);
    } else if (timeline.bucket === "upcoming") {
      upcoming.push(entry);
    } else {
      archived.push(entry);
    }
  }

  ongoing.sort((a, b) => a.startDate.localeCompare(b.startDate));
  upcoming.sort((a, b) => a.startDate.localeCompare(b.startDate));
  archived.sort((a, b) => {
    const endCmp = b.endDate.localeCompare(a.endDate);
    return endCmp !== 0 ? endCmp : b.startDate.localeCompare(a.startDate);
  });

  return {
    availableYears,
    ongoing,
    upcoming,
    archived,
    totalFilteredCount: ongoing.length + upcoming.length + archived.length,
  };
}
