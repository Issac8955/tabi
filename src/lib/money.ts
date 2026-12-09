export const EXCHANGE_RATE_SCALE = 1_000_000;
export const MAX_AMOUNT_MINOR = 900_000_000_000;
export const MAX_RATE_MICROS = 1_000_000_000_000;

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);

export function getCurrencyExponent(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.trim().toUpperCase()) ? 0 : 2;
}

export function parseMajorAmountToMinor(
  raw: string,
  currency: string,
): number | null {
  const minor = parseNonNegativeMajorAmountToMinor(raw, currency);
  if (minor === null || minor <= 0) {
    return null;
  }
  return minor;
}

export function parseNonNegativeMajorAmountToMinor(
  raw: string,
  currency: string,
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return null;
  }

  const exponent = getCurrencyExponent(currency);
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");

  if (fracPart.length > exponent) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(exponent, "0");
  const minorString = `${wholePart}${paddedFrac}`;
  const minor = Number(minorString);

  if (
    !Number.isSafeInteger(minor) ||
    minor < 0 ||
    minor > MAX_AMOUNT_MINOR
  ) {
    return null;
  }

  return minor;
}

export function parseExchangeRateToMicros(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(trimmed)) {
    return null;
  }

  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const microsString = `${wholePart}${fracPart.padEnd(6, "0")}`;
  const micros = Number(microsString);

  if (
    !Number.isSafeInteger(micros) ||
    micros <= 0 ||
    micros > MAX_RATE_MICROS
  ) {
    return null;
  }

  return micros;
}

export function convertToBaseMinor(
  amountMinor: number,
  sourceCurrency: string,
  baseCurrency: string,
  rateToBaseMicros: number,
): number {
  const normalizedSource = sourceCurrency.trim().toUpperCase();
  const normalizedBase = baseCurrency.trim().toUpperCase();

  if (normalizedSource === normalizedBase) {
    return amountMinor;
  }

  const sourceExp = getCurrencyExponent(normalizedSource);
  const baseExp = getCurrencyExponent(normalizedBase);

  const numerator =
    BigInt(amountMinor) *
    BigInt(rateToBaseMicros) *
    BigInt(10 ** baseExp);
  const denominator = BigInt(EXCHANGE_RATE_SCALE) * BigInt(10 ** sourceExp);

  // Half-up integer division for non-negative minor amounts
  const rounded = (numerator + denominator / 2n) / denominator;
  return Number(rounded);
}

export function formatMinorNumeric(minor: number, currency: string): string {
  const exponent = getCurrencyExponent(currency);
  const sign = minor < 0 ? "-" : "";
  const absValue = Math.abs(minor);

  if (exponent === 0) {
    return `${sign}${Math.trunc(absValue)}`;
  }

  const divisor = 10 ** exponent;
  const whole = Math.floor(absValue / divisor);
  const frac = String(absValue % divisor).padStart(exponent, "0");
  return `${sign}${whole}.${frac}`;
}

export function formatMinorAmount(minor: number, currency: string): string {
  const normalizedCurrency = currency.trim().toUpperCase();
  const exponent = getCurrencyExponent(normalizedCurrency);
  const sign = minor < 0 ? "-" : "";
  const absValue = Math.abs(minor);

  if (exponent === 0) {
    return `${sign}${normalizedCurrency} ${Math.trunc(absValue).toLocaleString("en-US")}`;
  }

  const divisor = 10 ** exponent;
  const whole = Math.floor(absValue / divisor);
  const frac = String(absValue % divisor).padStart(exponent, "0");
  return `${sign}${normalizedCurrency} ${whole.toLocaleString("en-US")}.${frac}`;
}

export function formatExchangeRateMicros(micros: number): string {
  const whole = Math.floor(micros / EXCHANGE_RATE_SCALE);
  const frac = String(micros % EXCHANGE_RATE_SCALE)
    .padStart(6, "0")
    .replace(/0+$/, "");

  return frac.length > 0 ? `${whole}.${frac}` : `${whole}`;
}

const RATE_NANOS_SCALE = 1_000_000_000;

/**
 * Converts `amountMinor` from `sourceCurrency` to `baseCurrency` using a
 * floating-point rate (`1 unit of sourceCurrency = rateToBase units of baseCurrency`).
 * Uses BigInt half-up rounding with 10^9 rate precision to avoid float drift.
 */
export function convertMinorByRate(
  amountMinor: number,
  sourceCurrency: string,
  baseCurrency: string,
  rateToBase: number,
): number {
  const normalizedSource = sourceCurrency.trim().toUpperCase();
  const normalizedBase = baseCurrency.trim().toUpperCase();

  if (normalizedSource === normalizedBase) {
    return amountMinor;
  }

  if (!Number.isFinite(rateToBase) || rateToBase <= 0 || amountMinor === 0) {
    return 0;
  }

  const sourceExp = getCurrencyExponent(normalizedSource);
  const baseExp = getCurrencyExponent(normalizedBase);
  const scaledRate = Math.max(1, Math.round(rateToBase * RATE_NANOS_SCALE));

  const isNegative = amountMinor < 0;
  const absAmount = BigInt(Math.abs(Math.trunc(amountMinor)));

  const numerator =
    absAmount * BigInt(scaledRate) * BigInt(10 ** baseExp);
  const denominator = BigInt(RATE_NANOS_SCALE) * BigInt(10 ** sourceExp);

  const rounded = (numerator + denominator / 2n) / denominator;
  const result = Number(rounded);
  return isNegative ? -result : result;
}

export function rateFloatToMicros(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    return 0;
  }
  const micros = Math.round(rate * EXCHANGE_RATE_SCALE);
  return Math.min(MAX_RATE_MICROS, Math.max(1, micros));
}

export function formatRateNumber(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) {
    return "";
  }
  const fixed = rate >= 1 ? rate.toFixed(4) : rate.toFixed(6);
  return fixed.replace(/\.?0+$/, "");
}
