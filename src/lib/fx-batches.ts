import { EXCHANGE_RATE_SCALE, getCurrencyExponent } from "@/lib/money";

export interface FxBatchLike {
  baseCurrency: string;
  targetCurrency: string;
  baseAmountMinor: number;
  targetAmountMinor: number;
}

export interface FxBatchPairSummary {
  baseCurrency: string;
  targetCurrency: string;
  batchCount: number;
  totalBaseAmountMinor: number;
  totalTargetAmountMinor: number;
  /** Effective exchange rate: 1 targetCurrency = weightedRate baseCurrency */
  weightedRate: number;
  weightedRateMicros: number;
}

const RATE_NANOS_SCALE = 1_000_000_000n;

/**
 * Computes `1 targetCurrency = ? baseCurrency` using exact BigInt integer arithmetic
 * to avoid floating-point drift across zero-decimal (JPY/KRW) and two-decimal (HKD/USD) pairs.
 */
export function computeWeightedRateFromTotals(params: {
  baseCurrency: string;
  targetCurrency: string;
  totalBaseAmountMinor: number;
  totalTargetAmountMinor: number;
}): { weightedRate: number; weightedRateMicros: number } {
  const baseExp = getCurrencyExponent(params.baseCurrency);
  const targetExp = getCurrencyExponent(params.targetCurrency);

  const sumBase = BigInt(Math.max(0, Math.trunc(params.totalBaseAmountMinor)));
  const sumTarget = BigInt(
    Math.max(1, Math.trunc(params.totalTargetAmountMinor)),
  );

  // targetMajor = sumTarget / 10^targetExp; baseMajor = sumBase / 10^baseExp
  // rate (baseMajor / targetMajor) = (sumBase * 10^targetExp) / (sumTarget * 10^baseExp)
  const numerator = sumBase * BigInt(10 ** targetExp) * RATE_NANOS_SCALE;
  const denominator = sumTarget * BigInt(10 ** baseExp);
  const rateNanos = (numerator + denominator / 2n) / denominator;

  const weightedRate = Number(rateNanos) / Number(RATE_NANOS_SCALE);
  const microsBig =
    (sumBase * BigInt(10 ** targetExp) * BigInt(EXCHANGE_RATE_SCALE) +
      denominator / 2n) /
    denominator;

  return {
    weightedRate,
    weightedRateMicros: Math.max(1, Number(microsBig)),
  };
}

export function computeBatchRate(batch: FxBatchLike): number {
  return computeWeightedRateFromTotals({
    baseCurrency: batch.baseCurrency,
    targetCurrency: batch.targetCurrency,
    totalBaseAmountMinor: batch.baseAmountMinor,
    totalTargetAmountMinor: batch.targetAmountMinor,
  }).weightedRate;
}

/**
 * Aggregates personal FX exchange batches into per-currency-pair summaries,
 * strictly returning weighted-average real exchange rates (`1 target = X base`).
 */
export function computeWeightedAverageFxByPair(
  batches: readonly FxBatchLike[],
): FxBatchPairSummary[] {
  const grouped = new Map<
    string,
    {
      baseCurrency: string;
      targetCurrency: string;
      batchCount: number;
      totalBaseAmountMinor: number;
      totalTargetAmountMinor: number;
    }
  >();

  for (const batch of batches) {
    if (batch.baseAmountMinor <= 0 || batch.targetAmountMinor <= 0) {
      continue;
    }
    const baseCurrency = batch.baseCurrency.trim().toUpperCase();
    const targetCurrency = batch.targetCurrency.trim().toUpperCase();
    if (!baseCurrency || !targetCurrency || baseCurrency === targetCurrency) {
      continue;
    }

    const key = `${baseCurrency}:${targetCurrency}`;
    const existing = grouped.get(key) ?? {
      baseCurrency,
      targetCurrency,
      batchCount: 0,
      totalBaseAmountMinor: 0,
      totalTargetAmountMinor: 0,
    };

    existing.batchCount += 1;
    existing.totalBaseAmountMinor += Math.trunc(batch.baseAmountMinor);
    existing.totalTargetAmountMinor += Math.trunc(batch.targetAmountMinor);
    grouped.set(key, existing);
  }

  return Array.from(grouped.values())
    .map((entry) => {
      const { weightedRate, weightedRateMicros } =
        computeWeightedRateFromTotals({
          baseCurrency: entry.baseCurrency,
          targetCurrency: entry.targetCurrency,
          totalBaseAmountMinor: entry.totalBaseAmountMinor,
          totalTargetAmountMinor: entry.totalTargetAmountMinor,
        });

      return {
        ...entry,
        weightedRate,
        weightedRateMicros,
      };
    })
    .sort((a, b) =>
      a.targetCurrency.localeCompare(b.targetCurrency) ||
      a.baseCurrency.localeCompare(b.baseCurrency),
    );
}
