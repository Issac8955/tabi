import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  packingItems,
  packingTemplateItems,
  packingTemplates,
  trips,
} from "@/db/schema";
import {
  createPackingTemplateSchema,
  importPackingTemplateToTripSchema,
  saveTripPackingAsTemplateSchema,
  updatePackingTemplateSchema,
  type CreatePackingTemplateInput,
  type ImportPackingTemplateToTripInput,
  type SaveTripPackingAsTemplateInput,
  type UpdatePackingTemplateInput,
} from "@/lib/validations/packing-template";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import type { PackingItemDetail } from "./packing";
import { requireTripRole } from "./permissions";

export type PackingTemplateRow = typeof packingTemplates.$inferSelect;
export type PackingTemplateItemRow = typeof packingTemplateItems.$inferSelect;

export interface PackingTemplateWithItems extends PackingTemplateRow {
  items: PackingTemplateItemRow[];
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

async function loadTemplateWithItems(
  tx: DbExecutor,
  userId: string,
  templateId: string,
): Promise<PackingTemplateWithItems> {
  const [template] = await tx
    .select()
    .from(packingTemplates)
    .where(
      and(
        eq(packingTemplates.id, templateId),
        eq(packingTemplates.userId, userId),
      ),
    )
    .limit(1);

  if (!template) {
    throw new AppError("NOT_FOUND", "找不到指定的打包範本");
  }

  const items = await tx
    .select()
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.templateId, template.id))
    .orderBy(
      asc(packingTemplateItems.sortOrder),
      asc(packingTemplateItems.id),
    );

  return { ...template, items };
}

export async function listUserPackingTemplates(
  userId: string,
): Promise<PackingTemplateWithItems[]> {
  const db = getDb();
  const templates = await db
    .select()
    .from(packingTemplates)
    .where(eq(packingTemplates.userId, userId))
    .orderBy(desc(packingTemplates.updatedAt), desc(packingTemplates.createdAt));

  if (templates.length === 0) {
    return [];
  }

  const templateIds = templates.map((t) => t.id);
  const items = await db
    .select()
    .from(packingTemplateItems)
    .where(inArray(packingTemplateItems.templateId, templateIds))
    .orderBy(
      asc(packingTemplateItems.sortOrder),
      asc(packingTemplateItems.id),
    );

  const itemsByTemplate = new Map<string, PackingTemplateItemRow[]>();
  for (const item of items) {
    const existing = itemsByTemplate.get(item.templateId) ?? [];
    existing.push(item);
    itemsByTemplate.set(item.templateId, existing);
  }

  return templates.map((tpl) => ({
    ...tpl,
    items: itemsByTemplate.get(tpl.id) ?? [],
  }));
}

export async function getUserPackingTemplate(
  userId: string,
  templateId: string,
): Promise<PackingTemplateWithItems> {
  const db = getDb();
  return loadTemplateWithItems(db, userId, templateId);
}

export async function createPackingTemplate(
  userId: string,
  rawInput: CreatePackingTemplateInput,
): Promise<PackingTemplateWithItems> {
  const input = parseWithSchema(
    createPackingTemplateSchema,
    rawInput,
    "打包範本格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(packingTemplates)
      .values({
        userId,
        name: input.name,
        description: input.description ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "建立打包範本失敗");
    }

    if (input.items.length > 0) {
      await tx.insert(packingTemplateItems).values(
        input.items.map((item, idx) => ({
          templateId: created.id,
          category: item.category,
          name: item.name,
          quantity: item.quantity,
          sortOrder: item.sortOrder ?? idx,
        })),
      );
    }

    return loadTemplateWithItems(tx, userId, created.id);
  });
}

export async function updatePackingTemplate(
  userId: string,
  templateId: string,
  rawInput: UpdatePackingTemplateInput,
): Promise<PackingTemplateWithItems> {
  const input = parseWithSchema(
    updatePackingTemplateSchema,
    rawInput,
    "打包範本更新格式無效",
  );
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(packingTemplates)
      .where(
        and(
          eq(packingTemplates.id, templateId),
          eq(packingTemplates.userId, userId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的打包範本");
    }

    await tx
      .update(packingTemplates)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(packingTemplates.id, templateId),
          eq(packingTemplates.userId, userId),
        ),
      );

    if (input.items !== undefined) {
      await tx
        .delete(packingTemplateItems)
        .where(eq(packingTemplateItems.templateId, templateId));

      if (input.items.length > 0) {
        await tx.insert(packingTemplateItems).values(
          input.items.map((item, idx) => ({
            templateId,
            category: item.category,
            name: item.name,
            quantity: item.quantity,
            sortOrder: item.sortOrder ?? idx,
          })),
        );
      }
    }

    return loadTemplateWithItems(tx, userId, templateId);
  });
}

export async function deletePackingTemplate(
  userId: string,
  templateId: string,
): Promise<{ deletedTemplateId: string }> {
  const db = getDb();
  const [deleted] = await db
    .delete(packingTemplates)
    .where(
      and(
        eq(packingTemplates.id, templateId),
        eq(packingTemplates.userId, userId),
      ),
    )
    .returning({ id: packingTemplates.id });

  if (!deleted) {
    throw new AppError("NOT_FOUND", "找不到指定的打包範本");
  }

  return { deletedTemplateId: deleted.id };
}

/**
 * Saves visible packing items from a trip (including archived trips) into a personal template.
 * Strictly excludes other members' personal packing items.
 */
export async function saveTripPackingAsTemplate(
  userId: string,
  tripId: string,
  rawInput: SaveTripPackingAsTemplateInput,
): Promise<PackingTemplateWithItems> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const input = parseWithSchema(
    saveTripPackingAsTemplateSchema,
    rawInput,
    "另存範本參數格式無效",
  );

  const db = getDb();
  return db.transaction(async (tx) => {
    const scopeFilter =
      input.includeScope === "shared"
        ? eq(packingItems.scope, "shared")
        : input.includeScope === "personal"
          ? and(
              eq(packingItems.scope, "personal"),
              eq(packingItems.ownerUserId, userId),
            )
          : or(
              eq(packingItems.scope, "shared"),
              and(
                eq(packingItems.scope, "personal"),
                eq(packingItems.ownerUserId, userId),
              ),
            );

    const visibleItems = await tx
      .select()
      .from(packingItems)
      .where(and(eq(packingItems.tripId, tripId), scopeFilter))
      .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt));

    if (visibleItems.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "此旅程目前沒有符合條件的可匯出打包項目",
      );
    }

    const [created] = await tx
      .insert(packingTemplates)
      .values({
        userId,
        name: input.name,
        description: input.description ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError("INTERNAL_ERROR", "另存打包範本失敗");
    }

    await tx.insert(packingTemplateItems).values(
      visibleItems.map((item, idx) => ({
        templateId: created.id,
        category: item.category,
        name: item.title,
        quantity: item.quantity,
        sortOrder: idx,
      })),
    );

    return loadTemplateWithItems(tx, userId, created.id);
  });
}

/**
 * Batch-imports items from a personal packing template into a writable trip.
 * Blocked by archived trip freeze (403) and viewer role (403), and enforces 404 for cross-user templates.
 */
export async function importPackingTemplateToTrip(
  userId: string,
  tripId: string,
  rawInput: ImportPackingTemplateToTripInput,
): Promise<{ importedCount: number; items: PackingItemDetail[] }> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  const input = parseWithSchema(
    importPackingTemplateToTripSchema,
    rawInput,
    "匯入範本參數格式無效",
  );

  const db = getDb();
  return db.transaction(async (tx) => {
    const template = await loadTemplateWithItems(tx, userId, input.templateId);
    if (template.items.length === 0) {
      return { importedCount: 0, items: [] };
    }

    const [maxSortRow] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${packingItems.sortOrder}), -1)::int`,
      })
      .from(packingItems)
      .where(
        and(
          eq(packingItems.tripId, tripId),
          eq(packingItems.scope, input.targetScope),
          ...(input.targetScope === "personal"
            ? [eq(packingItems.ownerUserId, userId)]
            : []),
        ),
      );

    const baseSortOrder = (maxSortRow?.maxSort ?? -1) + 1;

    const inserted = await tx
      .insert(packingItems)
      .values(
        template.items.map((item, idx) => ({
          tripId,
          scope: input.targetScope,
          ownerUserId: userId,
          assigneeUserId: null,
          category: item.category,
          title: item.name,
          quantity: item.quantity,
          isChecked: false,
          isTodo: false,
          sortOrder: baseSortOrder + idx,
        })),
      )
      .returning();

    await tx
      .update(trips)
      .set({ updatedAt: new Date() })
      .where(eq(trips.id, tripId));

    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "packing.template_imported",
      entityType: "packing",
      entitySummary: `匯入打包範本「${template.name}」（共 ${inserted.length} 項）`,
      isPrivate: input.targetScope === "personal",
    });

    return {
      importedCount: inserted.length,
      items: inserted.map((item) => ({
        ...item,
        assigneeName: null,
      })),
    };
  });
}
