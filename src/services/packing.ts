import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  packingItems,
  tripMembers,
  trips,
  user,
  type TripRole,
} from "@/db/schema";
import {
  computeTripReadiness,
  getTodayIsoInTripTimezone,
  type TripReadinessSummary,
} from "@/lib/trip-readiness";
import {
  copyPackingTemplateSchema,
  createPackingItemSchema,
  updatePackingItemSchema,
  type CreatePackingItemInput,
  type UpdatePackingItemInput,
} from "@/lib/validations/packing";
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
import type { TripRecord } from "./trips";

export type PackingItemRow = typeof packingItems.$inferSelect;

export interface PackingItemDetail extends PackingItemRow {
  assigneeName: string | null;
}

export interface PackingTripMemberOption {
  userId: string;
  name: string;
  role: TripRole;
}

export interface CopyableSourceTripOption {
  id: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
}

export interface TripPackingOverview {
  trip: TripRecord;
  role: TripRole;
  currentUserId: string;
  items: PackingItemDetail[];
  members: PackingTripMemberOption[];
  copyableTrips: CopyableSourceTripOption[];
  readiness: TripReadinessSummary;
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

async function assertTripMemberExists(
  tx: DbExecutor,
  tripId: string,
  assigneeUserId: string,
): Promise<void> {
  const [member] = await tx
    .select({ id: tripMembers.id })
    .from(tripMembers)
    .where(
      and(
        eq(tripMembers.tripId, tripId),
        eq(tripMembers.userId, assigneeUserId),
      ),
    )
    .limit(1);

  if (!member) {
    throw new AppError("VALIDATION_ERROR", "指定的負責人非此旅程成員");
  }
}

async function loadPackingItemDetail(
  tx: DbExecutor,
  tripId: string,
  itemId: string,
): Promise<PackingItemDetail> {
  const [row] = await tx
    .select({
      item: packingItems,
      assigneeName: user.name,
    })
    .from(packingItems)
    .leftJoin(user, eq(packingItems.assigneeUserId, user.id))
    .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的打包項目");
  }

  return {
    ...row.item,
    assigneeName: row.assigneeName ?? null,
  };
}

export async function getTripPackingList(
  userId: string,
  tripId: string,
): Promise<TripPackingOverview> {
  const membership = await requireTripRole(
    userId,
    tripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );
  const db = getDb();

  const [[trip], itemRows, memberRows, sourceTripRows] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select({
        item: packingItems,
        assigneeName: user.name,
      })
      .from(packingItems)
      .leftJoin(user, eq(packingItems.assigneeUserId, user.id))
      .where(
        and(
          eq(packingItems.tripId, tripId),
          or(
            eq(packingItems.scope, "shared"),
            and(
              eq(packingItems.scope, "personal"),
              eq(packingItems.ownerUserId, userId),
            ),
          ),
        ),
      )
      .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt)),
    db
      .select({
        userId: user.id,
        name: user.name,
        role: tripMembers.role,
      })
      .from(tripMembers)
      .innerJoin(user, eq(tripMembers.userId, user.id))
      .where(eq(tripMembers.tripId, tripId))
      .orderBy(asc(tripMembers.createdAt)),
    db
      .select({
        id: trips.id,
        title: trips.title,
        destination: trips.destination,
        startDate: trips.startDate,
        endDate: trips.endDate,
      })
      .from(tripMembers)
      .innerJoin(trips, eq(tripMembers.tripId, trips.id))
      .where(and(eq(tripMembers.userId, userId), ne(trips.id, tripId)))
      .orderBy(desc(trips.startDate), desc(trips.createdAt)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const items: PackingItemDetail[] = itemRows.map((row) => ({
    ...row.item,
    assigneeName: row.assigneeName ?? null,
  }));
  const todayIso = getTodayIsoInTripTimezone(trip.timezone);
  const readiness = computeTripReadiness({
    items,
    currentUserId: userId,
    todayIso,
  });

  return {
    trip,
    role: membership.role,
    currentUserId: userId,
    items,
    members: memberRows,
    copyableTrips: sourceTripRows,
    readiness,
  };
}

export async function createPackingItem(
  userId: string,
  tripId: string,
  rawInput: CreatePackingItemInput,
  options?: NotificationDispatchOptions,
): Promise<PackingItemDetail> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const input = parseWithSchema(
    createPackingItemSchema,
    rawInput,
    "打包項目資料格式無效",
  );

  if (
    input.scope === "shared" &&
    membership.role !== "owner" &&
    membership.role !== "editor"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "檢視者無法新增團隊共用裝備或行前待辦",
    );
  }

  const db = getDb();
  let pendingPushItems: PendingPushItem[] = [];
  const item = await db.transaction(async (tx) => {
    const resolvedAssigneeId =
      input.scope === "shared" ? input.assigneeUserId : null;
    if (resolvedAssigneeId) {
      await assertTripMemberExists(tx, tripId, resolvedAssigneeId);
    }

    const [maxSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${packingItems.sortOrder}), -1)::int`,
      })
      .from(packingItems)
      .where(
        and(
          eq(packingItems.tripId, tripId),
          eq(packingItems.scope, input.scope),
          ...(input.scope === "personal"
            ? [eq(packingItems.ownerUserId, userId)]
            : []),
        ),
      );

    const nextSortOrder = (maxSortRow?.maxSort ?? -1) + 1;

    const [created] = await tx
      .insert(packingItems)
      .values({
        tripId,
        scope: input.scope,
        ownerUserId: userId,
        assigneeUserId: resolvedAssigneeId,
        category: input.category,
        title: input.title,
        quantity: input.quantity,
        isChecked: false,
        isTodo: input.scope === "shared" ? input.isTodo : false,
        dueDate: input.scope === "shared" ? input.dueDate : null,
        sortOrder: nextSortOrder,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立打包項目失敗");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "packing.created",
      entityType: "packing",
      entitySummary: `新增共用準備項目「${created.title}」`,
      isPrivate: created.scope === "personal",
    });

    if (created.scope === "shared" && created.assigneeUserId) {
      const ctx = await loadNotificationContext(tx, tripId, userId);
      const content = buildSanitizedNotificationContent({
        type: "task_assigned",
        tripId,
        tripTitle: ctx.tripTitle,
        actorName: ctx.actorName,
        taskTitle: created.title,
      });
      const emitted = await emitTripNotifications({
        tripId,
        actorUserId: userId,
        ...content,
        recipientUserIds: [created.assigneeUserId],
        tx,
      });
      pendingPushItems = emitted.pendingPushItems;
    }

    return loadPackingItemDetail(tx, tripId, created.id);
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return item;
}

export async function updatePackingItem(
  userId: string,
  tripId: string,
  itemId: string,
  rawInput: UpdatePackingItemInput,
  options?: NotificationDispatchOptions,
): Promise<PackingItemDetail> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const input = parseWithSchema(
    updatePackingItemSchema,
    rawInput,
    "打包項目更新資料格式無效",
  );
  const db = getDb();

  let pendingPushItems: PendingPushItem[] = [];
  const item = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(packingItems)
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的打包項目");
    }

    // Personal packing items are strictly isolated to their creator (404 to everyone else, including owner).
    if (existing.scope === "personal" && existing.ownerUserId !== userId) {
      throw new AppError("NOT_FOUND", "找不到指定的打包項目");
    }

    const isToggleOnly =
      input.isChecked !== undefined &&
      input.category === undefined &&
      input.title === undefined &&
      input.quantity === undefined &&
      input.isTodo === undefined &&
      input.assigneeUserId === undefined &&
      input.dueDate === undefined &&
      input.sortOrder === undefined;

    if (existing.scope === "shared") {
      const isManager =
        membership.role === "owner" || membership.role === "editor";
      if (isToggleOnly) {
        if (!isManager && existing.assigneeUserId !== userId) {
          throw new AppError("FORBIDDEN", "僅編輯者或項目負責人可勾選此項目");
        }
      } else if (!isManager) {
        throw new AppError("FORBIDDEN", "僅擁有者或編輯者可修改團隊共用項目");
      }
    }

    const nextAssigneeId =
      existing.scope === "personal"
        ? null
        : input.assigneeUserId !== undefined
          ? input.assigneeUserId
          : existing.assigneeUserId;

    if (existing.scope === "shared" && nextAssigneeId) {
      await assertTripMemberExists(tx, tripId, nextAssigneeId);
    }

    await tx
      .update(packingItems)
      .set({
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
        ...(input.isChecked !== undefined
          ? { isChecked: input.isChecked }
          : {}),
        ...(input.isTodo !== undefined
          ? { isTodo: existing.scope === "shared" ? input.isTodo : false }
          : {}),
        ...(input.assigneeUserId !== undefined
          ? { assigneeUserId: nextAssigneeId }
          : {}),
        ...(input.dueDate !== undefined
          ? { dueDate: existing.scope === "shared" ? input.dueDate : null }
          : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "packing.updated",
      entityType: "packing",
      entitySummary: `更新共用準備項目「${input.title ?? existing.title}」`,
      isPrivate: existing.scope === "personal",
    });

    if (
      existing.scope === "shared" &&
      nextAssigneeId &&
      nextAssigneeId !== existing.assigneeUserId
    ) {
      const ctx = await loadNotificationContext(tx, tripId, userId);
      const content = buildSanitizedNotificationContent({
        type: "task_assigned",
        tripId,
        tripTitle: ctx.tripTitle,
        actorName: ctx.actorName,
        taskTitle: input.title ?? existing.title,
      });
      const emitted = await emitTripNotifications({
        tripId,
        actorUserId: userId,
        ...content,
        recipientUserIds: [nextAssigneeId],
        tx,
      });
      pendingPushItems = emitted.pendingPushItems;
    }

    return loadPackingItemDetail(tx, tripId, itemId);
  });

  notifyPendingPushSafely(options?.onPendingPush, pendingPushItems);
  return item;
}

export async function togglePackingItem(
  userId: string,
  tripId: string,
  itemId: string,
  explicitChecked?: boolean,
): Promise<PackingItemDetail> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(packingItems)
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的打包項目");
    }

    if (existing.scope === "personal" && existing.ownerUserId !== userId) {
      throw new AppError("NOT_FOUND", "找不到指定的打包項目");
    }

    if (existing.scope === "shared") {
      const isManager =
        membership.role === "owner" || membership.role === "editor";
      if (!isManager && existing.assigneeUserId !== userId) {
        throw new AppError("FORBIDDEN", "僅編輯者或項目負責人可勾選此項目");
      }
    }

    const nextChecked =
      explicitChecked !== undefined ? explicitChecked : !existing.isChecked;

    await tx
      .update(packingItems)
      .set({
        isChecked: nextChecked,
        updatedAt: new Date(),
      })
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "packing.toggled",
      entityType: "packing",
      entitySummary: `${nextChecked ? "完成" : "取消勾選"}共用準備項目「${existing.title}」`,
      isPrivate: existing.scope === "personal",
    });
    return loadPackingItemDetail(tx, tripId, itemId);
  });
}

export async function deletePackingItem(
  userId: string,
  tripId: string,
  itemId: string,
): Promise<{ deletedItemId: string }> {
  const membership = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(packingItems)
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)))
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的打包項目");
    }

    if (existing.scope === "personal") {
      if (existing.ownerUserId !== userId) {
        throw new AppError("NOT_FOUND", "找不到指定的打包項目");
      }
    } else if (membership.role !== "owner" && membership.role !== "editor") {
      throw new AppError("FORBIDDEN", "僅擁有者或編輯者可刪除團隊共用項目");
    }

    await tx
      .delete(packingItems)
      .where(and(eq(packingItems.id, itemId), eq(packingItems.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "packing.deleted",
      entityType: "packing",
      entitySummary: `刪除共用準備項目「${existing.title}」`,
      isPrivate: existing.scope === "personal",
    });
    return { deletedItemId: itemId };
  });
}

export async function copyPackingTemplateFromTrip(
  userId: string,
  targetTripId: string,
  rawInput: unknown,
): Promise<{ copiedCount: number; items: PackingItemDetail[] }> {
  const input = parseWithSchema(
    copyPackingTemplateSchema,
    rawInput,
    "複製參數格式無效",
  );

  if (input.sourceTripId === targetTripId) {
    throw new AppError("VALIDATION_ERROR", "不可從同一旅程複製打包清單");
  }

  // Verify permissions before transaction (and both trips inside DB tx check too).
  await requireTripRole(userId, targetTripId, ["owner", "editor"]);
  await requireTripRole(
    userId,
    input.sourceTripId,
    ["owner", "editor", "viewer"],
    { allowArchived: true },
  );

  const db = getDb();
  return db.transaction(async (tx) => {
    // Re-check memberships within transaction snapshot for consistency
    const [targetMember] = await tx
      .select({ role: tripMembers.role })
      .from(tripMembers)
      .where(
        and(
          eq(tripMembers.tripId, targetTripId),
          eq(tripMembers.userId, userId),
        ),
      )
      .limit(1);
    if (!targetMember) {
      throw new AppError("NOT_FOUND", "找不到目標旅程");
    }
    if (targetMember.role !== "owner" && targetMember.role !== "editor") {
      throw new AppError("FORBIDDEN", "僅擁有者或編輯者可匯入打包範本");
    }

    const [sourceMember] = await tx
      .select({ role: tripMembers.role })
      .from(tripMembers)
      .where(
        and(
          eq(tripMembers.tripId, input.sourceTripId),
          eq(tripMembers.userId, userId),
        ),
      )
      .limit(1);
    if (!sourceMember) {
      throw new AppError("NOT_FOUND", "找不到來源旅程");
    }

    // Strictly copy ONLY caller's personal items and source trip's shared items.
    const sourceItems = await tx
      .select()
      .from(packingItems)
      .where(
        and(
          eq(packingItems.tripId, input.sourceTripId),
          or(
            eq(packingItems.scope, "shared"),
            and(
              eq(packingItems.scope, "personal"),
              eq(packingItems.ownerUserId, userId),
            ),
          ),
        ),
      )
      .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt));

    if (sourceItems.length === 0) {
      return { copiedCount: 0, items: [] };
    }

    const [maxSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${packingItems.sortOrder}), -1)::int`,
      })
      .from(packingItems)
      .where(eq(packingItems.tripId, targetTripId));

    const baseSortOrder = (maxSortRow?.maxSort ?? -1) + 1;

    const inserted = await tx
      .insert(packingItems)
      .values(
        sourceItems.map((item, idx) => ({
          tripId: targetTripId,
          scope: item.scope,
          ownerUserId: userId,
          assigneeUserId: null,
          category: item.category,
          title: item.title,
          quantity: item.quantity,
          isChecked: false,
          isTodo: item.scope === "shared" ? item.isTodo : false,
          dueDate: null,
          sortOrder: baseSortOrder + idx,
        })),
      )
      .returning();

    await touchTripUpdatedAt(tx, targetTripId);

    return {
      copiedCount: inserted.length,
      items: inserted.map((item) => ({
        ...item,
        assigneeName: null,
      })),
    };
  });
}
