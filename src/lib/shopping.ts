import type { ShoppingScope, ShoppingStatus } from "@/db/schema";

const TIMEZONE_DEFAULT_CURRENCY: Record<string, string> = {
  "Asia/Tokyo": "JPY",
  "Asia/Osaka": "JPY",
  "Asia/Seoul": "KRW",
  "Asia/Taipei": "TWD",
  "Asia/Hong_Kong": "HKD",
  "Asia/Bangkok": "THB",
  "Asia/Singapore": "SGD",
  "Europe/London": "GBP",
  "Europe/Paris": "EUR",
  "America/New_York": "USD",
};

export function inferDefaultShoppingCurrency(
  timezone: string,
  baseCurrency: string,
): string {
  return (
    TIMEZONE_DEFAULT_CURRENCY[timezone.trim()] ??
    baseCurrency.trim().toUpperCase()
  );
}

/**
 * Locked PR #6 Rule (Section 6.1):
 * - `scope === "personal"` is ALWAYS converted as `is_personal = true` (cannot become shared).
 * - `scope === "shared"` with a non-empty `recipientName` defaults to `is_personal = true`
 *   unless caller explicitly specifies `requestedIsPersonal: false`.
 * - `scope === "shared"` without `recipientName` defaults to `is_personal = false`
 *   unless caller explicitly specifies `requestedIsPersonal: true`.
 */
export function resolveShoppingExpenseIsPersonal(params: {
  scope: ShoppingScope;
  recipientName: string | null | undefined;
  requestedIsPersonal?: boolean;
}): boolean {
  if (params.scope === "personal") {
    return true;
  }

  if (params.requestedIsPersonal !== undefined) {
    return params.requestedIsPersonal;
  }

  return Boolean(params.recipientName && params.recipientName.trim().length > 0);
}

/**
 * Resolves the positive integer minor amount for converting a shopping item
 * into an expense: explicit override > actualMinor > budgetMinor > null.
 */
export function resolveShoppingConversionAmountMinor(params: {
  overrideAmountMinor?: number | null;
  actualMinor?: number | null;
  budgetMinor?: number | null;
}): number | null {
  const candidates = [
    params.overrideAmountMinor,
    params.actualMinor,
    params.budgetMinor,
  ];

  for (const val of candidates) {
    if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) {
      return val;
    }
  }

  return null;
}

export function buildShoppingExpenseTitleAndNote(params: {
  title: string;
  quantity: number;
  targetStore?: string | null;
  recipientName?: string | null;
  taxFreeEligible?: boolean;
  note?: string | null;
  extraNote?: string | null;
}): { title: string; notes: string | null } {
  const baseTitle = params.title.trim();
  const suffix = params.quantity > 1 ? ` ×${params.quantity}` : "";
  const fullTitle = `${baseTitle}${suffix}`.slice(0, 120);

  const parts: string[] = [];
  if (params.recipientName?.trim()) {
    parts.push(`代購對象：${params.recipientName.trim()}`);
  }
  if (params.targetStore?.trim()) {
    parts.push(`店舖：${params.targetStore.trim()}`);
  }
  if (params.taxFreeEligible) {
    parts.push("退稅適用 (Tax-Free)");
  }
  if (params.note?.trim()) {
    parts.push(params.note.trim());
  }
  if (params.extraNote?.trim()) {
    parts.push(params.extraNote.trim());
  }

  const combinedNotes =
    parts.length > 0 ? parts.join(" · ").slice(0, 1000) : null;

  return {
    title: fullTitle,
    notes: combinedNotes,
  };
}

export interface ShoppingCurrencySummary {
  currency: string;
  budgetTotalMinor: number;
  actualTotalMinor: number;
  itemCount: number;
  purchasedCount: number;
  taxFreeCount: number;
}

export function computeShoppingCurrencySummaries(
  items: Array<{
    currency: string;
    budgetMinor: number | null;
    actualMinor: number | null;
    status: ShoppingStatus;
    taxFreeEligible: boolean;
  }>,
): ShoppingCurrencySummary[] {
  const map = new Map<string, ShoppingCurrencySummary>();

  for (const item of items) {
    if (item.status === "skipped") continue;
    const currency = item.currency.trim().toUpperCase();
    const existing = map.get(currency) ?? {
      currency,
      budgetTotalMinor: 0,
      actualTotalMinor: 0,
      itemCount: 0,
      purchasedCount: 0,
      taxFreeCount: 0,
    };

    existing.itemCount += 1;
    if (item.status === "purchased") {
      existing.purchasedCount += 1;
    }
    if (item.taxFreeEligible) {
      existing.taxFreeCount += 1;
    }
    if (item.budgetMinor !== null && item.budgetMinor > 0) {
      existing.budgetTotalMinor += item.budgetMinor;
    }
    if (item.actualMinor !== null && item.actualMinor > 0) {
      existing.actualTotalMinor += item.actualMinor;
    }

    map.set(currency, existing);
  }

  return Array.from(map.values()).sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
}
