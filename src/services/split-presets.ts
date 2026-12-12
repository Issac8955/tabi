import { and, asc, eq } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  expenseSplitPresets,
  tripMembers,
  trips,
  type ExpenseSplitPresetMemberWeight,
} from "@/db/schema";
import {
  createSplitPresetSchema,
  updateSplitPresetSchema,
  type CreateSplitPresetInput,
  type UpdateSplitPresetInput,
} from "@/lib/validations/split-preset";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type ExpenseSplitPresetRow = typeof expenseSplitPresets.$inferSelect;

export interface SplitPresetDetail extends ExpenseSplitPresetRow {
  memberWeights: ExpenseSplitPresetMemberWeight[];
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

async function assertAllPresetMembersInTrip(
  tx: DbExecutor,
  tripId: string,
  memberWeights: ExpenseSplitPresetMemberWeight[],
): Promise<void> {
  const memberRows = await tx
    .select({ userId: tripMembers.userId })
    .from(tripMembers)
    .where(eq(tripMembers.tripId, tripId));
  const activeIds = new Set(memberRows.map((m) => m.userId));

  for (const entry of memberWeights) {
    if (!activeIds.has(entry.userId)) {
      throw new AppError("VALIDATION_ERROR", "分帳模板所有成員必須為此旅程的成員");
    }
  }
}

export async function loadTripSplitPresetsInTx(
  tx: DbExecutor,
  tripId: string,
): Promise<SplitPresetDetail[]> {
  const [rows, memberRows] = await Promise.all([
    tx
      .select()
      .from(expenseSplitPresets)
      .where(eq(expenseSplitPresets.tripId, tripId))
      .orderBy(asc(expenseSplitPresets.createdAt), asc(expenseSplitPresets.id)),
    tx
      .select({ userId: tripMembers.userId })
      .from(tripMembers)
      .where(eq(tripMembers.tripId, tripId)),
  ]);

  const activeIds = new Set(memberRows.map((m) => m.userId));

  return rows.map((row) => ({
    ...row,
    // Gracefully strip members who have since left the trip without breaking preset loading
    memberWeights: (row.memberWeights ?? []).filter((mw) =>
      activeIds.has(mw.userId),
    ),
  }));
}

export async function listTripSplitPresets(
  userId: string,
  tripId: string,
): Promise<SplitPresetDetail[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();
  return loadTripSplitPresetsInTx(db, tripId);
}

export async function createTripSplitPreset(
  userId: string,
  tripId: string,
  rawInput: CreateSplitPresetInput,
): Promise<SplitPresetDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    createSplitPresetSchema,
    rawInput,
    "分帳模板格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    await assertAllPresetMembersInTrip(tx, tripId, input.memberWeights);

    const [created] = await tx
      .insert(expenseSplitPresets)
      .values({
        tripId,
        name: input.name,
        splitMode: input.splitMode,
        memberWeights: input.memberWeights,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立分帳模板失敗");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return created;
  });
}

export async function updateTripSplitPreset(
  userId: string,
  tripId: string,
  presetId: string,
  rawInput: UpdateSplitPresetInput,
): Promise<SplitPresetDetail> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    updateSplitPresetSchema,
    rawInput,
    "分帳模板更新格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(expenseSplitPresets)
      .where(
        and(
          eq(expenseSplitPresets.id, presetId),
          eq(expenseSplitPresets.tripId, tripId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的分帳模板");
    }

    if (input.memberWeights !== undefined) {
      await assertAllPresetMembersInTrip(tx, tripId, input.memberWeights);
    }

    const [updated] = await tx
      .update(expenseSplitPresets)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.splitMode !== undefined ? { splitMode: input.splitMode } : {}),
        ...(input.memberWeights !== undefined
          ? { memberWeights: input.memberWeights }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(expenseSplitPresets.id, presetId),
          eq(expenseSplitPresets.tripId, tripId),
        ),
      )
      .returning();

    if (!updated) {
      throw new AppError("NOT_FOUND", "找不到指定的分帳模板");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return updated;
  });
}

export async function deleteTripSplitPreset(
  userId: string,
  tripId: string,
  presetId: string,
): Promise<{ deletedId: string }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(expenseSplitPresets)
      .where(
        and(
          eq(expenseSplitPresets.id, presetId),
          eq(expenseSplitPresets.tripId, tripId),
        ),
      )
      .returning({ id: expenseSplitPresets.id });

    if (!deleted) {
      throw new AppError("NOT_FOUND", "找不到指定的分帳模板");
    }

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    return { deletedId: deleted.id };
  });
}
