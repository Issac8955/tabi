import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  cashKitties,
  cashKittyContributions,
  tripExpenses,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import {
  createCashKittyContributionSchema,
  createCashKittySchema,
  updateCashKittySchema,
  type CreateCashKittyContributionInput,
  type CreateCashKittyInput,
  type UpdateCashKittyInput,
} from "@/lib/validations/cash-kitty";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import {
  buildSanitizedNotificationContent,
  emitTripNotifications,
  loadNotificationContext,
  notifyPendingPushSafely,
  type NotificationDispatchOptions,
} from "./notifications";
import { requireTripRole } from "./permissions";
import type { PendingPushItem } from "./push";

export type CashKittyRow = typeof cashKitties.$inferSelect;
export type CashKittyContributionRow = typeof cashKittyContributions.$inferSelect;

export interface CashKittyContributionDetail extends CashKittyContributionRow {
  contributorName: string;
}

export interface CashKittyDetail extends CashKittyRow {
  custodianName: string;
  totalContributedMinor: number;
  totalSpentMinor: number;
  balanceMinor: number;
  isOverdrawn: boolean;
  expenseCount: number;
  contributions: CashKittyContributionDetail[];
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

async function assertTripMemberUser(
  tx: DbExecutor,
  tripId: string,
  targetUserId: string,
  message: string,
): Promise<void> {
  const [member] = await tx
    .select({ userId: tripMembers.userId })
    .from(tripMembers)
    .where(
      and(
        eq(tripMembers.tripId, tripId),
        eq(tripMembers.userId, targetUserId),
      ),
    )
    .limit(1);

  if (!member) {
    throw new AppError("VALIDATION_ERROR", message);
  }
}

export async function loadTripCashKittiesInTx(
  tx: DbExecutor,
  tripId: string,
): Promise<CashKittyDetail[]> {
  const kitties = await tx
    .select()
    .from(cashKitties)
    .where(eq(cashKitties.tripId, tripId))
    .orderBy(asc(cashKitties.createdAt), asc(cashKitties.id));

  if (kitties.length === 0) {
    return [];
  }

  const [contributions, kittyExpenses] = await Promise.all([
    tx
      .select()
      .from(cashKittyContributions)
      .where(eq(cashKittyContributions.tripId, tripId))
      .orderBy(
        desc(cashKittyContributions.contributedAt),
        desc(cashKittyContributions.createdAt),
      ),
    tx
      .select({
        kittyId: tripExpenses.kittyId,
        amountMinor: tripExpenses.amountMinor,
        taxOrServiceMinor: tripExpenses.taxOrServiceMinor,
      })
      .from(tripExpenses)
      .where(eq(tripExpenses.tripId, tripId)),
  ]);

  const userIds = Array.from(
    new Set([
      ...kitties.map((k) => k.custodianUserId),
      ...contributions.map((c) => c.contributorUserId),
    ]),
  );

  const userRows =
    userIds.length > 0
      ? await tx
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, userIds))
      : [];
  const nameByUserId = new Map(userRows.map((u) => [u.id, u.name]));

  const contribsByKitty = new Map<string, CashKittyContributionDetail[]>();
  const contributedSumByKitty = new Map<string, number>();

  for (const c of contributions) {
    const list = contribsByKitty.get(c.kittyId) ?? [];
    list.push({
      ...c,
      contributorName: nameByUserId.get(c.contributorUserId) ?? "已退出成員",
    });
    contribsByKitty.set(c.kittyId, list);
    contributedSumByKitty.set(
      c.kittyId,
      (contributedSumByKitty.get(c.kittyId) ?? 0) + c.amountMinor,
    );
  }

  const spentSumByKitty = new Map<string, number>();
  const expenseCountByKitty = new Map<string, number>();

  for (const exp of kittyExpenses) {
    if (!exp.kittyId) continue;
    const grandTotal = exp.amountMinor + exp.taxOrServiceMinor;
    spentSumByKitty.set(
      exp.kittyId,
      (spentSumByKitty.get(exp.kittyId) ?? 0) + grandTotal,
    );
    expenseCountByKitty.set(
      exp.kittyId,
      (expenseCountByKitty.get(exp.kittyId) ?? 0) + 1,
    );
  }

  return kitties.map((kitty) => {
    const totalContributedMinor = contributedSumByKitty.get(kitty.id) ?? 0;
    const totalSpentMinor = spentSumByKitty.get(kitty.id) ?? 0;
    const balanceMinor = totalContributedMinor - totalSpentMinor;

    return {
      ...kitty,
      custodianName: nameByUserId.get(kitty.custodianUserId) ?? "已退出成員",
      totalContributedMinor,
      totalSpentMinor,
      balanceMinor,
      isOverdrawn: balanceMinor < 0,
      expenseCount: expenseCountByKitty.get(kitty.id) ?? 0,
      contributions: contribsByKitty.get(kitty.id) ?? [],
    };
  });
}

export async function listTripCashKitties(
  userId: string,
  tripId: string,
): Promise<CashKittyDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();
  return loadTripCashKittiesInTx(db, tripId);
}

export async function createCashKitty(
  userId: string,
  tripId: string,
  rawInput: CreateCashKittyInput,
): Promise<CashKittyDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createCashKittySchema,
    rawInput,
    "公數現金袋格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await assertTripMemberUser(
      tx,
      tripId,
      input.custodianUserId,
      "保管人必須為此旅程的成員",
    );

    const [created] = await tx
      .insert(cashKitties)
      .values({
        tripId,
        name: input.name,
        currency: input.currency,
        custodianUserId: input.custodianUserId,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立公數現金袋失敗");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "kitty.created",
      entityType: "expense",
      entitySummary: `建立公數現金袋「${created.name}」（${created.currency}）`,
    });

    const all = await loadTripCashKittiesInTx(tx, tripId);
    const detail = all.find((k) => k.id === created.id);
    if (!detail) {
      throw new AppError("INTERNAL_ERROR", "載入公數現金袋明細失敗");
    }
    return detail;
  });
}

export async function updateCashKitty(
  userId: string,
  tripId: string,
  kittyId: string,
  rawInput: UpdateCashKittyInput,
): Promise<CashKittyDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateCashKittySchema,
    rawInput,
    "公數現金袋更新格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(cashKitties)
      .where(and(eq(cashKitties.id, kittyId), eq(cashKitties.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的公數現金袋");
    }

    if (input.currency !== undefined && input.currency !== existing.currency) {
      throw new AppError(
        "VALIDATION_ERROR",
        "公數現金袋建立後不可變更幣種，請另建新現金袋",
      );
    }

    if (input.custodianUserId !== undefined) {
      await assertTripMemberUser(
        tx,
        tripId,
        input.custodianUserId,
        "保管人必須為此旅程的成員",
      );
    }

    await tx
      .update(cashKitties)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.custodianUserId !== undefined
          ? { custodianUserId: input.custodianUserId }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(cashKitties.id, kittyId), eq(cashKitties.tripId, tripId)));

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    const all = await loadTripCashKittiesInTx(tx, tripId);
    const detail = all.find((k) => k.id === kittyId);
    if (!detail) {
      throw new AppError("NOT_FOUND", "找不到指定的公數現金袋");
    }
    return detail;
  });
}

export async function deleteCashKitty(
  userId: string,
  tripId: string,
  kittyId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(cashKitties)
      .where(and(eq(cashKitties.id, kittyId), eq(cashKitties.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的公數現金袋");
    }

    const [[hasContrib], [hasExpense]] = await Promise.all([
      tx
        .select({ id: cashKittyContributions.id })
        .from(cashKittyContributions)
        .where(
          and(
            eq(cashKittyContributions.kittyId, kittyId),
            eq(cashKittyContributions.tripId, tripId),
          ),
        )
        .limit(1),
      tx
        .select({ id: tripExpenses.id })
        .from(tripExpenses)
        .where(
          and(eq(tripExpenses.kittyId, kittyId), eq(tripExpenses.tripId, tripId)),
        )
        .limit(1),
    ]);

    if (hasContrib || hasExpense) {
      throw new AppError(
        "CONFLICT",
        "此公數現金袋已有注資或支出流水，禁止直接刪除",
      );
    }

    await tx
      .delete(cashKitties)
      .where(and(eq(cashKitties.id, kittyId), eq(cashKitties.tripId, tripId)));

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "kitty.deleted",
      entityType: "expense",
      entitySummary: `刪除空白公數現金袋「${existing.name}」`,
    });

    return { deletedId: existing.id };
  });
}

export async function createCashKittyContribution(
  userId: string,
  tripId: string,
  kittyId: string,
  rawInput: CreateCashKittyContributionInput,
  options?: NotificationDispatchOptions,
): Promise<CashKittyContributionDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createCashKittyContributionSchema,
    rawInput,
    "公數注資格式無效",
  );
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const result = await db.transaction(async (tx) => {
    const [kitty] = await tx
      .select()
      .from(cashKitties)
      .where(and(eq(cashKitties.id, kittyId), eq(cashKitties.tripId, tripId)))
      .limit(1);

    if (!kitty) {
      throw new AppError("NOT_FOUND", "找不到指定的公數現金袋");
    }

    await assertTripMemberUser(
      tx,
      tripId,
      input.contributorUserId,
      "注資成員必須為此旅程的成員",
    );

    const [created] = await tx
      .insert(cashKittyContributions)
      .values({
        tripId,
        kittyId,
        contributorUserId: input.contributorUserId,
        amountMinor: input.amountMinor,
        note: input.note,
        contributedAt: input.contributedAt
          ? new Date(input.contributedAt)
          : new Date(),
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立公數注資紀錄失敗");
    }

    const [contributorRow] = await tx
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, created.contributorUserId))
      .limit(1);

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    const contributorName = contributorRow?.name ?? "成員";
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "kitty.contribution_created",
      entityType: "expense",
      entitySummary: `${contributorName} 注資公數現金袋「${kitty.name}」（${kitty.currency}）`,
    });

    const ctx = await loadNotificationContext(tx, tripId, userId);
    const content = buildSanitizedNotificationContent({
      type: "expense_added",
      tripId,
      tripTitle: ctx.tripTitle,
      actorName: ctx.actorName,
      source: "kitty_deposit",
    });
    const emitted = await emitTripNotifications({
      tripId,
      actorUserId: userId,
      ...content,
      tx,
    });
    pendingPushItems = emitted.pendingPushItems;

    return {
      ...created,
      contributorName,
    };
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return result;
}

export async function deleteCashKittyContribution(
  userId: string,
  tripId: string,
  kittyId: string,
  contributionId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(cashKittyContributions)
      .where(
        and(
          eq(cashKittyContributions.id, contributionId),
          eq(cashKittyContributions.kittyId, kittyId),
          eq(cashKittyContributions.tripId, tripId),
        ),
      )
      .returning();

    if (!deleted) {
      throw new AppError("NOT_FOUND", "找不到指定的公數注資紀錄");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "kitty.contribution_deleted",
      entityType: "expense",
      entitySummary: `刪除一筆公數注資紀錄`,
    });

    return { deletedId: deleted.id };
  });
}
