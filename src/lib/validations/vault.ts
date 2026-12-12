import { z } from "zod";
import { VAULT_ITEM_CATEGORIES, type VaultItemCategory } from "@/db/schema";
import { isValidIsoDate } from "@/lib/date";

export const VAULT_EXPIRY_WARNING_DAYS = 180;

export const VAULT_CATEGORY_META: Record<
  VaultItemCategory,
  { label: string; stampCssVar: string; placeholder: string }
> = {
  loyalty: {
    label: "常客會員號",
    stampCssVar: "var(--stamp-flight)",
    placeholder: "例：CX 1234 5678 90",
  },
  insurance: {
    label: "旅遊保單號",
    stampCssVar: "var(--stamp-lodging)",
    placeholder: "例：POL-2026-889911",
  },
  passport_reminder: {
    label: "護照效期提醒",
    stampCssVar: "var(--stamp-attraction)",
    placeholder: "例：效期備忘或辦證備註（勿存完整證號）",
  },
  emergency_note: {
    label: "緊急聯絡備註",
    stampCssVar: "var(--stamp-food)",
    placeholder: "例：家人緊急聯絡電話／血型與過敏史",
  },
};

const nullableExpiresOnSchema = z
  .union([z.null(), z.string().trim()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null || value.length === 0) return null;
    return value;
  })
  .refine(
    (value) =>
      value === undefined || value === null || isValidIsoDate(value),
    "到期日格式無效（須為 YYYY-MM-DD）",
  );

export const createVaultItemSchema = z.object({
  category: z.enum(VAULT_ITEM_CATEGORIES, {
    message: "無效的常備匣分類",
  }),
  label: z
    .string()
    .trim()
    .min(1, "請輸入項目名稱（例如國泰 Asia Miles）")
    .max(100, "項目名稱不可超過 100 個字元"),
  value: z
    .string()
    .trim()
    .min(1, "請輸入機密內容或編號")
    .max(2000, "內容不可超過 2000 個字元"),
  expiresOn: nullableExpiresOnSchema,
});

export const updateVaultItemSchema = z
  .object({
    category: z
      .enum(VAULT_ITEM_CATEGORIES, {
        message: "無效的常備匣分類",
      })
      .optional(),
    label: z
      .string()
      .trim()
      .min(1, "項目名稱不可為空")
      .max(100, "項目名稱不可超過 100 個字元")
      .optional(),
    value: z
      .string()
      .trim()
      .min(1, "機密內容不可為空")
      .max(2000, "內容不可超過 2000 個字元")
      .optional(),
    expiresOn: nullableExpiresOnSchema,
  })
  .refine(
    (data) =>
      data.category !== undefined ||
      data.label !== undefined ||
      data.value !== undefined ||
      data.expiresOn !== undefined,
    { message: "請提供至少一項欲更新的欄位" },
  );

export interface VaultExpiryStatus {
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

/**
 * Computes remaining days until `expiresOn` (YYYY-MM-DD) relative to UTC today.
 * Items expiring within 180 days (inclusive) are flagged `isExpiringSoon: true`.
 */
export function computeVaultExpiryStatus(
  expiresOn: string | null | undefined,
  now: Date = new Date(),
): VaultExpiryStatus {
  if (!expiresOn || !isValidIsoDate(expiresOn)) {
    return { daysRemaining: null, isExpiringSoon: false, isExpired: false };
  }

  const [yStr, mStr, dStr] = expiresOn.split("-");
  const targetUtc = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr));
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const daysRemaining = Math.round((targetUtc - todayUtc) / 86_400_000);

  return {
    daysRemaining,
    isExpiringSoon: daysRemaining <= VAULT_EXPIRY_WARNING_DAYS,
    isExpired: daysRemaining < 0,
  };
}

export type CreateVaultItemInput = z.input<typeof createVaultItemSchema>;
export type UpdateVaultItemInput = z.input<typeof updateVaultItemSchema>;
