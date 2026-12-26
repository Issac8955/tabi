import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  shoppingItems,
  tripExchangeRates,
  tripExpenses,
  tripMembers,
  trips,
  user,
  type TripRole,
} from "@/db/schema";
import {
  buildShoppingExpenseTitleAndNote,
  inferDefaultShoppingCurrency,
  resolveShoppingConversionAmountMinor,
  resolveShoppingExpenseIsPersonal,
} from "@/lib/shopping";
import { createExpenseSchema } from "@/lib/validations/expense";
import {
  convertShoppingItemToExpenseSchema,
  createShoppingItemSchema,
  updateShoppingItemSchema,
  type ConvertShoppingItemToExpenseInput,
  type CreateShoppingItemInput,
  type UpdateShoppingItemInput,
} from "@/lib/validations/shopping";
import { getTodayIsoInTimezone } from "@/lib/weather";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import {
  insertExpenseInTx,
  type ExpenseDetail,
  type ExpenseParticipantOption,
} from "./expenses";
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
import type { TripRecord } from "./trips";

export type ShoppingItemRow = typeof shoppingItems.$inferSelect;

export interface ShoppingItemDetail extends ShoppingItemRow {
  ownerName: string;
  linkedExpenseExists: boolean;
}

export interface TripShoppingOverview {
  trip: TripRecord;
  role: TripRole;
  currentUserId: string;
  defaultCurrency: string;
  members: ExpenseParticipantOption[];
  lockedFxRates: Record<string, number>;
  items: ShoppingItemDetail[];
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

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const obj = error as { code?: unknown; cause?: unknown };
  if (obj.code === "23505") {
    return true;
  }
  if (obj.cause && typeof obj.cause === "object") {
    return (obj.cause as { code?: unknown }).code === "23505";
  }
  return false;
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

async function loadShoppingItemDetail(
  tx: DbExecutor,
  tripId: string,
  itemId: string,
): Promise<ShoppingItemDetail> {
  const [row] = await tx
    .select({
      item: shoppingItems,
      ownerName: user.name,
      linkedExpenseId: tripExpenses.id,
    })
    .from(shoppingItems)
    .innerJoin(user, eq(shoppingItems.ownerUserId, user.id))
    .leftJoin(tripExpenses, eq(shoppingItems.linkedExpenseId, tripExpenses.id))
    .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的購物項目");
  }

  return {
    ...row.item,
    ownerName: row.ownerName,
    linkedExpenseExists: Boolean(row.linkedExpenseId),
  };
}

export async function getTripShoppingList(
  userId: string,
  tripId: string,
): Promise<TripShoppingOverview> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [[trip], itemRows, memberRows, rateRows] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select({
        item: shoppingItems,
        ownerName: user.name,
        linkedExpenseId: tripExpenses.id,
      })
      .from(shoppingItems)
      .innerJoin(user, eq(shoppingItems.ownerUserId, user.id))
      .leftJoin(tripExpenses, eq(shoppingItems.linkedExpenseId, tripExpenses.id))
      .where(
        and(
          eq(shoppingItems.tripId, tripId),
          or(
            eq(shoppingItems.scope, "shared"),
            and(
              eq(shoppingItems.scope, "personal"),
              eq(shoppingItems.ownerUserId, userId),
            ),
          ),
        ),
      )
      .orderBy(asc(shoppingItems.sortOrder), asc(shoppingItems.createdAt)),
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
        currency: tripExchangeRates.currency,
        rateToBaseMicros: tripExchangeRates.rateToBaseMicros,
      })
      .from(tripExchangeRates)
      .where(eq(tripExchangeRates.tripId, tripId)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  return {
    trip,
    role: membership.role,
    currentUserId: userId,
    defaultCurrency: inferDefaultShoppingCurrency(
      trip.timezone,
      trip.baseCurrency,
    ),
    members: memberRows,
    lockedFxRates: mergeTripLockedRates(
      trip.lockedFxRates,
      rateRows,
      trip.baseCurrency,
    ),
    items: itemRows.map((row) => ({
      ...row.item,
      ownerName: row.ownerName,
      linkedExpenseExists: Boolean(row.linkedExpenseId),
    })),
  };
}

export async function createShoppingItem(
  userId: string,
  tripId: string,
  rawInput: CreateShoppingItemInput,
): Promise<ShoppingItemDetail> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const input = parseWithSchema(
    createShoppingItemSchema,
    rawInput,
    "購物項目資料格式無效",
  );

  if (
    input.scope === "shared" &&
    membership.role !== "owner" &&
    membership.role !== "editor"
  ) {
    throw new AppError("FORBIDDEN", "檢視者無法新增團隊共用採購項目");
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const [maxSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${shoppingItems.sortOrder}), -1)::int`,
      })
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.tripId, tripId),
          eq(shoppingItems.scope, input.scope),
          ...(input.scope === "personal"
            ? [eq(shoppingItems.ownerUserId, userId)]
            : []),
        ),
      );

    const nextSortOrder = (maxSortRow?.maxSort ?? -1) + 1;

    const [created] = await tx
      .insert(shoppingItems)
      .values({
        tripId,
        ownerUserId: userId,
        scope: input.scope,
        title: input.title,
        targetStore: input.targetStore,
        recipientName: input.recipientName,
        currency: input.currency,
        budgetMinor: input.budgetMinor,
        actualMinor: input.actualMinor,
        quantity: input.quantity,
        taxFreeEligible: input.taxFreeEligible,
        status: input.status,
        note: input.note,
        sortOrder: nextSortOrder,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立購物項目失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "shopping.created",
      entityType: "shopping",
      entitySummary: `新增團隊採購項目「${created.title}」`,
      isPrivate: created.scope === "personal",
    });
    return loadShoppingItemDetail(tx, tripId, created.id);
  });
}

export async function updateShoppingItem(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: UpdateShoppingItemInput,
): Promise<ShoppingItemDetail> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const input = parseWithSchema(
    updateShoppingItemSchema,
    rawInput,
    "購物項目更新資料格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(shoppingItems)
      .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)))
      .limit(1);

    if (
      !existing ||
      (existing.scope === "personal" && existing.ownerUserId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的購物項目");
    }

    const canEditShared =
      membership.role === "owner" || membership.role === "editor";
    if (existing.scope === "shared" && !canEditShared) {
      throw new AppError("FORBIDDEN", "檢視者無法編輯團隊共用採購項目");
    }
    if (input.scope === "shared" && !canEditShared) {
      throw new AppError("FORBIDDEN", "檢視者無法將項目轉為團隊共用採購");
    }
    if (
      input.scope !== undefined &&
      input.scope !== existing.scope &&
      existing.linkedExpenseId !== null
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "已轉入分帳的購物項目不可變更個人／共用歸屬",
      );
    }

    // One-way snapshot rule: updating `actualMinor` or other shopping fields
    // MUST NOT modify any already-linked `trip_expenses` record.
    await tx
      .update(shoppingItems)
      .set({
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.targetStore !== undefined
          ? { targetStore: input.targetStore }
          : {}),
        ...(input.recipientName !== undefined
          ? { recipientName: input.recipientName }
          : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.budgetMinor !== undefined
          ? { budgetMinor: input.budgetMinor }
          : {}),
        ...(input.actualMinor !== undefined
          ? { actualMinor: input.actualMinor }
          : {}),
        ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
        ...(input.taxFreeEligible !== undefined
          ? { taxFreeEligible: input.taxFreeEligible }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)),
      );

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "shopping.updated",
      entityType: "shopping",
      entitySummary: `更新團隊採購項目「${input.title ?? existing.title}」`,
      isPrivate: existing.scope === "personal" || input.scope === "personal",
    });
    return loadShoppingItemDetail(tx, tripId, itemId);
  });
}

export async function deleteShoppingItem(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ deletedId: string }> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(shoppingItems)
      .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)))
      .limit(1);

    if (
      !existing ||
      (existing.scope === "personal" && existing.ownerUserId !== userId)
    ) {
      throw new AppError("NOT_FOUND", "找不到指定的購物項目");
    }

    if (
      existing.scope === "shared" &&
      membership.role !== "owner" &&
      membership.role !== "editor"
    ) {
      throw new AppError("FORBIDDEN", "檢視者無法刪除團隊共用採購項目");
    }

    await tx
      .delete(shoppingItems)
      .where(
        and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)),
      );

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "shopping.deleted",
      entityType: "shopping",
      entitySummary: `刪除團隊採購項目「${existing.title}」`,
      isPrivate: existing.scope === "personal",
    });
    return { deletedId: existing.id };
  });
}

export async function convertShoppingItemToExpense(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: ConvertShoppingItemToExpenseInput = {},
  deps?: FxServiceDeps & NotificationDispatchOptions,
): Promise<{ item: ShoppingItemDetail; expense: ExpenseDetail }> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const input = parseWithSchema(
    convertShoppingItemToExpenseSchema,
    rawInput,
    "轉入分帳參數格式無效",
  );
  const db = getDb();

  // Pre-fetch trip context & optional Frankfurter rate outside DB transaction
  const [[tripPre], [itemPre], legacyRateRows] = await Promise.all([
    db
      .select({
        baseCurrency: trips.baseCurrency,
        lockedFxRates: trips.lockedFxRates,
        timezone: trips.timezone,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1),
    db
      .select({
        currency: shoppingItems.currency,
        scope: shoppingItems.scope,
        ownerUserId: shoppingItems.ownerUserId,
      })
      .from(shoppingItems)
      .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)))
      .limit(1),
    db
      .select({
        currency: tripExchangeRates.currency,
        rateToBaseMicros: tripExchangeRates.rateToBaseMicros,
      })
      .from(tripExchangeRates)
      .where(eq(tripExchangeRates.tripId, tripId)),
  ]);

  if (!tripPre) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  if (
    !itemPre ||
    (itemPre.scope === "personal" && itemPre.ownerUserId !== userId)
  ) {
    throw new AppError("NOT_FOUND", "找不到指定的購物項目");
  }

  const lockedMap = mergeTripLockedRates(
    tripPre.lockedFxRates,
    legacyRateRows,
    tripPre.baseCurrency,
  );
  const needLiveLookup =
    itemPre.currency !== tripPre.baseCurrency &&
    input.exchangeRateOverride === null &&
    lockedMap[itemPre.currency] === undefined;

  const liveSnapshot = needLiveLookup
    ? await fetchFrankfurterRates(tripPre.baseCurrency, deps)
    : null;

  let pendingPushItems: PendingPushItem[] = [];
  try {
    const result = await db.transaction(async (tx) => {
      const [lockedItem] = await tx
        .select()
        .from(shoppingItems)
        .where(
          and(eq(shoppingItems.id, itemId), eq(shoppingItems.tripId, tripId)),
        )
        .for("update");

      if (
        !lockedItem ||
        (lockedItem.scope === "personal" && lockedItem.ownerUserId !== userId)
      ) {
        throw new AppError("NOT_FOUND", "找不到指定的購物項目");
      }

      if (
        lockedItem.scope === "shared" &&
        membership.role !== "owner" &&
        membership.role !== "editor"
      ) {
        throw new AppError("FORBIDDEN", "檢視者無法將團隊共用項目轉入分帳");
      }

      if (lockedItem.linkedExpenseId !== null) {
        throw new AppError("CONFLICT", "此購物項目已轉入分帳，請勿重複操作");
      }

      const resolvedAmountMinor = resolveShoppingConversionAmountMinor({
        overrideAmountMinor: input.amountMinor,
        actualMinor: lockedItem.actualMinor,
        budgetMinor: lockedItem.budgetMinor,
      });

      if (resolvedAmountMinor === null) {
        throw new AppError(
          "VALIDATION_ERROR",
          "請先填寫大於 0 的實買金額或預算金額再轉入分帳",
        );
      }

      const isPersonalExpense = resolveShoppingExpenseIsPersonal({
        scope: lockedItem.scope,
        recipientName: lockedItem.recipientName,
        requestedIsPersonal: input.isPersonal,
      });

      const { title, notes } = buildShoppingExpenseTitleAndNote({
        title: lockedItem.title,
        quantity: lockedItem.quantity,
        targetStore: lockedItem.targetStore,
        recipientName: lockedItem.recipientName,
        taxFreeEligible: lockedItem.taxFreeEligible,
        note: lockedItem.note,
        extraNote: input.note,
      });

      const expenseDate =
        input.expenseDate ?? getTodayIsoInTimezone(tripPre.timezone);

      let splits = input.splits;
      if (!isPersonalExpense && (!splits || splits.length === 0)) {
        const members = await tx
          .select({ userId: tripMembers.userId })
          .from(tripMembers)
          .where(eq(tripMembers.tripId, tripId))
          .orderBy(asc(tripMembers.createdAt));

        splits = members.map((m) => ({ userId: m.userId }));
      }

      const expenseInput = createExpenseSchema.parse({
        title,
        category: "shopping",
        expenseDate,
        isPersonal: isPersonalExpense,
        paidByUserId:
          isPersonalExpense || input.payers?.length
            ? input.paidByUserId
            : (input.paidByUserId ?? userId),
        ...(input.payers ? { payers: input.payers } : {}),
        currency: lockedItem.currency,
        amountMinor: resolvedAmountMinor,
        taxOrServiceMinor: input.taxOrServiceMinor,
        exchangeRateOverride: input.exchangeRateOverride,
        saveExchangeRate: false,
        splitMode: isPersonalExpense ? "equal" : input.splitMode,
        splits: isPersonalExpense ? [] : splits,
        notes,
      });

      const expense = await insertExpenseInTx(tx, {
        userId,
        tripId,
        input: expenseInput,
        liveRatesToBase: liveSnapshot?.ratesToBase ?? null,
      });

      const [bound] = await tx
        .update(shoppingItems)
        .set({
          linkedExpenseId: expense.id,
          actualMinor: resolvedAmountMinor,
          status: "purchased",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(shoppingItems.id, itemId),
            eq(shoppingItems.tripId, tripId),
            isNull(shoppingItems.linkedExpenseId),
          ),
        )
        .returning({ id: shoppingItems.id });

      if (!bound) {
        throw new AppError("CONFLICT", "此購物項目已轉入分帳，請勿重複操作");
      }

      const item = await loadShoppingItemDetail(tx, tripId, itemId);

      // Hard privacy guard: personal expenses MUST emit zero notifications and zero pushes.
      if (!expense.isPersonal) {
        const ctx = await loadNotificationContext(tx, tripId, userId);
        const content = buildSanitizedNotificationContent({
          type: "expense_added",
          tripId,
          tripTitle: ctx.tripTitle,
          actorName: ctx.actorName,
          expenseTitle: expense.title,
          source: expense.kittyId ? "kitty_spend" : "expense",
        });
        const emitted = await emitTripNotifications({
          tripId,
          actorUserId: userId,
          ...content,
          tx,
        });
        pendingPushItems = emitted.pendingPushItems;
      }

      return { item, expense };
    });

    notifyPendingPushSafely(deps?.onPendingPush, pendingPushItems);
    return result;
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new AppError("CONFLICT", "此購物項目已轉入分帳，請勿重複操作");
    }
    throw error;
  }
}
