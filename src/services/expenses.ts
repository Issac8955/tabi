import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  cashKitties,
  expensePayers,
  itineraryItems,
  settlements,
  tripExchangeRates,
  tripExpenseSplits,
  tripExpenses,
  tripMembers,
  trips,
  user,
  type TripRole,
} from "@/db/schema";
import { buildGroupExpensesCsv } from "@/lib/csv";
import {
  resolveEffectiveFxRate,
  sanitizeLockedFxRates,
  type FxRateSource,
} from "@/lib/fx";
import {
  convertMinorByRate,
  convertToBaseMinor,
  EXCHANGE_RATE_SCALE,
  rateFloatToMicros,
} from "@/lib/money";
import {
  allocateBaseSplitsMinor,
  allocateExpenseSplitsMinor,
  computePerCurrencySettlements,
  computeTripFinanceAnalytics,
  computeTripSettlement,
  type CurrencySettlementGroup,
  type TripFinanceAnalytics,
  type TripSettlement,
} from "@/lib/settlement";
import {
  createExpenseSchema,
  createSettlementSchema,
  updateExpenseSchema,
  upsertExchangeRateSchema,
  type CreateExpenseInput,
  type CreateSettlementInput,
  type ParsedExpenseInput,
  type UpdateExpenseInput,
  type UpsertExchangeRateInput,
} from "@/lib/validations/expense";
import { recordTripActivity } from "./activity-log";
import { loadTripCashKittiesInTx, type CashKittyDetail } from "./cash-kitties";
import { AppError } from "./errors";
import {
  fetchFrankfurterRates,
  mergeTripLockedRates,
  type FxServiceDeps,
} from "./fx";
import {
  buildSanitizedNotificationContent,
  emitTripNotifications,
  loadNotificationContext,
  notifyPendingPushSafely,
  type NotificationDispatchOptions,
} from "./notifications";
import { requireTripRole } from "./permissions";
import type { PendingPushItem } from "./push";
import { loadTripSplitPresetsInTx, type SplitPresetDetail } from "./split-presets";
import type { TripRecord } from "./trips";

export type TripExchangeRateRecord = typeof tripExchangeRates.$inferSelect;
export type TripExpenseRow = typeof tripExpenses.$inferSelect;
export type TripExpenseSplitRow = typeof tripExpenseSplits.$inferSelect;
export type ExpensePayerRow = typeof expensePayers.$inferSelect;
export type SettlementRow = typeof settlements.$inferSelect;

export interface ExpensePayerDetail {
  id: string;
  userId: string;
  userName: string;
  amountMinor: number;
}

export interface ExpenseSplitDetail {
  id: string;
  userId: string;
  userName: string;
  shareMinor: number;
  baseShareMinor: number;
  splitWeight: number | null;
}

export interface ExpenseDetail {
  id: string;
  tripId: string;
  itineraryItemId: string | null;
  itineraryItemTitle: string | null;
  kittyId: string | null;
  kittyName: string | null;
  paidByUserId: string;
  paidByUserName: string;
  createdByUserId: string;
  title: string;
  category: TripExpenseRow["category"];
  expenseDate: string;
  currency: string;
  amountMinor: number;
  taxOrServiceMinor: number;
  grandTotalMinor: number;
  exchangeRateMicros: number | null;
  exchangeRateOverride: number | null;
  effectiveFxRate: number | null;
  effectiveFxSource: FxRateSource;
  rateUnavailable: boolean;
  baseAmountMinor: number;
  isPersonal: boolean;
  splitMode: TripExpenseRow["splitMode"];
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  payers: ExpensePayerDetail[];
  splits: ExpenseSplitDetail[];
}

export interface SettlementDetail {
  id: string;
  tripId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  amountMinor: number;
  currency: string;
  settledAt: Date;
  note: string | null;
  createdBy: string;
  createdAt: Date;
}

export interface ExpenseParticipantOption {
  userId: string;
  userName: string;
  userEmail: string;
  role: TripRole;
}

export interface ExpenseItineraryOption {
  id: string;
  title: string;
  category: TripExpenseRow["category"];
  status: "scheduled" | "wishlist";
}

export interface CurrencySubtotal {
  currency: string;
  totalMinor: number;
}

export interface TripExpensesOverview {
  trip: TripRecord;
  role: TripRole;
  members: ExpenseParticipantOption[];
  itineraryItems: ExpenseItineraryOption[];
  exchangeRates: TripExchangeRateRecord[];
  lockedFxRates: Record<string, number>;
  liveFx: {
    date: string | null;
    ratesToBase: Record<string, number> | null;
    unavailable: boolean;
  };
  expenses: ExpenseDetail[];
  settlements: SettlementDetail[];
  totalBaseMinor: number;
  subtotalsByCurrency: CurrencySubtotal[];
  settlement: TripSettlement;
  currencySettlements: CurrencySettlementGroup[];
  analytics: TripFinanceAnalytics;
  cashKitties: CashKittyDetail[];
  splitPresets: SplitPresetDetail[];
}

export type ExpenseDbExecutor = Pick<
  Database,
  "select" | "insert" | "update" | "delete"
>;
type DbExecutor = ExpenseDbExecutor;

function parseWithSchema<T>(
  schema: {
    safeParse: (
      raw: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ message?: string }> } };
  },
  rawInput: unknown,
  fallbackMessage: string,
): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? fallbackMessage,
    );
  }
  return parsed.data;
}

async function touchTripUpdatedAt(
  tx: DbExecutor,
  tripId: string,
): Promise<void> {
  await tx
    .update(trips)
    .set({ updatedAt: new Date() })
    .where(eq(trips.id, tripId));
}

async function resolveTripFinancialContext(
  tx: DbExecutor,
  tripId: string,
): Promise<{
  baseCurrency: string;
  lockedFxRates: Record<string, number> | null;
}> {
  const [trip] = await tx
    .select({
      baseCurrency: trips.baseCurrency,
      lockedFxRates: trips.lockedFxRates,
    })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return {
    baseCurrency: trip.baseCurrency,
    lockedFxRates: trip.lockedFxRates,
  };
}

async function assertItineraryItemOwned(
  tx: DbExecutor,
  tripId: string,
  itineraryItemId: string,
): Promise<string> {
  const [item] = await tx
    .select({ id: itineraryItems.id, title: itineraryItems.title })
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.id, itineraryItemId),
        eq(itineraryItems.tripId, tripId),
      ),
    )
    .limit(1);

  if (!item) {
    throw new AppError("NOT_FOUND", "找不到指定的行程項目");
  }

  return item.title;
}

async function resolveAllowedUserIds(
  tx: DbExecutor,
  tripId: string,
  existingParticipantIds: Set<string>,
): Promise<Set<string>> {
  const memberRows = await tx
    .select({ userId: tripMembers.userId })
    .from(tripMembers)
    .where(eq(tripMembers.tripId, tripId));

  const allowed = new Set<string>(existingParticipantIds);
  for (const row of memberRows) {
    allowed.add(row.userId);
  }
  return allowed;
}

async function syncLockedRateInTrip(
  tx: DbExecutor,
  tripId: string,
  baseCurrency: string,
  existingLocked: Record<string, number> | null,
  currency: string,
  rate: number,
): Promise<Record<string, number> | null> {
  const next = sanitizeLockedFxRates(
    { ...(existingLocked ?? {}), [currency]: rate },
    baseCurrency,
  );
  await tx
    .update(trips)
    .set({
      lockedFxRates: next,
      updatedAt: new Date(),
    })
    .where(eq(trips.id, tripId));
  return next;
}

async function resolveAndPersistExpenseFx(params: {
  tx: DbExecutor;
  tripId: string;
  currency: string;
  baseCurrency: string;
  tripLockedFxRates: Record<string, number> | null;
  inputOverrideRate: number | null;
  inputRateMicros?: number;
  saveExchangeRate: boolean;
  liveRatesToBase: Record<string, number> | null;
}): Promise<{
  exchangeRateMicros: number | null;
  exchangeRateOverride: number | null;
  effectiveFxRate: number | null;
  effectiveFxSource: FxRateSource;
  rateUnavailable: boolean;
}> {
  if (params.currency === params.baseCurrency) {
    return {
      exchangeRateMicros: EXCHANGE_RATE_SCALE,
      exchangeRateOverride: null,
      effectiveFxRate: 1,
      effectiveFxSource: "base",
      rateUnavailable: false,
    };
  }

  // Case 1: Explicit float override (`exchangeRateOverride`)
  if (params.inputOverrideRate !== null) {
    const micros = rateFloatToMicros(params.inputOverrideRate);
    if (params.saveExchangeRate) {
      await params.tx
        .insert(tripExchangeRates)
        .values({
          tripId: params.tripId,
          currency: params.currency,
          rateToBaseMicros: micros,
        })
        .onConflictDoUpdate({
          target: [tripExchangeRates.tripId, tripExchangeRates.currency],
          set: {
            rateToBaseMicros: micros,
            updatedAt: new Date(),
          },
        });
      await syncLockedRateInTrip(
        params.tx,
        params.tripId,
        params.baseCurrency,
        params.tripLockedFxRates,
        params.currency,
        params.inputOverrideRate,
      );
    }

    return {
      exchangeRateMicros: micros,
      exchangeRateOverride: params.inputOverrideRate,
      effectiveFxRate: params.inputOverrideRate,
      effectiveFxSource: "override",
      rateUnavailable: false,
    };
  }

  // Case 2: Legacy integer micros (`exchangeRateMicros`)
  if (params.inputRateMicros !== undefined) {
    const rateFloat = params.inputRateMicros / EXCHANGE_RATE_SCALE;
    if (params.saveExchangeRate) {
      await params.tx
        .insert(tripExchangeRates)
        .values({
          tripId: params.tripId,
          currency: params.currency,
          rateToBaseMicros: params.inputRateMicros,
        })
        .onConflictDoUpdate({
          target: [tripExchangeRates.tripId, tripExchangeRates.currency],
          set: {
            rateToBaseMicros: params.inputRateMicros,
            updatedAt: new Date(),
          },
        });
      await syncLockedRateInTrip(
        params.tx,
        params.tripId,
        params.baseCurrency,
        params.tripLockedFxRates,
        params.currency,
        rateFloat,
      );
      return {
        exchangeRateMicros: params.inputRateMicros,
        exchangeRateOverride: null,
        effectiveFxRate: rateFloat,
        effectiveFxSource: "locked",
        rateUnavailable: false,
      };
    }

    return {
      exchangeRateMicros: params.inputRateMicros,
      exchangeRateOverride: rateFloat,
      effectiveFxRate: rateFloat,
      effectiveFxSource: "override",
      rateUnavailable: false,
    };
  }

  // Case 3: Resolve from trip locked FX / legacy exchange_rates / live Frankfurter
  const legacyRows = await params.tx
    .select({
      currency: tripExchangeRates.currency,
      rateToBaseMicros: tripExchangeRates.rateToBaseMicros,
    })
    .from(tripExchangeRates)
    .where(eq(tripExchangeRates.tripId, params.tripId));

  const lockedRates = mergeTripLockedRates(
    params.tripLockedFxRates,
    legacyRows,
    params.baseCurrency,
  );

  const resolved = resolveEffectiveFxRate({
    currency: params.currency,
    baseCurrency: params.baseCurrency,
    expenseOverrideRate: null,
    tripLockedRates: lockedRates,
    liveRatesToBase: params.liveRatesToBase,
  });

  return {
    exchangeRateMicros: resolved.rateMicros,
    exchangeRateOverride: null,
    effectiveFxRate: resolved.rate,
    effectiveFxSource: resolved.source,
    rateUnavailable: resolved.rateUnavailable,
  };
}

function resolveNormalizedPayersAndSplits(
  userId: string,
  input: ParsedExpenseInput,
): {
  primaryPaidByUserId: string;
  payers: Array<{ userId: string; amountMinor: number }>;
  splitMode: TripExpenseRow["splitMode"];
  splits: Array<{ userId: string; shareMinor: number; splitWeight: number | null }>;
  grandTotalMinor: number;
} {
  const grandTotalMinor = input.amountMinor + input.taxOrServiceMinor;

  if (input.isPersonal) {
    return {
      primaryPaidByUserId: userId,
      payers: [{ userId, amountMinor: grandTotalMinor }],
      splitMode: "equal",
      splits: [{ userId, shareMinor: grandTotalMinor, splitWeight: null }],
      grandTotalMinor,
    };
  }

  const payers =
    input.payers && input.payers.length > 0
      ? input.payers.map((p) => ({
          userId: p.userId,
          amountMinor: p.amountMinor,
        }))
      : [
          {
            userId: input.paidByUserId!,
            amountMinor: grandTotalMinor,
          },
        ];

  const primaryPaidByUserId =
    payers.length === 1
      ? payers[0]!.userId
      : (input.paidByUserId &&
          payers.some((p) => p.userId === input.paidByUserId)
          ? input.paidByUserId
          : payers[0]!.userId);

  const shareMinors = allocateExpenseSplitsMinor({
    amountMinor: input.amountMinor,
    taxOrServiceMinor: input.taxOrServiceMinor,
    splitMode: input.splitMode,
    splits: input.splits,
  });

  const splits = input.splits.map((split, idx) => ({
    userId: split.userId,
    shareMinor: shareMinors[idx] ?? 0,
    splitWeight: input.splitMode === "ratio" ? (split.weight ?? 1) : null,
  }));

  return {
    primaryPaidByUserId,
    payers,
    splitMode: input.splitMode,
    splits,
    grandTotalMinor,
  };
}

async function resolveKittyForExpense(
  tx: DbExecutor,
  tripId: string,
  input: ParsedExpenseInput,
  grandTotalMinor: number,
): Promise<{
  kittyId: string;
  kittyName: string;
  custodianUserId: string;
  payers: Array<{ userId: string; amountMinor: number }>;
} | null> {
  if (!input.kittyId) {
    return null;
  }
  if (input.isPersonal) {
    throw new AppError("VALIDATION_ERROR", "公數現金袋支出不可設為純個人記帳");
  }

  const [kitty] = await tx
    .select()
    .from(cashKitties)
    .where(and(eq(cashKitties.id, input.kittyId), eq(cashKitties.tripId, tripId)))
    .limit(1);

  if (!kitty) {
    throw new AppError("NOT_FOUND", "找不到指定的公數現金袋");
  }

  if (input.currency !== kitty.currency) {
    throw new AppError(
      "VALIDATION_ERROR",
      `此公數現金袋幣種為 ${kitty.currency}，支出幣種必須一致`,
    );
  }

  return {
    kittyId: kitty.id,
    kittyName: kitty.name,
    custodianUserId: kitty.custodianUserId,
    payers: [{ userId: kitty.custodianUserId, amountMinor: grandTotalMinor }],
  };
}

function hydrateExpenseDetail(params: {
  expense: TripExpenseRow;
  paidByUserName: string;
  itineraryItemTitle: string | null;
  kittyName: string | null;
  payers: ExpensePayerDetail[];
  splits: ExpenseSplitDetail[];
  baseCurrency: string;
  lockedFxRates: Record<string, number>;
  liveRatesToBase: Record<string, number> | null;
}): ExpenseDetail {
  const { expense } = params;
  const grandTotalMinor = expense.amountMinor + expense.taxOrServiceMinor;

  const fx = resolveEffectiveFxRate({
    currency: expense.currency,
    baseCurrency: params.baseCurrency,
    expenseOverrideRate: expense.exchangeRateOverride,
    tripLockedRates: params.lockedFxRates,
    liveRatesToBase: params.liveRatesToBase,
  });

  const computedBaseMinor =
    fx.rate === null
      ? 0
      : expense.exchangeRateOverride === null &&
          fx.source === "locked" &&
          expense.exchangeRateMicros !== null &&
          Math.abs(expense.exchangeRateMicros / EXCHANGE_RATE_SCALE - fx.rate) <
            1e-9
        ? convertToBaseMinor(
            grandTotalMinor,
            expense.currency,
            params.baseCurrency,
            expense.exchangeRateMicros,
          )
        : convertMinorByRate(
            grandTotalMinor,
            expense.currency,
            params.baseCurrency,
            fx.rate,
          );

  const normalizedPayers: ExpensePayerDetail[] =
    params.payers.length > 0
      ? params.payers
      : [
          {
            id: expense.id,
            userId: expense.paidByUserId,
            userName: params.paidByUserName,
            amountMinor: grandTotalMinor,
          },
        ];

  return {
    ...expense,
    kittyId: expense.kittyId ?? null,
    kittyName: params.kittyName,
    grandTotalMinor,
    itineraryItemTitle: params.itineraryItemTitle,
    paidByUserName: params.paidByUserName,
    effectiveFxRate: fx.rate,
    effectiveFxSource: fx.source,
    rateUnavailable: fx.rateUnavailable,
    baseAmountMinor:
      expense.exchangeRateMicros !== null && fx.source === "override" && expense.exchangeRateOverride === null
        ? expense.baseAmountMinor
        : computedBaseMinor,
    payers: normalizedPayers,
    splits: params.splits,
  };
}

async function loadExpenseDetailById(
  tx: DbExecutor,
  tripId: string,
  expenseId: string,
  liveRatesToBase: Record<string, number> | null = null,
): Promise<ExpenseDetail> {
  const [expenseRow] = await tx
    .select()
    .from(tripExpenses)
    .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
    .limit(1);

  if (!expenseRow) {
    throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
  }

  const [
    tripCtx,
    legacyRates,
    splitRows,
    payerEntryRows,
    primaryPayerRows,
    linkedItems,
    linkedKitties,
  ] = await Promise.all([
    resolveTripFinancialContext(tx, tripId),
    tx
      .select({
        currency: tripExchangeRates.currency,
        rateToBaseMicros: tripExchangeRates.rateToBaseMicros,
      })
      .from(tripExchangeRates)
      .where(eq(tripExchangeRates.tripId, tripId)),
    tx
      .select({
        id: tripExpenseSplits.id,
        userId: tripExpenseSplits.userId,
        userName: user.name,
        shareMinor: tripExpenseSplits.shareMinor,
        baseShareMinor: tripExpenseSplits.baseShareMinor,
        splitWeight: tripExpenseSplits.splitWeight,
      })
      .from(tripExpenseSplits)
      .innerJoin(user, eq(tripExpenseSplits.userId, user.id))
      .where(eq(tripExpenseSplits.expenseId, expenseId)),
    tx
      .select({
        id: expensePayers.id,
        userId: expensePayers.userId,
        userName: user.name,
        amountMinor: expensePayers.amountMinor,
      })
      .from(expensePayers)
      .innerJoin(user, eq(expensePayers.userId, user.id))
      .where(eq(expensePayers.expenseId, expenseId)),
    tx
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, expenseRow.paidByUserId))
      .limit(1),
    expenseRow.itineraryItemId
      ? tx
          .select({ title: itineraryItems.title })
          .from(itineraryItems)
          .where(eq(itineraryItems.id, expenseRow.itineraryItemId))
          .limit(1)
      : Promise.resolve([]),
    expenseRow.kittyId
      ? tx
          .select({ name: cashKitties.name })
          .from(cashKitties)
          .where(eq(cashKitties.id, expenseRow.kittyId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const lockedFxRates = mergeTripLockedRates(
    tripCtx.lockedFxRates,
    legacyRates,
    tripCtx.baseCurrency,
  );

  return hydrateExpenseDetail({
    expense: expenseRow,
    paidByUserName: primaryPayerRows[0]?.name ?? "已退出成員",
    itineraryItemTitle: linkedItems[0]?.title ?? null,
    kittyName: linkedKitties[0]?.name ?? null,
    payers: payerEntryRows,
    splits: splitRows,
    baseCurrency: tripCtx.baseCurrency,
    lockedFxRates,
    liveRatesToBase,
  });
}

export async function getExpenseById(
  userId: string,
  tripId: string,
  expenseId: string,
  deps?: FxServiceDeps,
): Promise<ExpenseDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const [expenseRow] = await db
    .select({
      id: tripExpenses.id,
      isPersonal: tripExpenses.isPersonal,
      createdByUserId: tripExpenses.createdByUserId,
      tripId: tripExpenses.tripId,
    })
    .from(tripExpenses)
    .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
    .limit(1);

  if (
    !expenseRow ||
    (expenseRow.isPersonal && expenseRow.createdByUserId !== userId)
  ) {
    throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
  }

  const tripCtx = await resolveTripFinancialContext(db, tripId);
  const live = await fetchFrankfurterRates(tripCtx.baseCurrency, deps);

  return loadExpenseDetailById(
    db,
    tripId,
    expenseId,
    live?.ratesToBase ?? null,
  );
}

export async function getTripExpensesOverview(
  userId: string,
  tripId: string,
  deps?: FxServiceDeps,
): Promise<TripExpensesOverview> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [
    [trip],
    memberRows,
    itemRows,
    rateRows,
    expenseRows,
    settlementRows,
  ] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select({
        userId: tripMembers.userId,
        userName: user.name,
        userEmail: user.email,
        role: tripMembers.role,
      })
      .from(tripMembers)
      .innerJoin(user, eq(tripMembers.userId, user.id))
      .where(eq(tripMembers.tripId, tripId))
      .orderBy(asc(tripMembers.createdAt)),
    db
      .select({
        id: itineraryItems.id,
        title: itineraryItems.title,
        category: itineraryItems.category,
        status: itineraryItems.status,
      })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
    db
      .select()
      .from(tripExchangeRates)
      .where(eq(tripExchangeRates.tripId, tripId))
      .orderBy(asc(tripExchangeRates.currency)),
    db
      .select({
        expense: tripExpenses,
        paidByUserName: user.name,
      })
      .from(tripExpenses)
      .innerJoin(user, eq(tripExpenses.paidByUserId, user.id))
      .where(
        and(
          eq(tripExpenses.tripId, tripId),
          or(
            eq(tripExpenses.isPersonal, false),
            eq(tripExpenses.createdByUserId, userId),
          ),
        ),
      )
      .orderBy(
        desc(tripExpenses.expenseDate),
        desc(tripExpenses.createdAt),
      ),
    db
      .select()
      .from(settlements)
      .where(eq(settlements.tripId, tripId))
      .orderBy(desc(settlements.settledAt), desc(settlements.createdAt)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const visibleExpenseIds = expenseRows.map((r) => r.expense.id);
  const memberIdSet = new Set(memberRows.map((m) => m.userId));
  const missingSettlementUserIds = Array.from(
    new Set(
      settlementRows
        .flatMap((s) => [s.fromUserId, s.toUserId])
        .filter((id) => !memberIdSet.has(id)),
    ),
  );

  const [
    splitRows,
    payerRows,
    settlementUsers,
    cashKittiesList,
    splitPresetsList,
    live,
  ] = await Promise.all([
    visibleExpenseIds.length > 0
      ? db
          .select({
            id: tripExpenseSplits.id,
            expenseId: tripExpenseSplits.expenseId,
            userId: tripExpenseSplits.userId,
            userName: user.name,
            shareMinor: tripExpenseSplits.shareMinor,
            baseShareMinor: tripExpenseSplits.baseShareMinor,
            splitWeight: tripExpenseSplits.splitWeight,
          })
          .from(tripExpenseSplits)
          .innerJoin(user, eq(tripExpenseSplits.userId, user.id))
          .where(inArray(tripExpenseSplits.expenseId, visibleExpenseIds))
      : Promise.resolve([]),
    visibleExpenseIds.length > 0
      ? db
          .select({
            id: expensePayers.id,
            expenseId: expensePayers.expenseId,
            userId: expensePayers.userId,
            userName: user.name,
            amountMinor: expensePayers.amountMinor,
          })
          .from(expensePayers)
          .innerJoin(user, eq(expensePayers.userId, user.id))
          .where(inArray(expensePayers.expenseId, visibleExpenseIds))
      : Promise.resolve([]),
    missingSettlementUserIds.length > 0
      ? db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, missingSettlementUserIds))
      : Promise.resolve([]),
    loadTripCashKittiesInTx(db, tripId),
    loadTripSplitPresetsInTx(db, tripId),
    fetchFrankfurterRates(trip.baseCurrency, deps),
  ]);

  const lockedFxRates = mergeTripLockedRates(
    trip.lockedFxRates,
    rateRows,
    trip.baseCurrency,
  );
  const liveRatesToBase = live?.ratesToBase ?? null;

  const itemTitleById = new Map(itemRows.map((item) => [item.id, item.title]));
  const splitsByExpenseId = new Map<string, ExpenseSplitDetail[]>();
  const payersByExpenseId = new Map<string, ExpensePayerDetail[]>();
  const extraUserNames: Record<string, string> = {};

  for (const row of splitRows) {
    extraUserNames[row.userId] = row.userName;
    const list = splitsByExpenseId.get(row.expenseId) ?? [];
    list.push({
      id: row.id,
      userId: row.userId,
      userName: row.userName,
      shareMinor: row.shareMinor,
      baseShareMinor: row.baseShareMinor,
      splitWeight: row.splitWeight,
    });
    splitsByExpenseId.set(row.expenseId, list);
  }

  for (const row of payerRows) {
    extraUserNames[row.userId] = row.userName;
    const list = payersByExpenseId.get(row.expenseId) ?? [];
    list.push({
      id: row.id,
      userId: row.userId,
      userName: row.userName,
      amountMinor: row.amountMinor,
    });
    payersByExpenseId.set(row.expenseId, list);
  }

  for (const u of settlementUsers) {
    extraUserNames[u.id] = u.name;
  }
  const kittyNameById = new Map<string, string>();
  for (const kitty of cashKittiesList) {
    kittyNameById.set(kitty.id, kitty.name);
    extraUserNames[kitty.custodianUserId] = kitty.custodianName;
    for (const c of kitty.contributions) {
      extraUserNames[c.contributorUserId] = c.contributorName;
    }
  }

  const expenses: ExpenseDetail[] = expenseRows.map(
    ({ expense, paidByUserName }) => {
      extraUserNames[expense.paidByUserId] = paidByUserName;
      return hydrateExpenseDetail({
        expense,
        paidByUserName,
        itineraryItemTitle: expense.itineraryItemId
          ? (itemTitleById.get(expense.itineraryItemId) ?? null)
          : null,
        kittyName: expense.kittyId
          ? (kittyNameById.get(expense.kittyId) ?? null)
          : null,
        payers: payersByExpenseId.get(expense.id) ?? [],
        splits: splitsByExpenseId.get(expense.id) ?? [],
        baseCurrency: trip.baseCurrency,
        lockedFxRates,
        liveRatesToBase,
      });
    },
  );

  const sharedExpenses = expenses.filter((e) => !e.isPersonal);

  let totalBaseMinor = 0;
  const currencyMap = new Map<string, number>();

  for (const exp of sharedExpenses) {
    totalBaseMinor += exp.baseAmountMinor;
    currencyMap.set(
      exp.currency,
      (currencyMap.get(exp.currency) ?? 0) + exp.grandTotalMinor,
    );
  }

  const subtotalsByCurrency: CurrencySubtotal[] = Array.from(
    currencyMap.entries(),
  )
    .map(([currency, totalMinor]) => ({ currency, totalMinor }))
    .sort((a, b) => a.currency.localeCompare(b.currency));

  const userNameById = new Map<string, string>(
    memberRows.map((m) => [m.userId, m.userName]),
  );
  for (const [uid, uname] of Object.entries(extraUserNames)) {
    if (!userNameById.has(uid)) {
      userNameById.set(uid, uname);
    }
  }

  const settlementDetails: SettlementDetail[] = settlementRows.map((s) => ({
    ...s,
    fromUserName: userNameById.get(s.fromUserId) ?? "已退出成員",
    toUserName: userNameById.get(s.toUserId) ?? "已退出成員",
  }));

  // Legacy base-currency settlement (shared expenses only, multi-payer aware)
  const legacySettlement = computeTripSettlement({
    members: memberRows.map((m) => ({
      userId: m.userId,
      userName: m.userName,
    })),
    expenses: sharedExpenses.flatMap((e) => {
      if (e.payers.length === 1) {
        const baseSplits = allocateBaseSplitsMinor(
          e.splits.map((s) => s.shareMinor),
          e.baseAmountMinor,
        );
        return [
          {
            paidByUserId: e.payers[0]!.userId,
            baseAmountMinor: e.baseAmountMinor,
            splits: e.splits.map((s, idx) => ({
              userId: s.userId,
              baseShareMinor: baseSplits[idx] ?? 0,
            })),
          },
        ];
      }

      const payerBases = allocateBaseSplitsMinor(
        e.payers.map((p) => p.amountMinor),
        e.baseAmountMinor,
      );
      const splitBases = allocateBaseSplitsMinor(
        e.splits.map((s) => s.shareMinor),
        e.baseAmountMinor,
      );
      return e.payers.map((p, idx) => ({
        paidByUserId: p.userId,
        baseAmountMinor: payerBases[idx] ?? 0,
        splits:
          idx === 0
            ? e.splits.map((s, sIdx) => ({
                userId: s.userId,
                baseShareMinor: splitBases[sIdx] ?? 0,
              }))
            : [],
      }));
    }),
    extraUserNames,
  });

  const kittyContributionsForSettlement = cashKittiesList.flatMap((kitty) =>
    kitty.contributions.map((c) => ({
      currency: kitty.currency,
      custodianUserId: kitty.custodianUserId,
      contributorUserId: c.contributorUserId,
      amountMinor: c.amountMinor,
    })),
  );

  const currencySettlements = computePerCurrencySettlements({
    members: memberRows.map((m) => ({
      userId: m.userId,
      userName: m.userName,
    })),
    baseCurrency: trip.baseCurrency,
    expenses: sharedExpenses,
    kittyContributions: kittyContributionsForSettlement,
    settlements: settlementRows,
    lockedFxRates,
    liveRatesToBase,
    extraUserNames,
  });

  const analytics = computeTripFinanceAnalytics({
    currentUserId: userId,
    baseCurrency: trip.baseCurrency,
    budgetLimitMinor: trip.budgetLimitMinor,
    tripStartDate: trip.startDate,
    tripEndDate: trip.endDate,
    tripTimezone: trip.timezone,
    expenses,
    lockedFxRates,
    liveRatesToBase,
  });

  return {
    trip,
    role: membership.role,
    members: memberRows,
    itineraryItems: itemRows,
    exchangeRates: rateRows,
    lockedFxRates,
    liveFx: {
      date: live?.date ?? null,
      ratesToBase: liveRatesToBase,
      unavailable: live === null,
    },
    expenses,
    settlements: settlementDetails,
    totalBaseMinor,
    subtotalsByCurrency,
    settlement: legacySettlement,
    currencySettlements,
    analytics,
    cashKitties: cashKittiesList,
    splitPresets: splitPresetsList,
  };
}

/**
 * Inserts an expense along with `expense_payers`, `trip_expense_splits`, and
 * optional locked FX snapshot inside an existing Drizzle transaction.
 * Caller is responsible for RBAC (`requireTripRole`) before invoking.
 */
export async function insertExpenseInTx(
  tx: DbExecutor,
  params: {
    userId: string;
    tripId: string;
    input: ParsedExpenseInput;
    liveRatesToBase: Record<string, number> | null;
  },
): Promise<ExpenseDetail> {
  const { userId, tripId, input, liveRatesToBase } = params;
  const tripCtx = await resolveTripFinancialContext(tx, tripId);

  if (input.itineraryItemId) {
    await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
  }

  const { primaryPaidByUserId, payers, splitMode, splits, grandTotalMinor } =
    resolveNormalizedPayersAndSplits(userId, input);

  const kittyOverride = await resolveKittyForExpense(
    tx,
    tripId,
    input,
    grandTotalMinor,
  );
  const effectivePrimaryPaidByUserId = kittyOverride
    ? kittyOverride.custodianUserId
    : primaryPaidByUserId;
  const effectivePayers = kittyOverride ? kittyOverride.payers : payers;

  const allowedUsers = await resolveAllowedUserIds(tx, tripId, new Set());
  for (const payer of effectivePayers) {
    if (!allowedUsers.has(payer.userId)) {
      throw new AppError("VALIDATION_ERROR", "付款人必須為此旅程的成員");
    }
  }
  for (const split of splits) {
    if (!allowedUsers.has(split.userId)) {
      throw new AppError("VALIDATION_ERROR", "所有分攤成員必須為此旅程的成員");
    }
  }

  const fxInfo = await resolveAndPersistExpenseFx({
    tx,
    tripId,
    currency: input.currency,
    baseCurrency: tripCtx.baseCurrency,
    tripLockedFxRates: tripCtx.lockedFxRates,
    inputOverrideRate: input.exchangeRateOverride,
    inputRateMicros: input.exchangeRateMicros,
    saveExchangeRate: input.saveExchangeRate,
    liveRatesToBase,
  });

  const baseAmountMinor =
    fxInfo.effectiveFxRate === null
      ? 0
      : fxInfo.exchangeRateMicros !== null &&
          fxInfo.exchangeRateOverride === null
        ? convertToBaseMinor(
            grandTotalMinor,
            input.currency,
            tripCtx.baseCurrency,
            fxInfo.exchangeRateMicros,
          )
        : convertMinorByRate(
            grandTotalMinor,
            input.currency,
            tripCtx.baseCurrency,
            fxInfo.effectiveFxRate,
          );

  const [created] = await tx
    .insert(tripExpenses)
    .values({
      tripId,
      itineraryItemId: input.itineraryItemId,
      kittyId: kittyOverride ? kittyOverride.kittyId : null,
      paidByUserId: effectivePrimaryPaidByUserId,
      createdByUserId: userId,
      title: input.title,
      category: input.category,
      expenseDate: input.expenseDate,
      currency: input.currency,
      amountMinor: input.amountMinor,
      taxOrServiceMinor: input.taxOrServiceMinor,
      exchangeRateMicros: fxInfo.exchangeRateMicros,
      exchangeRateOverride: fxInfo.exchangeRateOverride,
      baseAmountMinor,
      isPersonal: input.isPersonal,
      splitMode,
      notes: input.notes,
    })
    .returning();

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "建立支出紀錄失敗");
  }

  await tx.insert(expensePayers).values(
    effectivePayers.map((p) => ({
      expenseId: created.id,
      userId: p.userId,
      amountMinor: p.amountMinor,
    })),
  );

  const baseShares = allocateBaseSplitsMinor(
    splits.map((s) => s.shareMinor),
    baseAmountMinor,
  );

  await tx.insert(tripExpenseSplits).values(
    splits.map((split, index) => ({
      tripId,
      expenseId: created.id,
      userId: split.userId,
      shareMinor: split.shareMinor,
      baseShareMinor: baseShares[index] ?? 0,
      splitWeight: split.splitWeight,
    })),
  );

  await touchTripUpdatedAt(tx, tripId);
  await recordTripActivity(tx, {
    tripId,
    actorUserId: userId,
    actionType: "expense.created",
    entityType: "expense",
    entitySummary: `新增分帳支出「${created.title}」（${created.currency}）`,
    isPrivate: created.isPersonal,
  });
  return loadExpenseDetailById(tx, tripId, created.id, liveRatesToBase);
}

export async function createExpense(
  userId: string,
  tripId: string,
  rawInput: CreateExpenseInput,
  deps?: FxServiceDeps & NotificationDispatchOptions,
): Promise<ExpenseDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createExpenseSchema,
    rawInput,
    "支出資料格式無效",
  );
  const db = getDb();

  // Pre-fetch live rates outside DB transaction so external HTTP never holds a DB connection open
  const tripCtxPre = await resolveTripFinancialContext(db, tripId);
  const needLiveLookup =
    input.currency !== tripCtxPre.baseCurrency &&
    input.exchangeRateOverride === null &&
    input.exchangeRateMicros === undefined &&
    tripCtxPre.lockedFxRates?.[input.currency] === undefined;
  const liveSnapshot = needLiveLookup
    ? await fetchFrankfurterRates(tripCtxPre.baseCurrency, deps)
    : null;

  let pendingPushItems: PendingPushItem[] = [];
  const expense = await db.transaction(async (tx) => {
    const created = await insertExpenseInTx(tx, {
      userId,
      tripId,
      input,
      liveRatesToBase: liveSnapshot?.ratesToBase ?? null,
    });

    // Hard privacy guard: personal expenses MUST emit zero notifications and zero pushes.
    if (!created.isPersonal) {
      const ctx = await loadNotificationContext(tx, tripId, userId);
      const content = buildSanitizedNotificationContent({
        type: "expense_added",
        tripId,
        tripTitle: ctx.tripTitle,
        actorName: ctx.actorName,
        expenseTitle: created.title,
        source: created.kittyId ? "kitty_spend" : "expense",
      });
      const emitted = await emitTripNotifications({
        tripId,
        actorUserId: userId,
        ...content,
        tx,
      });
      pendingPushItems = emitted.pendingPushItems;
    }

    return created;
  });

  notifyPendingPushSafely(deps?.onPendingPush, pendingPushItems);
  return expense;
}

export async function updateExpense(
  userId: string,
  tripId: string,
  expenseId: string,
  rawInput: UpdateExpenseInput,
  deps?: FxServiceDeps,
): Promise<ExpenseDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateExpenseSchema,
    rawInput,
    "支出資料格式無效",
  );
  const db = getDb();

  const tripCtxPre = await resolveTripFinancialContext(db, tripId);
  const needLiveLookup =
    input.currency !== tripCtxPre.baseCurrency &&
    input.exchangeRateOverride === null &&
    input.exchangeRateMicros === undefined &&
    tripCtxPre.lockedFxRates?.[input.currency] === undefined;
  const liveSnapshot = needLiveLookup
    ? await fetchFrankfurterRates(tripCtxPre.baseCurrency, deps)
    : null;

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripExpenses)
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
      .limit(1);

    if (
      !existing ||
      (existing.isPersonal && existing.createdByUserId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
    }

    if (
      !existing.isPersonal &&
      input.isPersonal &&
      existing.createdByUserId !== userId
    ) {
      throw new AppError("FORBIDDEN", "僅原建立者可將此支出轉為純個人記帳");
    }

    const tripCtx = await resolveTripFinancialContext(tx, tripId);

    if (input.itineraryItemId) {
      await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
    }

    const [existingSplits, existingPayers] = await Promise.all([
      tx
        .select({ userId: tripExpenseSplits.userId })
        .from(tripExpenseSplits)
        .where(eq(tripExpenseSplits.expenseId, expenseId)),
      tx
        .select({ userId: expensePayers.userId })
        .from(expensePayers)
        .where(eq(expensePayers.expenseId, expenseId)),
    ]);

    const existingParticipants = new Set<string>([
      existing.paidByUserId,
      ...existingSplits.map((s) => s.userId),
      ...existingPayers.map((p) => p.userId),
    ]);
    const allowedUsers = await resolveAllowedUserIds(
      tx,
      tripId,
      existingParticipants,
    );

    const { primaryPaidByUserId, payers, splitMode, splits, grandTotalMinor } =
      resolveNormalizedPayersAndSplits(userId, input);

    const kittyOverride = await resolveKittyForExpense(
      tx,
      tripId,
      input,
      grandTotalMinor,
    );
    const effectivePrimaryPaidByUserId = kittyOverride
      ? kittyOverride.custodianUserId
      : primaryPaidByUserId;
    const effectivePayers = kittyOverride ? kittyOverride.payers : payers;

    for (const payer of effectivePayers) {
      if (!allowedUsers.has(payer.userId)) {
        throw new AppError("VALIDATION_ERROR", "付款人必須為此旅程的成員");
      }
    }
    for (const split of splits) {
      if (!allowedUsers.has(split.userId)) {
        throw new AppError("VALIDATION_ERROR", "所有分攤成員必須為此旅程的成員");
      }
    }

    const fxInfo = await resolveAndPersistExpenseFx({
      tx,
      tripId,
      currency: input.currency,
      baseCurrency: tripCtx.baseCurrency,
      tripLockedFxRates: tripCtx.lockedFxRates,
      inputOverrideRate: input.exchangeRateOverride,
      inputRateMicros: input.exchangeRateMicros,
      saveExchangeRate: input.saveExchangeRate,
      liveRatesToBase: liveSnapshot?.ratesToBase ?? null,
    });

    const baseAmountMinor =
      fxInfo.effectiveFxRate === null
        ? 0
        : fxInfo.exchangeRateMicros !== null &&
            fxInfo.exchangeRateOverride === null
          ? convertToBaseMinor(
              grandTotalMinor,
              input.currency,
              tripCtx.baseCurrency,
              fxInfo.exchangeRateMicros,
            )
          : convertMinorByRate(
              grandTotalMinor,
              input.currency,
              tripCtx.baseCurrency,
              fxInfo.effectiveFxRate,
            );

    await tx
      .update(tripExpenses)
      .set({
        itineraryItemId: input.itineraryItemId,
        kittyId: kittyOverride ? kittyOverride.kittyId : null,
        paidByUserId: effectivePrimaryPaidByUserId,
        title: input.title,
        category: input.category,
        expenseDate: input.expenseDate,
        currency: input.currency,
        amountMinor: input.amountMinor,
        taxOrServiceMinor: input.taxOrServiceMinor,
        exchangeRateMicros: fxInfo.exchangeRateMicros,
        exchangeRateOverride: fxInfo.exchangeRateOverride,
        baseAmountMinor,
        isPersonal: input.isPersonal,
        splitMode,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)));

    await Promise.all([
      tx.delete(expensePayers).where(eq(expensePayers.expenseId, expenseId)),
      tx
        .delete(tripExpenseSplits)
        .where(eq(tripExpenseSplits.expenseId, expenseId)),
    ]);

    await tx.insert(expensePayers).values(
      effectivePayers.map((p) => ({
        expenseId,
        userId: p.userId,
        amountMinor: p.amountMinor,
      })),
    );

    const baseShares = allocateBaseSplitsMinor(
      splits.map((s) => s.shareMinor),
      baseAmountMinor,
    );

    await tx.insert(tripExpenseSplits).values(
      splits.map((split, index) => ({
        tripId,
        expenseId,
        userId: split.userId,
        shareMinor: split.shareMinor,
        baseShareMinor: baseShares[index] ?? 0,
        splitWeight: split.splitWeight,
      })),
    );

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "expense.updated",
      entityType: "expense",
      entitySummary: `更新分帳支出「${input.title}」（${input.currency}）`,
      isPrivate: existing.isPersonal || input.isPersonal,
    });
    return loadExpenseDetailById(
      tx,
      tripId,
      expenseId,
      liveSnapshot?.ratesToBase ?? null,
    );
  });
}

export async function deleteExpense(
  userId: string,
  tripId: string,
  expenseId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: tripExpenses.id,
        title: tripExpenses.title,
        isPersonal: tripExpenses.isPersonal,
        createdByUserId: tripExpenses.createdByUserId,
      })
      .from(tripExpenses)
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
      .limit(1);

    if (
      !existing ||
      (existing.isPersonal && existing.createdByUserId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
    }

    await tx
      .delete(tripExpenses)
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "expense.deleted",
      entityType: "expense",
      entitySummary: `刪除分帳支出「${existing.title}」`,
      isPrivate: existing.isPersonal,
    });
    return { deletedId: existing.id };
  });
}

export async function upsertTripExchangeRate(
  userId: string,
  tripId: string,
  rawInput: UpsertExchangeRateInput,
): Promise<TripExchangeRateRecord> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    upsertExchangeRateSchema,
    rawInput,
    "匯率設定格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const tripCtx = await resolveTripFinancialContext(tx, tripId);
    if (input.currency === tripCtx.baseCurrency) {
      throw new AppError(
        "VALIDATION_ERROR",
        "無需為旅程基準貨幣設定匯率",
      );
    }

    const [saved] = await tx
      .insert(tripExchangeRates)
      .values({
        tripId,
        currency: input.currency,
        rateToBaseMicros: input.rateToBaseMicros,
      })
      .onConflictDoUpdate({
        target: [tripExchangeRates.tripId, tripExchangeRates.currency],
        set: {
          rateToBaseMicros: input.rateToBaseMicros,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (!saved) {
      throw new AppError("INTERNAL_ERROR", "儲存匯率失敗");
    }

    await syncLockedRateInTrip(
      tx,
      tripId,
      tripCtx.baseCurrency,
      tripCtx.lockedFxRates,
      input.currency,
      input.rateToBaseMicros / EXCHANGE_RATE_SCALE,
    );

    return saved;
  });
}

export async function listSettlements(
  userId: string,
  tripId: string,
): Promise<SettlementDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const rows = await db
    .select()
    .from(settlements)
    .where(eq(settlements.tripId, tripId))
    .orderBy(desc(settlements.settledAt), desc(settlements.createdAt));

  if (rows.length === 0) {
    return [];
  }

  const userIds = Array.from(
    new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId])),
  );
  const users = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, userIds));
  const userNameById = new Map(users.map((u) => [u.id, u.name]));

  return rows.map((r) => ({
    ...r,
    fromUserName: userNameById.get(r.fromUserId) ?? "已退出成員",
    toUserName: userNameById.get(r.toUserId) ?? "已退出成員",
  }));
}

export async function createSettlement(
  userId: string,
  tripId: string,
  rawInput: CreateSettlementInput,
): Promise<SettlementDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createSettlementSchema,
    rawInput,
    "銷帳紀錄格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existingSplits, existingPayers] = await Promise.all([
      tx
        .select({ userId: tripExpenseSplits.userId })
        .from(tripExpenseSplits)
        .where(eq(tripExpenseSplits.tripId, tripId)),
      tx
        .select({ userId: tripExpenses.paidByUserId })
        .from(tripExpenses)
        .where(eq(tripExpenses.tripId, tripId)),
    ]);

    const historicalParticipants = new Set<string>([
      ...existingSplits.map((s) => s.userId),
      ...existingPayers.map((p) => p.userId),
    ]);
    const allowedUsers = await resolveAllowedUserIds(
      tx,
      tripId,
      historicalParticipants,
    );

    if (!allowedUsers.has(input.fromUserId) || !allowedUsers.has(input.toUserId)) {
      throw new AppError("VALIDATION_ERROR", "還款雙方必須為此旅程的成員");
    }

    const settledAtDate = input.settledAt ? new Date(input.settledAt) : new Date();

    const [created] = await tx
      .insert(settlements)
      .values({
        tripId,
        fromUserId: input.fromUserId,
        toUserId: input.toUserId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        settledAt: settledAtDate,
        note: input.note,
        createdBy: userId,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立銷帳紀錄失敗");
    }

    const userRows = await tx
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, [created.fromUserId, created.toUserId]));
    const nameMap = new Map(userRows.map((u) => [u.id, u.name]));

    await touchTripUpdatedAt(tx, tripId);
    const fromName = nameMap.get(created.fromUserId) ?? "成員";
    const toName = nameMap.get(created.toUserId) ?? "成員";
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "settlement.created",
      entityType: "settlement",
      entitySummary: `記錄還款銷帳：${fromName} → ${toName}（${created.currency}）`,
    });

    return {
      ...created,
      fromUserName: nameMap.get(created.fromUserId) ?? "已退出成員",
      toUserName: nameMap.get(created.toUserId) ?? "已退出成員",
    };
  });
}

export async function deleteSettlement(
  userId: string,
  tripId: string,
  settlementId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(settlements)
      .where(
        and(eq(settlements.id, settlementId), eq(settlements.tripId, tripId)),
      )
      .returning({
        id: settlements.id,
        currency: settlements.currency,
      });

    if (!deleted) {
      throw new AppError("NOT_FOUND", "找不到指定的銷帳紀錄");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "settlement.deleted",
      entityType: "settlement",
      entitySummary: `撤銷一筆 ${deleted.currency} 還款銷帳紀錄`,
    });
    return { deletedId: deleted.id };
  });
}

export async function exportTripGroupExpensesCsv(
  userId: string,
  tripId: string,
  deps?: FxServiceDeps,
): Promise<{ filename: string; csv: string }> {
  const overview = await getTripExpensesOverview(userId, tripId, deps);
  const csv = buildGroupExpensesCsv({
    baseCurrency: overview.trip.baseCurrency,
    expenses: overview.expenses.filter((e) => !e.isPersonal),
  });

  const safeSlug = overview.trip.title
    .replaceAll(/[^\p{L}\p{N}_-]+/gu, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 48);

  return {
    filename: `tabi-${safeSlug || overview.trip.id}-expenses.csv`,
    csv,
  };
}
