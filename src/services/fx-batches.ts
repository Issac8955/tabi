import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { userFxBatches } from "@/db/schema";
import {
  computeBatchRate,
  computeWeightedAverageFxByPair,
  type FxBatchPairSummary,
} from "@/lib/fx-batches";
import {
  createFxBatchSchema,
  updateFxBatchSchema,
  type CreateFxBatchInput,
  type UpdateFxBatchInput,
} from "@/lib/validations/fx-batch";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type UserFxBatchRow = typeof userFxBatches.$inferSelect;

export interface UserFxBatchDetail extends UserFxBatchRow {
  batchRate: number;
}

export interface UserFxBatchesOverview {
  batches: UserFxBatchDetail[];
  summariesByPair: FxBatchPairSummary[];
}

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

function hydrateFxBatch(row: UserFxBatchRow): UserFxBatchDetail {
  return {
    ...row,
    batchRate: computeBatchRate(row),
  };
}

/**
 * Strictly lists ONLY the authenticated user's private FX exchange batches (ADR-5).
 * Other users and trip owners cannot access or enumerate these records.
 */
export async function listUserFxBatches(
  userId: string,
  filters?: { targetCurrency?: string; tripId?: string },
): Promise<UserFxBatchesOverview> {
  const db = getDb();
  const normalizedTarget = filters?.targetCurrency?.trim().toUpperCase();
  const trimmedTripId = filters?.tripId?.trim();

  const conditions = [eq(userFxBatches.userId, userId)];
  if (normalizedTarget && /^[A-Z]{3}$/.test(normalizedTarget)) {
    conditions.push(eq(userFxBatches.targetCurrency, normalizedTarget));
  }
  if (trimmedTripId) {
    conditions.push(eq(userFxBatches.tripId, trimmedTripId));
  }

  const rows = await db
    .select()
    .from(userFxBatches)
    .where(and(...conditions))
    .orderBy(desc(userFxBatches.exchangedOn), desc(userFxBatches.createdAt));

  const batches = rows.map(hydrateFxBatch);
  const summariesByPair = computeWeightedAverageFxByPair(batches);

  return {
    batches,
    summariesByPair,
  };
}

export async function createUserFxBatch(
  userId: string,
  rawInput: CreateFxBatchInput,
): Promise<UserFxBatchDetail> {
  const input = parseWithSchema(
    createFxBatchSchema,
    rawInput,
    "分批換匯資料格式無效",
  );

  if (input.tripId) {
    // Allow linking personal FX batch to any trip the user belongs to (even archived trips remain personal FX tracking).
    await requireTripRole(userId, input.tripId, ["owner", "editor", "viewer"], {
      allowArchived: true,
    });
  }

  const db = getDb();
  const [created] = await db
    .insert(userFxBatches)
    .values({
      userId,
      tripId: input.tripId,
      baseCurrency: input.baseCurrency,
      targetCurrency: input.targetCurrency,
      baseAmountMinor: input.baseAmountMinor,
      targetAmountMinor: input.targetAmountMinor,
      exchangedOn: input.exchangedOn,
      note: input.note,
    })
    .returning();

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "建立換匯批次紀錄失敗");
  }

  return hydrateFxBatch(created);
}

export async function updateUserFxBatch(
  userId: string,
  batchId: string,
  rawInput: UpdateFxBatchInput,
): Promise<UserFxBatchDetail> {
  const input = parseWithSchema(
    updateFxBatchSchema,
    rawInput,
    "分批換匯更新格式無效",
  );
  const db = getDb();

  const [existing] = await db
    .select()
    .from(userFxBatches)
    .where(and(eq(userFxBatches.id, batchId), eq(userFxBatches.userId, userId)))
    .limit(1);

  // Strict Anti-IDOR: another user's FX batch always returns 404 (never 403).
  if (!existing) {
    throw new AppError("NOT_FOUND", "找不到指定的分批換匯紀錄");
  }

  const nextBase = input.baseCurrency ?? existing.baseCurrency;
  const nextTarget = input.targetCurrency ?? existing.targetCurrency;
  if (nextBase === nextTarget) {
    throw new AppError("VALIDATION_ERROR", "基準貨幣與外幣不可相同");
  }

  if (input.tripId) {
    await requireTripRole(userId, input.tripId, ["owner", "editor", "viewer"], {
      allowArchived: true,
    });
  }

  const [updated] = await db
    .update(userFxBatches)
    .set({
      ...(input.tripId !== undefined ? { tripId: input.tripId } : {}),
      ...(input.baseCurrency !== undefined
        ? { baseCurrency: input.baseCurrency }
        : {}),
      ...(input.targetCurrency !== undefined
        ? { targetCurrency: input.targetCurrency }
        : {}),
      ...(input.baseAmountMinor !== undefined
        ? { baseAmountMinor: input.baseAmountMinor }
        : {}),
      ...(input.targetAmountMinor !== undefined
        ? { targetAmountMinor: input.targetAmountMinor }
        : {}),
      ...(input.exchangedOn !== undefined
        ? { exchangedOn: input.exchangedOn }
        : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(userFxBatches.id, batchId), eq(userFxBatches.userId, userId)))
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "找不到指定的分批換匯紀錄");
  }

  return hydrateFxBatch(updated);
}

export async function deleteUserFxBatch(
  userId: string,
  batchId: string,
): Promise<{ deletedId: string }> {
  const db = getDb();

  const [deleted] = await db
    .delete(userFxBatches)
    .where(and(eq(userFxBatches.id, batchId), eq(userFxBatches.userId, userId)))
    .returning({ id: userFxBatches.id });

  // Strict Anti-IDOR: another user's FX batch always returns 404 (never 403).
  if (!deleted) {
    throw new AppError("NOT_FOUND", "找不到指定的分批換匯紀錄");
  }

  return { deletedId: deleted.id };
}
