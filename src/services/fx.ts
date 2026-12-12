import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tripExchangeRates, trips } from "@/db/schema";
import { invertFrankfurterRates, sanitizeLockedFxRates } from "@/lib/fx";
import { EXCHANGE_RATE_SCALE } from "@/lib/money";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

const FX_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const FRANKFURTER_TIMEOUT_MS = 4000;

export interface FrankfurterRateSnapshot {
  base: string;
  date: string;
  ratesToBase: Record<string, number>;
}

export interface FxCacheStore {
  get(key: string): FrankfurterRateSnapshot | null;
  set(key: string, value: FrankfurterRateSnapshot, ttlMs: number): void;
  clear(): void;
}

interface FxCacheEntry {
  value: FrankfurterRateSnapshot;
  expiresAt: number;
}

export function createInMemoryFxCache(maxEntries: number = 100): FxCacheStore {
  const store = new Map<string, FxCacheEntry>();

  return {
    get(key: string): FrankfurterRateSnapshot | null {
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
    set(key: string, value: FrankfurterRateSnapshot, ttlMs: number): void {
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

const globalForFx = globalThis as typeof globalThis & {
  __tabiFxCache?: FxCacheStore;
};

export function getDefaultFxCache(): FxCacheStore {
  if (!globalForFx.__tabiFxCache) {
    globalForFx.__tabiFxCache = createInMemoryFxCache(100);
  }
  return globalForFx.__tabiFxCache;
}

export interface FxServiceDeps {
  fetchFn?: typeof fetch;
  cache?: FxCacheStore;
  timeoutMs?: number;
  forceRefresh?: boolean;
}

interface FrankfurterRawResponse {
  base?: string;
  date?: string;
  rates?: Record<string, unknown>;
}

/**
 * Fetches latest reference FX rates from Frankfurter API (`base` = trip base currency)
 * and inverts them so `ratesToBase[FOREIGN]` means `1 FOREIGN = ? BASE`.
 * Uses 4h in-memory TTL cache and silently returns `null` on failure or timeout.
 */
export async function fetchFrankfurterRates(
  baseCurrency: string,
  deps?: FxServiceDeps,
): Promise<FrankfurterRateSnapshot | null> {
  const normalizedBase = baseCurrency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalizedBase)) {
    return null;
  }

  const cache = deps?.cache ?? getDefaultFxCache();
  const cacheKey = `fx:${normalizedBase}`;
  const cached = deps?.forceRefresh ? null : cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (!deps?.fetchFn && process.env.TABI_DISABLE_EXTERNAL_FX === "1") {
    return null;
  }

  const fetchImpl = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? FRANKFURTER_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(normalizedBase)}`;
    const response = await fetchImpl(url, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as FrankfurterRawResponse;
    if (!payload || typeof payload !== "object" || !payload.rates) {
      return null;
    }

    const ratesToBase = invertFrankfurterRates(normalizedBase, payload.rates);
    const snapshot: FrankfurterRateSnapshot = {
      base: normalizedBase,
      date:
        typeof payload.date === "string" && payload.date.length >= 10
          ? payload.date
          : new Date().toISOString().slice(0, 10),
      ratesToBase,
    };

    cache.set(cacheKey, snapshot, FX_CACHE_TTL_MS);
    return snapshot;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function mergeTripLockedRates(
  tripLockedFxRates: Record<string, number> | null | undefined,
  legacyRates: Array<{ currency: string; rateToBaseMicros: number }>,
  baseCurrency: string,
): Record<string, number> {
  const normalizedBase = baseCurrency.trim().toUpperCase();
  const merged: Record<string, number> = {};

  for (const row of legacyRates) {
    const code = row.currency.trim().toUpperCase();
    if (
      /^[A-Z]{3}$/.test(code) &&
      code !== normalizedBase &&
      row.rateToBaseMicros > 0
    ) {
      merged[code] = row.rateToBaseMicros / EXCHANGE_RATE_SCALE;
    }
  }

  const sanitizedTripRates = sanitizeLockedFxRates(
    tripLockedFxRates,
    normalizedBase,
  );
  if (sanitizedTripRates) {
    for (const [code, rate] of Object.entries(sanitizedTripRates)) {
      merged[code] = rate;
    }
  }

  return merged;
}

export interface TripFxRatesResponse {
  baseCurrency: string;
  lockedRates: Record<string, number>;
  liveRatesToBase: Record<string, number> | null;
  liveDate: string | null;
  liveUnavailable: boolean;
}

export async function getTripFxRates(
  userId: string,
  tripId: string,
  deps?: FxServiceDeps,
): Promise<TripFxRatesResponse> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const [[trip], legacyRates] = await Promise.all([
    db
      .select({
        baseCurrency: trips.baseCurrency,
        lockedFxRates: trips.lockedFxRates,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1),
    db
      .select({
        currency: tripExchangeRates.currency,
        rateToBaseMicros: tripExchangeRates.rateToBaseMicros,
      })
      .from(tripExchangeRates)
      .where(eq(tripExchangeRates.tripId, tripId))
      .orderBy(asc(tripExchangeRates.currency)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const lockedRates = mergeTripLockedRates(
    trip.lockedFxRates,
    legacyRates,
    trip.baseCurrency,
  );
  const live = await fetchFrankfurterRates(trip.baseCurrency, deps);

  return {
    baseCurrency: trip.baseCurrency,
    lockedRates,
    liveRatesToBase: live?.ratesToBase ?? null,
    liveDate: live?.date ?? null,
    liveUnavailable: live === null,
  };
}
