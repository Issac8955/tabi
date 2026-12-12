import type { ExpenseSplitMode } from "@/db/schema";
import type { ItineraryCategory } from "@/lib/constants";
import { calculateTripDayCount } from "@/lib/date";
import {
  resolveEffectiveFxRate,
  type FxRateSource,
} from "@/lib/fx";
import { convertMinorByRate } from "@/lib/money";
import { getZonedDateAndTime } from "@/lib/today-view";

export interface MemberBalance {
  userId: string;
  userName: string;
  paidMinor: number;
  shareMinor: number;
  netMinor: number;
}

export interface SettlementTransfer {
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  amountMinor: number;
}

export interface TripSettlement {
  balances: MemberBalance[];
  transfers: SettlementTransfer[];
}

export interface CurrencyMemberBalance {
  userId: string;
  userName: string;
  paidMinor: number;
  shareMinor: number;
  kittyContributionNetMinor: number;
  expenseNetMinor: number;
  settledOutMinor: number;
  settledInMinor: number;
  netMinor: number;
  isOverSettled: boolean;
}

export interface CurrencySettlementTransfer extends SettlementTransfer {
  currency: string;
  referenceBaseMinor: number | null;
  referenceRate: number | null;
  referenceRateSource: FxRateSource;
  rateUnavailable: boolean;
}

export interface CurrencySettlementGroup {
  currency: string;
  totalMinor: number;
  settledTotalMinor: number;
  balances: CurrencyMemberBalance[];
  transfers: CurrencySettlementTransfer[];
  isOverSettled: boolean;
  referenceBaseMinor: number | null;
  referenceRate: number | null;
  referenceRateSource: FxRateSource;
  rateUnavailable: boolean;
}

export interface CategorySpendingPoint {
  category: ItineraryCategory;
  groupBaseMinor: number;
  personalBaseMinor: number;
  totalBaseMinor: number;
  count: number;
  groupPercent: number;
}

export interface DailySpendingPoint {
  date: string;
  groupBaseMinor: number;
  personalBaseMinor: number;
  totalBaseMinor: number;
  count: number;
}

export interface GroupCategorySpendingPoint {
  category: ItineraryCategory;
  groupBaseMinor: number;
  count: number;
  groupPercent: number;
}

export interface GroupDailySpendingPoint {
  date: string;
  groupBaseMinor: number;
  count: number;
}

export interface TripFinanceAnalytics {
  baseCurrency: string;
  budgetLimitMinor: number | null;
  groupTotalBaseMinor: number;
  mySharedPortionBaseMinor: number;
  myPersonalPortionBaseMinor: number;
  myTotalBaseMinor: number;
  budgetRemainingMinor: number | null;
  budgetUsagePercent: number | null;
  isOverBudget: boolean;
  groupExpenseCount: number;
  personalExpenseCount: number;
  groupRateUnavailableCount: number;
  myRateUnavailableCount: number;
  unconvertedCurrencies: string[];
  byCategory: CategorySpendingPoint[];
  byDate: DailySpendingPoint[];
  groupByCategory: GroupCategorySpendingPoint[];
  groupByDate: GroupDailySpendingPoint[];
  totalTripDays: number;
  elapsedTripDays: number;
  remainingTripDays: number;
  dailyPlannedBudgetMinor: number | null;
  remainingDailyBudgetMinor: number | null;
  dailyAverageSpentMinor: number;
  kittyGroupBaseMinor: number;
  regularGroupBaseMinor: number;
  kittySharePercent: number;
}

export function allocateEqualSplitMinor(
  totalMinor: number,
  count: number,
): number[] {
  if (count <= 0) {
    return [];
  }

  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor % count;
  return Array.from({ length: count }, (_, index) =>
    index < remainder ? base + 1 : base,
  );
}

/**
 * Allocates `totalBaseMinor` across items proportionally to `shareMinors`
 * using Hamilton's largest-remainder method with BigInt precision so the sum
 * strictly equals `totalBaseMinor`.
 */
export function allocateBaseSplitsMinor(
  shareMinors: number[],
  totalBaseMinor: number,
): number[] {
  if (shareMinors.length === 0) {
    return [];
  }

  const totalShare = shareMinors.reduce((sum, val) => sum + BigInt(val), 0n);
  if (totalShare <= 0n || totalBaseMinor === 0) {
    return shareMinors.map(() => 0);
  }

  const totalBaseBig = BigInt(totalBaseMinor);
  const entries = shareMinors.map((share, index) => {
    const product = BigInt(share) * totalBaseBig;
    const quotient = Number(product / totalShare);
    const remainder = product % totalShare;
    return { index, quotient, remainder };
  });

  const assignedSum = entries.reduce((sum, e) => sum + e.quotient, 0);
  let remaining = totalBaseMinor - assignedSum;

  const sortedByRemainder = [...entries].sort((a, b) => {
    if (a.remainder > b.remainder) return -1;
    if (a.remainder < b.remainder) return 1;
    return a.index - b.index;
  });

  const result = entries.map((e) => e.quotient);
  for (let i = 0; i < sortedByRemainder.length && remaining > 0; i += 1) {
    const target = sortedByRemainder[i]!;
    result[target.index] = (result[target.index] ?? 0) + 1;
    remaining -= 1;
  }

  return result;
}

export function computeTripSettlement(params: {
  members: Array<{ userId: string; userName: string }>;
  expenses: Array<{
    paidByUserId: string;
    baseAmountMinor: number;
    splits: Array<{ userId: string; baseShareMinor: number }>;
  }>;
  extraUserNames?: Record<string, string>;
}): TripSettlement {
  const balanceMap = new Map<string, MemberBalance>();

  function ensureUser(userId: string): MemberBalance {
    const existing = balanceMap.get(userId);
    if (existing) {
      return existing;
    }
    const created: MemberBalance = {
      userId,
      userName: params.extraUserNames?.[userId] ?? "已退出成員",
      paidMinor: 0,
      shareMinor: 0,
      netMinor: 0,
    };
    balanceMap.set(userId, created);
    return created;
  }

  for (const member of params.members) {
    balanceMap.set(member.userId, {
      userId: member.userId,
      userName: member.userName,
      paidMinor: 0,
      shareMinor: 0,
      netMinor: 0,
    });
  }

  for (const expense of params.expenses) {
    const payer = ensureUser(expense.paidByUserId);
    payer.paidMinor += expense.baseAmountMinor;

    for (const split of expense.splits) {
      const participant = ensureUser(split.userId);
      participant.shareMinor += split.baseShareMinor;
    }
  }

  const balances = Array.from(balanceMap.values()).map((entry) => ({
    ...entry,
    netMinor: entry.paidMinor - entry.shareMinor,
  }));

  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: b.netMinor,
    }));

  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: -b.netMinor,
    }));

  const transfers: SettlementTransfer[] = [];

  // Phase 1: Exact-pair matching to reduce unnecessary multi-hop transfers
  for (const debtor of debtors) {
    if (debtor.amount <= 0) continue;
    const exactCreditor = creditors.find(
      (c) => c.amount > 0 && c.amount === debtor.amount,
    );
    if (exactCreditor) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: exactCreditor.userId,
        toUserName: exactCreditor.userName,
        amountMinor: debtor.amount,
      });
      debtor.amount = 0;
      exactCreditor.amount = 0;
    }
  }

  // Phase 2: Greedy largest-debtor to largest-creditor settlement
  const remainingDebtors = debtors
    .filter((d) => d.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  const remainingCreditors = creditors
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < remainingDebtors.length && cIdx < remainingCreditors.length) {
    const debtor = remainingDebtors[dIdx]!;
    const creditor = remainingCreditors[cIdx]!;
    const transferAmount = Math.min(debtor.amount, creditor.amount);

    if (transferAmount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: creditor.userId,
        toUserName: creditor.userName,
        amountMinor: transferAmount,
      });
      debtor.amount -= transferAmount;
      creditor.amount -= transferAmount;
    }

    if (debtor.amount === 0) {
      dIdx += 1;
    }
    if (creditor.amount === 0) {
      cIdx += 1;
    }
  }

  return { balances, transfers };
}

/**
 * Allocates `totalMinor` across participants according to positive ratio weights
 * (e.g. `[2, 1, 1]`), distributing any remainder deterministically (+1 each to
 * the first `R` entries) so `sum(result) === totalMinor`.
 */
export function allocateRatioSplitMinor(
  totalMinor: number,
  weights: number[],
): number[] {
  if (weights.length === 0) {
    return [];
  }
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
    throw new Error("Total minor amount must be a non-negative integer");
  }

  const scaledWeights = weights.map((w) => {
    if (typeof w !== "number" || !Number.isFinite(w) || w <= 0) {
      throw new Error("All split ratio weights must be positive numbers");
    }
    return BigInt(Math.max(1, Math.round(w * 1_000_000)));
  });

  const totalWeight = scaledWeights.reduce((sum, w) => sum + w, 0n);
  const totalBig = BigInt(totalMinor);
  const floors = scaledWeights.map((w) => Number((totalBig * w) / totalWeight));

  const assigned = floors.reduce((sum, v) => sum + v, 0);
  const remainder = totalMinor - assigned;

  return floors.map((val, idx) => (idx < remainder ? val + 1 : val));
}

export function allocateExpenseSplitsMinor(params: {
  amountMinor: number;
  taxOrServiceMinor?: number;
  splitMode: ExpenseSplitMode;
  splits: Array<{ userId: string; shareMinor?: number; weight?: number }>;
}): number[] {
  const grandTotalMinor = params.amountMinor + (params.taxOrServiceMinor ?? 0);
  if (params.splits.length === 0) {
    return [];
  }

  if (params.splitMode === "equal") {
    return allocateEqualSplitMinor(grandTotalMinor, params.splits.length);
  }

  if (params.splitMode === "ratio") {
    const weights = params.splits.map((s) => s.weight ?? 1);
    return allocateRatioSplitMinor(grandTotalMinor, weights);
  }

  const shares = params.splits.map((s) => s.shareMinor ?? 0);
  const sum = shares.reduce((acc, v) => acc + v, 0);
  if (sum !== grandTotalMinor) {
    throw new Error("Exact split shares must equal total expense amount");
  }
  return shares;
}

function minimizeTransfersFromNetBalances(
  balances: Array<{ userId: string; userName: string; netMinor: number }>,
): SettlementTransfer[] {
  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: b.netMinor,
    }));

  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: -b.netMinor,
    }));

  const transfers: SettlementTransfer[] = [];

  for (const debtor of debtors) {
    if (debtor.amount <= 0) continue;
    const exactCreditor = creditors.find(
      (c) => c.amount > 0 && c.amount === debtor.amount,
    );
    if (exactCreditor) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: exactCreditor.userId,
        toUserName: exactCreditor.userName,
        amountMinor: debtor.amount,
      });
      debtor.amount = 0;
      exactCreditor.amount = 0;
    }
  }

  const remainingDebtors = debtors
    .filter((d) => d.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  const remainingCreditors = creditors
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < remainingDebtors.length && cIdx < remainingCreditors.length) {
    const debtor = remainingDebtors[dIdx]!;
    const creditor = remainingCreditors[cIdx]!;
    const transferAmount = Math.min(debtor.amount, creditor.amount);

    if (transferAmount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: creditor.userId,
        toUserName: creditor.userName,
        amountMinor: transferAmount,
      });
      debtor.amount -= transferAmount;
      creditor.amount -= transferAmount;
    }

    if (debtor.amount === 0) {
      dIdx += 1;
    }
    if (creditor.amount === 0) {
      cIdx += 1;
    }
  }

  return transfers;
}

/**
 * Computes per-currency net balances and minimum-transfer suggestions,
 * strictly excluding `isPersonal` expenses and deducting recorded `settlements`
 * per original currency.
 */
export function computePerCurrencySettlements(params: {
  members: Array<{ userId: string; userName: string }>;
  baseCurrency: string;
  expenses: Array<{
    currency: string;
    amountMinor: number;
    taxOrServiceMinor?: number;
    isPersonal?: boolean;
    payers: Array<{ userId: string; amountMinor: number }>;
    splits: Array<{ userId: string; shareMinor: number }>;
  }>;
  kittyContributions?: Array<{
    currency: string;
    custodianUserId: string;
    contributorUserId: string;
    amountMinor: number;
  }>;
  settlements: Array<{
    fromUserId: string;
    toUserId: string;
    amountMinor: number;
    currency: string;
  }>;
  lockedFxRates?: Record<string, number> | null;
  liveRatesToBase?: Record<string, number> | null;
  extraUserNames?: Record<string, string>;
}): CurrencySettlementGroup[] {
  const normalizedBase = params.baseCurrency.trim().toUpperCase();
  const sharedExpenses = params.expenses.filter((e) => !e.isPersonal);
  const contributions = params.kittyContributions ?? [];

  const currencies = new Set<string>();
  for (const exp of sharedExpenses) {
    currencies.add(exp.currency.trim().toUpperCase());
  }
  for (const c of contributions) {
    currencies.add(c.currency.trim().toUpperCase());
  }
  for (const s of params.settlements) {
    currencies.add(s.currency.trim().toUpperCase());
  }

  const orderedCurrencies = Array.from(currencies).sort((a, b) => {
    if (a === normalizedBase) return -1;
    if (b === normalizedBase) return 1;
    return a.localeCompare(b);
  });

  return orderedCurrencies.map((currency) => {
    const balanceMap = new Map<
      string,
      {
        userId: string;
        userName: string;
        paidMinor: number;
        shareMinor: number;
        kittyContributionNetMinor: number;
        settledOutMinor: number;
        settledInMinor: number;
      }
    >();

    function ensureUser(userId: string) {
      const existing = balanceMap.get(userId);
      if (existing) {
        return existing;
      }
      const created = {
        userId,
        userName: params.extraUserNames?.[userId] ?? "已退出成員",
        paidMinor: 0,
        shareMinor: 0,
        kittyContributionNetMinor: 0,
        settledOutMinor: 0,
        settledInMinor: 0,
      };
      balanceMap.set(userId, created);
      return created;
    }

    for (const member of params.members) {
      balanceMap.set(member.userId, {
        userId: member.userId,
        userName: member.userName,
        paidMinor: 0,
        shareMinor: 0,
        kittyContributionNetMinor: 0,
        settledOutMinor: 0,
        settledInMinor: 0,
      });
    }

    let totalMinor = 0;
    for (const exp of sharedExpenses) {
      if (exp.currency.trim().toUpperCase() !== currency) continue;
      totalMinor += exp.amountMinor + (exp.taxOrServiceMinor ?? 0);

      for (const payer of exp.payers) {
        const entry = ensureUser(payer.userId);
        entry.paidMinor += payer.amountMinor;
      }
      for (const split of exp.splits) {
        const entry = ensureUser(split.userId);
        entry.shareMinor += split.shareMinor;
      }
    }

    // Accounting equivalence for Cash Kitty contributions:
    // Contributor B puts X into Custodian A's pool => B += X, A -= X (zero-sum).
    for (const contrib of contributions) {
      if (contrib.currency.trim().toUpperCase() !== currency) continue;
      const contributorEntry = ensureUser(contrib.contributorUserId);
      const custodianEntry = ensureUser(contrib.custodianUserId);
      contributorEntry.kittyContributionNetMinor += contrib.amountMinor;
      custodianEntry.kittyContributionNetMinor -= contrib.amountMinor;
    }

    let settledTotalMinor = 0;
    for (const s of params.settlements) {
      if (s.currency.trim().toUpperCase() !== currency) continue;
      settledTotalMinor += s.amountMinor;
      const fromEntry = ensureUser(s.fromUserId);
      fromEntry.settledOutMinor += s.amountMinor;
      const toEntry = ensureUser(s.toUserId);
      toEntry.settledInMinor += s.amountMinor;
    }

    const balances: CurrencyMemberBalance[] = Array.from(balanceMap.values()).map(
      (entry) => {
        const expenseNetMinor =
          entry.paidMinor - entry.shareMinor + entry.kittyContributionNetMinor;
        const netMinor =
          expenseNetMinor + entry.settledOutMinor - entry.settledInMinor;
        const isOverSettled =
          (expenseNetMinor < 0 && netMinor > 0) ||
          (expenseNetMinor > 0 && netMinor < 0) ||
          (expenseNetMinor === 0 &&
            (entry.settledOutMinor > 0 || entry.settledInMinor > 0) &&
            netMinor !== 0);

        return {
          ...entry,
          expenseNetMinor,
          netMinor,
          isOverSettled,
        };
      },
    );

    const isOverSettled = balances.some((b) => b.isOverSettled);
    const fx = resolveEffectiveFxRate({
      currency,
      baseCurrency: normalizedBase,
      tripLockedRates: params.lockedFxRates,
      liveRatesToBase: params.liveRatesToBase,
    });

    const rawTransfers = minimizeTransfersFromNetBalances(balances);
    const transfers: CurrencySettlementTransfer[] = rawTransfers.map((t) => ({
      ...t,
      currency,
      referenceBaseMinor:
        fx.rate !== null
          ? convertMinorByRate(t.amountMinor, currency, normalizedBase, fx.rate)
          : null,
      referenceRate: fx.rate,
      referenceRateSource: fx.source,
      rateUnavailable: fx.rateUnavailable,
    }));

    return {
      currency,
      totalMinor,
      settledTotalMinor,
      balances,
      transfers,
      isOverSettled,
      referenceBaseMinor:
        fx.rate !== null
          ? convertMinorByRate(totalMinor, currency, normalizedBase, fx.rate)
          : null,
      referenceRate: fx.rate,
      referenceRateSource: fx.source,
      rateUnavailable: fx.rateUnavailable,
    };
  });
}

export function computeTripFinanceAnalytics(params: {
  currentUserId: string;
  baseCurrency: string;
  budgetLimitMinor: number | null;
  tripStartDate?: string;
  tripEndDate?: string;
  tripTimezone?: string;
  now?: Date;
  expenses: Array<{
    currency: string;
    category: ItineraryCategory;
    expenseDate: string;
    amountMinor: number;
    taxOrServiceMinor?: number;
    isPersonal?: boolean;
    kittyId?: string | null;
    createdByUserId: string;
    exchangeRateOverride?: number | null;
    splits: Array<{ userId: string; shareMinor: number }>;
  }>;
  lockedFxRates?: Record<string, number> | null;
  liveRatesToBase?: Record<string, number> | null;
}): TripFinanceAnalytics {
  const normalizedBase = params.baseCurrency.trim().toUpperCase();
  let groupTotalBaseMinor = 0;
  let kittyGroupBaseMinor = 0;
  let regularGroupBaseMinor = 0;
  let mySharedPortionBaseMinor = 0;
  let myPersonalPortionBaseMinor = 0;
  let groupExpenseCount = 0;
  let personalExpenseCount = 0;
  let groupRateUnavailableCount = 0;
  let myRateUnavailableCount = 0;
  const unconvertedSet = new Set<string>();

  const categoryMap = new Map<
    ItineraryCategory,
    { groupBaseMinor: number; personalBaseMinor: number; count: number; groupCount: number }
  >();
  const dateMap = new Map<
    string,
    { groupBaseMinor: number; personalBaseMinor: number; count: number; groupCount: number }
  >();

  for (const exp of params.expenses) {
    const currency = exp.currency.trim().toUpperCase();
    const grandTotalMinor = exp.amountMinor + (exp.taxOrServiceMinor ?? 0);
    const fx = resolveEffectiveFxRate({
      currency,
      baseCurrency: normalizedBase,
      expenseOverrideRate: exp.exchangeRateOverride,
      tripLockedRates: params.lockedFxRates,
      liveRatesToBase: params.liveRatesToBase,
    });

    const isPersonal = Boolean(exp.isPersonal);
    if (isPersonal && exp.createdByUserId !== params.currentUserId) {
      continue;
    }

    const catEntry = categoryMap.get(exp.category) ?? {
      groupBaseMinor: 0,
      personalBaseMinor: 0,
      count: 0,
      groupCount: 0,
    };
    const dateEntry = dateMap.get(exp.expenseDate) ?? {
      groupBaseMinor: 0,
      personalBaseMinor: 0,
      count: 0,
      groupCount: 0,
    };

    if (isPersonal) {
      personalExpenseCount += 1;
      catEntry.count += 1;
      dateEntry.count += 1;

      if (fx.rate === null) {
        myRateUnavailableCount += 1;
        unconvertedSet.add(currency);
      } else {
        const baseAmt = convertMinorByRate(
          grandTotalMinor,
          currency,
          normalizedBase,
          fx.rate,
        );
        myPersonalPortionBaseMinor += baseAmt;
        catEntry.personalBaseMinor += baseAmt;
        dateEntry.personalBaseMinor += baseAmt;
      }
    } else {
      groupExpenseCount += 1;
      catEntry.count += 1;
      catEntry.groupCount += 1;
      dateEntry.count += 1;
      dateEntry.groupCount += 1;

      const userParticipates = exp.splits.some(
        (s) => s.userId === params.currentUserId && s.shareMinor > 0,
      );

      if (fx.rate === null) {
        groupRateUnavailableCount += 1;
        if (userParticipates) {
          myRateUnavailableCount += 1;
        }
        unconvertedSet.add(currency);
      } else {
        const baseAmt = convertMinorByRate(
          grandTotalMinor,
          currency,
          normalizedBase,
          fx.rate,
        );
        groupTotalBaseMinor += baseAmt;
        if (exp.kittyId) {
          kittyGroupBaseMinor += baseAmt;
        } else {
          regularGroupBaseMinor += baseAmt;
        }
        catEntry.groupBaseMinor += baseAmt;
        dateEntry.groupBaseMinor += baseAmt;

        if (exp.splits.length > 0) {
          const allocatedBase = allocateBaseSplitsMinor(
            exp.splits.map((s) => s.shareMinor),
            baseAmt,
          );
          const myIdx = exp.splits.findIndex(
            (s) => s.userId === params.currentUserId,
          );
          if (myIdx >= 0) {
            mySharedPortionBaseMinor += allocatedBase[myIdx] ?? 0;
          }
        }
      }
    }

    categoryMap.set(exp.category, catEntry);
    dateMap.set(exp.expenseDate, dateEntry);
  }

  const byCategory: CategorySpendingPoint[] = Array.from(categoryMap.entries())
    .map(([category, val]) => ({
      category,
      groupBaseMinor: val.groupBaseMinor,
      personalBaseMinor: val.personalBaseMinor,
      totalBaseMinor: val.groupBaseMinor + val.personalBaseMinor,
      count: val.count,
      groupPercent:
        groupTotalBaseMinor > 0
          ? Math.round((val.groupBaseMinor / groupTotalBaseMinor) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.totalBaseMinor - a.totalBaseMinor);

  const byDate: DailySpendingPoint[] = Array.from(dateMap.entries())
    .map(([date, val]) => ({
      date,
      groupBaseMinor: val.groupBaseMinor,
      personalBaseMinor: val.personalBaseMinor,
      totalBaseMinor: val.groupBaseMinor + val.personalBaseMinor,
      count: val.count,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const groupByCategory: GroupCategorySpendingPoint[] = Array.from(
    categoryMap.entries(),
  )
    .filter(([, val]) => val.groupCount > 0 || val.groupBaseMinor > 0)
    .map(([category, val]) => ({
      category,
      groupBaseMinor: val.groupBaseMinor,
      count: val.groupCount,
      groupPercent:
        groupTotalBaseMinor > 0
          ? Math.round((val.groupBaseMinor / groupTotalBaseMinor) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.groupBaseMinor - a.groupBaseMinor);

  const groupByDate: GroupDailySpendingPoint[] = Array.from(dateMap.entries())
    .filter(([, val]) => val.groupCount > 0 || val.groupBaseMinor > 0)
    .map(([date, val]) => ({
      date,
      groupBaseMinor: val.groupBaseMinor,
      count: val.groupCount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const budgetLimitMinor = params.budgetLimitMinor;
  const budgetRemainingMinor =
    budgetLimitMinor !== null ? budgetLimitMinor - groupTotalBaseMinor : null;
  const budgetUsagePercent =
    budgetLimitMinor !== null && budgetLimitMinor > 0
      ? Math.round((groupTotalBaseMinor / budgetLimitMinor) * 1000) / 10
      : budgetLimitMinor === 0 && groupTotalBaseMinor > 0
        ? 100
        : null;
  const isOverBudget =
    budgetLimitMinor !== null && groupTotalBaseMinor > budgetLimitMinor;

  let totalTripDays = Math.max(1, groupByDate.length);
  let elapsedTripDays = groupByDate.length;
  let remainingTripDays = 0;

  if (params.tripStartDate && params.tripEndDate) {
    totalTripDays = Math.max(
      1,
      calculateTripDayCount(params.tripStartDate, params.tripEndDate),
    );
    let todayIso: string;
    try {
      todayIso = getZonedDateAndTime(
        params.tripTimezone || "UTC",
        params.now ?? new Date(),
      ).date;
    } catch {
      todayIso = getZonedDateAndTime("UTC", params.now ?? new Date()).date;
    }

    if (todayIso < params.tripStartDate) {
      elapsedTripDays = 0;
      remainingTripDays = totalTripDays;
    } else if (todayIso > params.tripEndDate) {
      elapsedTripDays = totalTripDays;
      remainingTripDays = 0;
    } else {
      elapsedTripDays = Math.max(
        1,
        calculateTripDayCount(params.tripStartDate, todayIso),
      );
      remainingTripDays = Math.max(1, totalTripDays - elapsedTripDays + 1);
    }
  }

  const dailyPlannedBudgetMinor =
    budgetLimitMinor !== null ? Math.round(budgetLimitMinor / totalTripDays) : null;
  const remainingDailyBudgetMinor =
    budgetRemainingMinor !== null
      ? remainingTripDays > 0
        ? Math.round(budgetRemainingMinor / remainingTripDays)
        : 0
      : null;
  const spendDayDenominator = Math.max(
    1,
    elapsedTripDays > 0 ? elapsedTripDays : groupByDate.length,
  );
  const dailyAverageSpentMinor = Math.round(
    groupTotalBaseMinor / spendDayDenominator,
  );
  const kittySharePercent =
    groupTotalBaseMinor > 0
      ? Math.round((kittyGroupBaseMinor / groupTotalBaseMinor) * 1000) / 10
      : 0;

  return {
    baseCurrency: normalizedBase,
    budgetLimitMinor,
    groupTotalBaseMinor,
    mySharedPortionBaseMinor,
    myPersonalPortionBaseMinor,
    myTotalBaseMinor: mySharedPortionBaseMinor + myPersonalPortionBaseMinor,
    budgetRemainingMinor,
    budgetUsagePercent,
    isOverBudget,
    groupExpenseCount,
    personalExpenseCount,
    groupRateUnavailableCount,
    myRateUnavailableCount,
    unconvertedCurrencies: Array.from(unconvertedSet).sort(),
    byCategory,
    byDate,
    groupByCategory,
    groupByDate,
    totalTripDays,
    elapsedTripDays,
    remainingTripDays,
    dailyPlannedBudgetMinor,
    remainingDailyBudgetMinor,
    dailyAverageSpentMinor,
    kittyGroupBaseMinor,
    regularGroupBaseMinor,
    kittySharePercent,
  };
}
