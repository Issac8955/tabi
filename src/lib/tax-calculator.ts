import { convertMinorByRate, getCurrencyExponent } from "@/lib/money";

export type TaxFreePreset = "none" | "jp_10" | "kr_7" | "custom";

export interface TaxFreeCalculationInput {
  grossAmountMinor: number;
  currency: string;
  baseCurrency: string;
  fxRate: number | null;
  preset: TaxFreePreset;
  customTaxPercent?: number;
}

export interface TaxFreeCalculationResult {
  preset: TaxFreePreset;
  grossAmountMinor: number;
  thresholdMinor: number;
  meetsThreshold: boolean;
  taxPercent: number;
  taxSavedMinor: number;
  netForeignMinor: number;
  grossBaseMinor: number | null;
  convertedBaseMinor: number | null;
}

/**
 * Pure calculator for FX + regional tax-free deduction presets:
 * - `none`: 0%
 * - `jp_10`: Japan 10% tax-included exemption when >= JPY 5,000 (`gross / 1.1`)
 * - `kr_7`: South Korea ~7% refund estimate when >= KRW 15,000
 * - `custom`: 0%–30% tax deduction
 */
export function computeTaxFreeConversion(
  input: TaxFreeCalculationInput,
): TaxFreeCalculationResult {
  const normalizedCurrency = input.currency.trim().toUpperCase();
  const normalizedBase = input.baseCurrency.trim().toUpperCase();
  const gross = Math.max(0, Math.round(input.grossAmountMinor));
  const expScale = 10 ** getCurrencyExponent(normalizedCurrency);

  let thresholdMinor = 0;
  let taxPercent = 0;
  let meetsThreshold = true;
  let netForeignMinor = gross;

  if (input.preset === "jp_10") {
    thresholdMinor = normalizedCurrency === "JPY" ? 5000 : 5000 * expScale;
    taxPercent = 10;
    meetsThreshold = gross >= thresholdMinor;
    if (gross > 0 && meetsThreshold) {
      netForeignMinor = Math.round(gross / 1.1);
    }
  } else if (input.preset === "kr_7") {
    thresholdMinor = normalizedCurrency === "KRW" ? 15000 : 15000 * expScale;
    taxPercent = 7;
    meetsThreshold = gross >= thresholdMinor;
    if (gross > 0 && meetsThreshold) {
      netForeignMinor = Math.round(gross * 0.93);
    }
  } else if (input.preset === "custom") {
    const rawPct = input.customTaxPercent ?? 0;
    const clampedPct = Number.isFinite(rawPct)
      ? Math.max(0, Math.min(30, rawPct))
      : 0;
    taxPercent = clampedPct;
    meetsThreshold = gross > 0;
    if (gross > 0 && clampedPct > 0) {
      netForeignMinor = Math.round(gross * (1 - clampedPct / 100));
    }
  }

  const taxSavedMinor = Math.max(0, gross - netForeignMinor);

  const hasValidRate =
    normalizedCurrency === normalizedBase ||
    (input.fxRate !== null && Number.isFinite(input.fxRate) && input.fxRate > 0);
  const effectiveRate = normalizedCurrency === normalizedBase ? 1 : (input.fxRate ?? 0);

  const grossBaseMinor =
    hasValidRate && gross > 0
      ? convertMinorByRate(gross, normalizedCurrency, normalizedBase, effectiveRate)
      : gross === 0 && hasValidRate
        ? 0
        : null;

  const convertedBaseMinor =
    hasValidRate && netForeignMinor > 0
      ? convertMinorByRate(
          netForeignMinor,
          normalizedCurrency,
          normalizedBase,
          effectiveRate,
        )
      : netForeignMinor === 0 && hasValidRate
        ? 0
        : null;

  return {
    preset: input.preset,
    grossAmountMinor: gross,
    thresholdMinor,
    meetsThreshold,
    taxPercent,
    taxSavedMinor,
    netForeignMinor,
    grossBaseMinor,
    convertedBaseMinor,
  };
}
