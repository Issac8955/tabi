import { rateFloatToMicros } from "@/lib/money";

export type FxRateSource =
  | "base"
  | "override"
  | "locked"
  | "live"
  | "unavailable";

export interface ResolvedFxRate {
  rate: number | null;
  rateMicros: number | null;
  source: FxRateSource;
  rateUnavailable: boolean;
}

export const MAX_FX_RATE = 1_000_000;

export function isValidPositiveRate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_FX_RATE
  );
}

/**
 * Sanitizes a trip's locked_fx_rates JSONB object into a clean
 * `{ [ISO3_CURRENCY]: positiveRate }` record or null when empty.
 */
export function sanitizeLockedFxRates(
  raw: unknown,
  baseCurrency?: string,
): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const normalizedBase = baseCurrency?.trim().toUpperCase();
  const clean: Record<string, number> = {};

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const code = key.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) {
      continue;
    }
    if (normalizedBase && code === normalizedBase) {
      continue;
    }
    if (!isValidPositiveRate(value)) {
      continue;
    }
    clean[code] = value;
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

/**
 * Resolves the effective FX rate (`1 unit of currency = ? baseCurrency`)
 * strictly adhering to the 3-tier priority:
 * 1. Same as baseCurrency -> fixed 1
 * 2. Expense-level manual override (`exchange_rate_override`)
 * 3. Trip-level locked FX rate (`trips.locked_fx_rates[currency]`)
 * 4. Frankfurter live reference rate (`liveRatesToBase[currency]`)
 * 5. Fallback -> `rateUnavailable: true`
 */
export function resolveEffectiveFxRate(params: {
  currency: string;
  baseCurrency: string;
  expenseOverrideRate?: number | null;
  tripLockedRates?: Record<string, number> | null;
  liveRatesToBase?: Record<string, number> | null;
}): ResolvedFxRate {
  const currency = params.currency.trim().toUpperCase();
  const baseCurrency = params.baseCurrency.trim().toUpperCase();

  if (currency === baseCurrency) {
    return {
      rate: 1,
      rateMicros: 1_000_000,
      source: "base",
      rateUnavailable: false,
    };
  }

  if (isValidPositiveRate(params.expenseOverrideRate)) {
    return {
      rate: params.expenseOverrideRate,
      rateMicros: rateFloatToMicros(params.expenseOverrideRate),
      source: "override",
      rateUnavailable: false,
    };
  }

  const lockedRate = params.tripLockedRates?.[currency];
  if (isValidPositiveRate(lockedRate)) {
    return {
      rate: lockedRate,
      rateMicros: rateFloatToMicros(lockedRate),
      source: "locked",
      rateUnavailable: false,
    };
  }

  const liveRate = params.liveRatesToBase?.[currency];
  if (isValidPositiveRate(liveRate)) {
    return {
      rate: liveRate,
      rateMicros: rateFloatToMicros(liveRate),
      source: "live",
      rateUnavailable: false,
    };
  }

  return {
    rate: null,
    rateMicros: null,
    source: "unavailable",
    rateUnavailable: true,
  };
}

/**
 * Frankfurter `/v1/latest?base=HKD` returns `{ rates: { JPY: 20 } }` meaning
 * `1 HKD = 20 JPY`. This converts each entry to `1 FOREIGN = ? BASE`
 * (`1 JPY = 0.05 HKD`) so all tiers share the exact same direction.
 */
export function invertFrankfurterRates(
  baseCurrency: string,
  rawRates: Record<string, unknown> | undefined | null,
): Record<string, number> {
  const normalizedBase = baseCurrency.trim().toUpperCase();
  const result: Record<string, number> = {};

  if (!rawRates || typeof rawRates !== "object") {
    return result;
  }

  for (const [key, value] of Object.entries(rawRates)) {
    const code = key.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code) || code === normalizedBase) {
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    const inverted = 1 / value;
    if (Number.isFinite(inverted) && inverted > 0) {
      result[code] = inverted;
    }
  }

  return result;
}
