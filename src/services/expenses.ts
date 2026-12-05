import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  itineraryItems,
  tripExchangeRates,
  tripExpenseSplits,
  tripExpenses,
  tripMembers,
  trips,
  user,
  type TripRole,
} from "@/db/schema";
import { convertToBaseMinor, EXCHANGE_RATE_SCALE } from "@/lib/money";
import {
  allocateBaseSplitsMinor,
  allocateEqualSplitMinor,
  computeTripSettlement,
  type TripSettlement,
} from "@/lib/settlement";
import {
  createExpenseSchema,
  updateExpenseSchema,
  upsertExchangeRateSchema,
  type CreateExpenseInput,
  type ParsedExpenseInput,
  type UpdateExpenseInput,
  type UpsertExchangeRateInput,
} from "@/lib/validations/expense";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";
import type { TripRecord } from "./trips";

export type TripExchangeRateRecord = typeof tripExchangeRates.$inferSelect;
export type TripExpenseRow = typeof tripExpenses.$inferSelect;
export type TripExpenseSplitRow = typeof tripExpenseSplits.$inferSelect;

export interface ExpenseSplitDetail {
  id: string;
  userId: string;
  userName: string;
  shareMinor: number;
  baseShareMinor: number;
}

export interface ExpenseDetail {
  id: string;
  tripId: string;
  itineraryItemId: string | null;
  itineraryItemTitle: string | null;
  paidByUserId: string;
  paidByUserName: string;
  createdByUserId: string;
  title: string;
  category: TripExpenseRow["category"];
  expenseDate: string;
  currency: string;
  amountMinor: number;
  exchangeRateMicros: number;
  baseAmountMinor: number;
  splitMode: TripExpenseRow["splitMode"];
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  splits: ExpenseSplitDetail[];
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
  expenses: ExpenseDetail[];
  totalBaseMinor: number;
  subtotalsByCurrency: CurrencySubtotal[];
  settlement: TripSettlement;
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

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

async function resolveTripBaseCurrency(
  tx: DbExecutor,
  tripId: string,
): Promise<string> {
  const [trip] = await tx
    .select({ baseCurrency: trips.baseCurrency })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return trip.baseCurrency;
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

async function resolveEffectiveExchangeRateMicros(params: {
  tx: DbExecutor;
  tripId: string;
  currency: string;
  baseCurrency: string;
  inputRateMicros?: number;
  saveExchangeRate: boolean;
}): Promise<number> {
  if (params.currency === params.baseCurrency) {
    return EXCHANGE_RATE_SCALE;
  }

  let effectiveRate = params.inputRateMicros;

  if (effectiveRate === undefined) {
    const [saved] = await params.tx
      .select({ rateToBaseMicros: tripExchangeRates.rateToBaseMicros })
      .from(tripExchangeRates)
      .where(
        and(
          eq(tripExchangeRates.tripId, params.tripId),
          eq(tripExchangeRates.currency, params.currency),
        ),
      )
      .limit(1);

    if (!saved) {
      throw new AppError(
        "VALIDATION_ERROR",
        `請填寫 ${params.currency} 兌 ${params.baseCurrency} 的匯率`,
      );
    }
    effectiveRate = saved.rateToBaseMicros;
  } else if (params.saveExchangeRate) {
    await params.tx
      .insert(tripExchangeRates)
      .values({
        tripId: params.tripId,
        currency: params.currency,
        rateToBaseMicros: effectiveRate,
      })
      .onConflictDoUpdate({
        target: [tripExchangeRates.tripId, tripExchangeRates.currency],
        set: {
          rateToBaseMicros: effectiveRate,
          updatedAt: new Date(),
        },
      });
  }

  return effectiveRate;
}

function buildSplitAmounts(
  input: ParsedExpenseInput,
  baseAmountMinor: number,
): Array<{ userId: string; shareMinor: number; baseShareMinor: number }> {
  const shareMinors =
    input.splitMode === "equal"
      ? allocateEqualSplitMinor(input.amountMinor, input.splits.length)
      : input.splits.map((s) => s.shareMinor ?? 0);

  const baseShares = allocateBaseSplitsMinor(shareMinors, baseAmountMinor);

  return input.splits.map((split, index) => ({
    userId: split.userId,
    shareMinor: shareMinors[index] ?? 0,
    baseShareMinor: baseShares[index] ?? 0,
  }));
}

async function loadExpenseDetailById(
  tx: DbExecutor,
  tripId: string,
  expenseId: string,
): Promise<ExpenseDetail> {
  const [expenseRow] = await tx
    .select()
    .from(tripExpenses)
    .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
    .limit(1);

  if (!expenseRow) {
    throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
  }

  const [splitRows, payerRows, linkedItems] = await Promise.all([
    tx
      .select({
        id: tripExpenseSplits.id,
        userId: tripExpenseSplits.userId,
        userName: user.name,
        shareMinor: tripExpenseSplits.shareMinor,
        baseShareMinor: tripExpenseSplits.baseShareMinor,
      })
      .from(tripExpenseSplits)
      .innerJoin(user, eq(tripExpenseSplits.userId, user.id))
      .where(eq(tripExpenseSplits.expenseId, expenseId)),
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
  ]);

  return {
    ...expenseRow,
    itineraryItemTitle: linkedItems[0]?.title ?? null,
    paidByUserName: payerRows[0]?.name ?? "已退出成員",
    splits: splitRows,
  };
}

export async function getTripExpensesOverview(
  userId: string,
  tripId: string,
): Promise<TripExpensesOverview> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  const [
    [trip],
    memberRows,
    itemRows,
    rateRows,
    expenseRows,
    splitRows,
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
      .where(eq(tripExpenses.tripId, tripId))
      .orderBy(
        desc(tripExpenses.expenseDate),
        desc(tripExpenses.createdAt),
      ),
    db
      .select({
        id: tripExpenseSplits.id,
        expenseId: tripExpenseSplits.expenseId,
        userId: tripExpenseSplits.userId,
        userName: user.name,
        shareMinor: tripExpenseSplits.shareMinor,
        baseShareMinor: tripExpenseSplits.baseShareMinor,
      })
      .from(tripExpenseSplits)
      .innerJoin(user, eq(tripExpenseSplits.userId, user.id))
      .where(eq(tripExpenseSplits.tripId, tripId)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const itemTitleById = new Map(itemRows.map((item) => [item.id, item.title]));
  const splitsByExpenseId = new Map<string, ExpenseSplitDetail[]>();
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
    });
    splitsByExpenseId.set(row.expenseId, list);
  }

  let totalBaseMinor = 0;
  const currencyMap = new Map<string, number>();

  const expenses: ExpenseDetail[] = expenseRows.map(
    ({ expense, paidByUserName }) => {
      extraUserNames[expense.paidByUserId] = paidByUserName;
      totalBaseMinor += expense.baseAmountMinor;
      currencyMap.set(
        expense.currency,
        (currencyMap.get(expense.currency) ?? 0) + expense.amountMinor,
      );

      return {
        ...expense,
        itineraryItemTitle: expense.itineraryItemId
          ? (itemTitleById.get(expense.itineraryItemId) ?? null)
          : null,
        paidByUserName,
        splits: splitsByExpenseId.get(expense.id) ?? [],
      };
    },
  );

  const subtotalsByCurrency: CurrencySubtotal[] = Array.from(
    currencyMap.entries(),
  )
    .map(([currency, totalMinor]) => ({ currency, totalMinor }))
    .sort((a, b) => a.currency.localeCompare(b.currency));

  const settlement = computeTripSettlement({
    members: memberRows.map((m) => ({
      userId: m.userId,
      userName: m.userName,
    })),
    expenses: expenses.map((e) => ({
      paidByUserId: e.paidByUserId,
      baseAmountMinor: e.baseAmountMinor,
      splits: e.splits.map((s) => ({
        userId: s.userId,
        baseShareMinor: s.baseShareMinor,
      })),
    })),
    extraUserNames,
  });

  return {
    trip,
    role: membership.role,
    members: memberRows,
    itineraryItems: itemRows,
    exchangeRates: rateRows,
    expenses,
    totalBaseMinor,
    subtotalsByCurrency,
    settlement,
  };
}

export async function createExpense(
  userId: string,
  tripId: string,
  rawInput: CreateExpenseInput,
): Promise<ExpenseDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createExpenseSchema,
    rawInput,
    "支出資料格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const baseCurrency = await resolveTripBaseCurrency(tx, tripId);

    if (input.itineraryItemId) {
      await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
    }

    const allowedUsers = await resolveAllowedUserIds(tx, tripId, new Set());
    if (!allowedUsers.has(input.paidByUserId)) {
      throw new AppError("VALIDATION_ERROR", "付款人必須為此旅程的成員");
    }
    for (const split of input.splits) {
      if (!allowedUsers.has(split.userId)) {
        throw new AppError("VALIDATION_ERROR", "所有分攤成員必須為此旅程的成員");
      }
    }

    const effectiveRateMicros = await resolveEffectiveExchangeRateMicros({
      tx,
      tripId,
      currency: input.currency,
      baseCurrency,
      inputRateMicros: input.exchangeRateMicros,
      saveExchangeRate: input.saveExchangeRate,
    });

    const baseAmountMinor = convertToBaseMinor(
      input.amountMinor,
      input.currency,
      baseCurrency,
      effectiveRateMicros,
    );

    const [created] = await tx
      .insert(tripExpenses)
      .values({
        tripId,
        itineraryItemId: input.itineraryItemId,
        paidByUserId: input.paidByUserId,
        createdByUserId: userId,
        title: input.title,
        category: input.category,
        expenseDate: input.expenseDate,
        currency: input.currency,
        amountMinor: input.amountMinor,
        exchangeRateMicros: effectiveRateMicros,
        baseAmountMinor,
        splitMode: input.splitMode,
        notes: input.notes,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立支出紀錄失敗");
    }

    const allocatedSplits = buildSplitAmounts(input, baseAmountMinor);
    await tx.insert(tripExpenseSplits).values(
      allocatedSplits.map((split) => ({
        tripId,
        expenseId: created.id,
        userId: split.userId,
        shareMinor: split.shareMinor,
        baseShareMinor: split.baseShareMinor,
      })),
    );

    await touchTripUpdatedAt(tx, tripId);
    return loadExpenseDetailById(tx, tripId, created.id);
  });
}

export async function updateExpense(
  userId: string,
  tripId: string,
  expenseId: string,
  rawInput: UpdateExpenseInput,
): Promise<ExpenseDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateExpenseSchema,
    rawInput,
    "支出資料格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripExpenses)
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
    }

    const baseCurrency = await resolveTripBaseCurrency(tx, tripId);

    if (input.itineraryItemId) {
      await assertItineraryItemOwned(tx, tripId, input.itineraryItemId);
    }

    const existingSplits = await tx
      .select({ userId: tripExpenseSplits.userId })
      .from(tripExpenseSplits)
      .where(eq(tripExpenseSplits.expenseId, expenseId));

    const existingParticipants = new Set<string>([
      existing.paidByUserId,
      ...existingSplits.map((s) => s.userId),
    ]);
    const allowedUsers = await resolveAllowedUserIds(
      tx,
      tripId,
      existingParticipants,
    );

    if (!allowedUsers.has(input.paidByUserId)) {
      throw new AppError("VALIDATION_ERROR", "付款人必須為此旅程的成員");
    }
    for (const split of input.splits) {
      if (!allowedUsers.has(split.userId)) {
        throw new AppError("VALIDATION_ERROR", "所有分攤成員必須為此旅程的成員");
      }
    }

    const effectiveRateMicros = await resolveEffectiveExchangeRateMicros({
      tx,
      tripId,
      currency: input.currency,
      baseCurrency,
      inputRateMicros: input.exchangeRateMicros,
      saveExchangeRate: input.saveExchangeRate,
    });

    const baseAmountMinor = convertToBaseMinor(
      input.amountMinor,
      input.currency,
      baseCurrency,
      effectiveRateMicros,
    );

    await tx
      .update(tripExpenses)
      .set({
        itineraryItemId: input.itineraryItemId,
        paidByUserId: input.paidByUserId,
        title: input.title,
        category: input.category,
        expenseDate: input.expenseDate,
        currency: input.currency,
        amountMinor: input.amountMinor,
        exchangeRateMicros: effectiveRateMicros,
        baseAmountMinor,
        splitMode: input.splitMode,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)));

    await tx
      .delete(tripExpenseSplits)
      .where(eq(tripExpenseSplits.expenseId, expenseId));

    const allocatedSplits = buildSplitAmounts(input, baseAmountMinor);
    await tx.insert(tripExpenseSplits).values(
      allocatedSplits.map((split) => ({
        tripId,
        expenseId,
        userId: split.userId,
        shareMinor: split.shareMinor,
        baseShareMinor: split.baseShareMinor,
      })),
    );

    await touchTripUpdatedAt(tx, tripId);
    return loadExpenseDetailById(tx, tripId, expenseId);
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
    const [deleted] = await tx
      .delete(tripExpenses)
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.tripId, tripId)))
      .returning({ id: tripExpenses.id });

    if (!deleted) {
      throw new AppError("NOT_FOUND", "找不到指定的支出紀錄");
    }

    await touchTripUpdatedAt(tx, tripId);
    return { deletedId: deleted.id };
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
    const baseCurrency = await resolveTripBaseCurrency(tx, tripId);
    if (input.currency === baseCurrency) {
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

    await touchTripUpdatedAt(tx, tripId);
    return saved;
  });
}
