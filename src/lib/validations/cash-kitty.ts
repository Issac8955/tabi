import { z } from "zod";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母");

export const createCashKittySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "請輸入公數現金袋名稱")
    .max(100, "公數現金袋名稱不可超過 100 個字元"),
  currency: currencySchema,
  custodianUserId: z.string().trim().min(1, "請選擇公數保管人"),
});

export const updateCashKittySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "請輸入公數現金袋名稱")
      .max(100, "公數現金袋名稱不可超過 100 個字元")
      .optional(),
    custodianUserId: z.string().trim().min(1, "請選擇公數保管人").optional(),
    currency: currencySchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.custodianUserId !== undefined ||
      data.currency !== undefined,
    { message: "請提供至少一項欲更新的公數現金袋欄位" },
  );

export const createCashKittyContributionSchema = z.object({
  contributorUserId: z.string().trim().min(1, "請選擇注資成員"),
  amountMinor: z
    .number()
    .int("注資金額須為整數最小貨幣單位")
    .positive("注資金額必須大於 0")
    .max(MAX_AMOUNT_MINOR, "注資金額超出上限"),
  note: z
    .string()
    .trim()
    .max(300, "注資備註不可超過 300 個字元")
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  contributedAt: z
    .string()
    .trim()
    .datetime({ message: "注資時間格式須為 ISO 日期時間" })
    .optional(),
});

export type CreateCashKittyInput = z.input<typeof createCashKittySchema>;
export type UpdateCashKittyInput = z.input<typeof updateCashKittySchema>;
export type CreateCashKittyContributionInput = z.input<
  typeof createCashKittyContributionSchema
>;
