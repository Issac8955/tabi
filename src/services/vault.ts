import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { userVaultItems, type VaultItemCategory } from "@/db/schema";
import {
  computeVaultExpiryStatus,
  createVaultItemSchema,
  updateVaultItemSchema,
  type CreateVaultItemInput,
  type UpdateVaultItemInput,
  type VaultExpiryStatus,
} from "@/lib/validations/vault";
import { AppError } from "./errors";
import {
  decryptVaultValue,
  encryptVaultValue,
  maskVaultValue,
  parseVaultEncryptionKey,
} from "./vault-crypto";

export interface VaultItemSummary {
  id: string;
  category: VaultItemCategory;
  label: string;
  maskedPreview: string;
  expiresOn: string | null;
  expiryStatus: VaultExpiryStatus;
  createdAt: Date;
  updatedAt: Date;
}

function toVaultItemSummary(
  row: typeof userVaultItems.$inferSelect,
  plaintext: string,
  now: Date = new Date(),
): VaultItemSummary {
  return {
    id: row.id,
    category: row.category,
    label: row.label,
    maskedPreview: maskVaultValue(plaintext),
    expiresOn: row.expiresOn ?? null,
    expiryStatus: computeVaultExpiryStatus(row.expiresOn, now),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listUserVaultItems(
  userId: string,
  now: Date = new Date(),
): Promise<VaultItemSummary[]> {
  // Fail-closed: refuse listing if encryption key is absent or malformed.
  parseVaultEncryptionKey();

  const db = getDb();
  const rows = await db
    .select()
    .from(userVaultItems)
    .where(eq(userVaultItems.userId, userId))
    .orderBy(desc(userVaultItems.updatedAt), desc(userVaultItems.createdAt));

  return rows.map((row) => {
    const plaintext = decryptVaultValue(row.encryptedValue);
    return toVaultItemSummary(row, plaintext, now);
  });
}

export async function createVaultItem(
  userId: string,
  rawInput: CreateVaultItemInput,
): Promise<VaultItemSummary> {
  const parsed = createVaultItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "常備匣項目格式無效",
    );
  }
  const input = parsed.data;
  const encryptedValue = encryptVaultValue(input.value);

  const db = getDb();
  const [created] = await db
    .insert(userVaultItems)
    .values({
      userId,
      category: input.category,
      label: input.label,
      encryptedValue,
      expiresOn: input.expiresOn ?? null,
    })
    .returning();

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "建立個人常備匣項目失敗");
  }

  return toVaultItemSummary(created, input.value);
}

export async function revealVaultItem(
  userId: string,
  itemId: string,
): Promise<{ id: string; value: string }> {
  // Validate key early (fail-closed)
  parseVaultEncryptionKey();

  const db = getDb();
  const [row] = await db
    .select()
    .from(userVaultItems)
    .where(
      and(eq(userVaultItems.id, itemId), eq(userVaultItems.userId, userId)),
    )
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到指定的個人常備匣項目");
  }

  const value = decryptVaultValue(row.encryptedValue);
  return { id: row.id, value };
}

export async function updateVaultItem(
  userId: string,
  itemId: string,
  rawInput: UpdateVaultItemInput,
): Promise<VaultItemSummary> {
  parseVaultEncryptionKey();

  const parsed = updateVaultItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "常備匣更新格式無效",
    );
  }
  const input = parsed.data;

  const db = getDb();
  const [existing] = await db
    .select()
    .from(userVaultItems)
    .where(
      and(eq(userVaultItems.id, itemId), eq(userVaultItems.userId, userId)),
    )
    .limit(1);

  if (!existing) {
    throw new AppError("NOT_FOUND", "找不到指定的個人常備匣項目");
  }

  const currentPlaintext = decryptVaultValue(existing.encryptedValue);
  const nextPlaintext = input.value ?? currentPlaintext;
  const nextEncryptedValue =
    input.value !== undefined
      ? encryptVaultValue(input.value)
      : existing.encryptedValue;

  const [updated] = await db
    .update(userVaultItems)
    .set({
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.value !== undefined
        ? { encryptedValue: nextEncryptedValue }
        : {}),
      ...(input.expiresOn !== undefined ? { expiresOn: input.expiresOn } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(eq(userVaultItems.id, itemId), eq(userVaultItems.userId, userId)),
    )
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "找不到指定的個人常備匣項目");
  }

  return toVaultItemSummary(updated, nextPlaintext);
}

export async function deleteVaultItem(
  userId: string,
  itemId: string,
): Promise<{ deletedItemId: string }> {
  const db = getDb();
  const [deleted] = await db
    .delete(userVaultItems)
    .where(
      and(eq(userVaultItems.id, itemId), eq(userVaultItems.userId, userId)),
    )
    .returning({ id: userVaultItems.id });

  if (!deleted) {
    throw new AppError("NOT_FOUND", "找不到指定的個人常備匣項目");
  }

  return { deletedItemId: deleted.id };
}
