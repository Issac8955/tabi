import { z } from "zod";
import { SHOPPING_SCOPES, SHOPPING_STATUSES } from "@/db/schema";
import { isValidIsoDate } from "@/lib/date";
import { MAX_FX_RATE } from "@/lib/fx";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母");

function optionalNullableTrimmedText(maxLength: number, message: string) {
  return z
    .string()
    .trim()
    .max(maxLength, message)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      return val && val.length > 0 ? val : null;
    });
}

const optionalNullableNonNegativeMinorSchema = (label: string) =>
  z
    .number({ message: `${label}須為整數最小貨幣單位` })
    .int(`${label}須為整數最小貨幣單位`)
    .min(0, `${label}不可小於 0`)
    .max(MAX_AMOUNT_MINOR, `${label}超出系統上限`)
    .nullable()
    .optional();

export const createShoppingItemSchema = z.object({
  scope: z
    .enum(SHOPPING_SCOPES, { message: "購物歸屬須為 personal 或 shared" })
    .default("personal"),
  title: z
    .string()
    .trim()
    .min(1, "請輸入商品名稱")
    .max(120, "商品名稱不可超過 120 個字元"),
  targetStore: optionalNullableTrimmedText(
    100,
    "店舖／商場名稱不可超過 100 個字元",
  ).transform((v) => v ?? null),
  recipientName: optionalNullableTrimmedText(
    60,
    "代購對象姓名不可超過 60 個字元",
  ).transform((v) => v ?? null),
  currency: currencySchema,
  budgetMinor: optionalNullableNonNegativeMinorSchema("預算金額").transform(
    (v) => v ?? null,
  ),
  actualMinor: optionalNullableNonNegativeMinorSchema("實買金額").transform(
    (v) => v ?? null,
  ),
  quantity: z
    .number({ message: "數量須為正整數" })
    .int("數量須為正整數")
    .min(1, "數量至少為 1")
    .max(999, "數量不可超過 999")
    .optional()
    .default(1),
  taxFreeEligible: z.boolean().optional().default(false),
  status: z
    .enum(SHOPPING_STATUSES, { message: "無效的採購狀態" })
    .optional()
    .default("planned"),
  note: optionalNullableTrimmedText(500, "備註不可超過 500 個字元").transform(
    (v) => v ?? null,
  ),
});

export const updateShoppingItemSchema = z
  .object({
    scope: z
      .enum(SHOPPING_SCOPES, { message: "購物歸屬須為 personal 或 shared" })
      .optional(),
    title: z
      .string()
      .trim()
      .min(1, "商品名稱不可為空")
      .max(120, "商品名稱不可超過 120 個字元")
      .optional(),
    targetStore: optionalNullableTrimmedText(
      100,
      "店舖／商場名稱不可超過 100 個字元",
    ),
    recipientName: optionalNullableTrimmedText(
      60,
      "代購對象姓名不可超過 60 個字元",
    ),
    currency: currencySchema.optional(),
    budgetMinor: optionalNullableNonNegativeMinorSchema("預算金額"),
    actualMinor: optionalNullableNonNegativeMinorSchema("實買金額"),
    quantity: z
      .number({ message: "數量須為正整數" })
      .int("數量須為正整數")
      .min(1, "數量至少為 1")
      .max(999, "數量不可超過 999")
      .optional(),
    taxFreeEligible: z.boolean().optional(),
    status: z
      .enum(SHOPPING_STATUSES, { message: "無效的採購狀態" })
      .optional(),
    note: optionalNullableTrimmedText(500, "備註不可超過 500 個字元"),
  })
  .refine(
    (data) => Object.values(data).some((val) => val !== undefined),
    "請至少提供一項欲更新的欄位",
  );

export const convertShoppingItemToExpenseSchema = z.object({
  amountMinor: z
    .number({ message: "轉入金額須為正整數" })
    .int("轉入金額須為整數最小貨幣單位")
    .positive("轉入金額須大於 0")
    .max(MAX_AMOUNT_MINOR, "轉入金額超出系統上限")
    .optional(),
  taxOrServiceMinor: z
    .number({ message: "稅金／服務費須為非負整數" })
    .int("稅金／服務費須為整數最小貨幣單位")
    .min(0, "稅金／服務費不可小於 0")
    .max(MAX_AMOUNT_MINOR, "稅金／服務費超出上限")
    .optional()
    .default(0),
  expenseDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "記帳日期格式無效（須為 YYYY-MM-DD）")
    .optional(),
  isPersonal: z.boolean().optional(),
  paidByUserId: z.string().trim().min(1, "請選擇付款人").optional(),
  payers: z
    .array(
      z.object({
        userId: z.string().trim().min(1, "無效的付款成員編號"),
        amountMinor: z
          .number()
          .int("墊付金額須為整數")
          .positive("墊付金額須大於 0")
          .max(MAX_AMOUNT_MINOR, "墊付金額超出上限"),
      }),
    )
    .min(1)
    .max(100)
    .optional(),
  splitMode: z
    .enum(["equal", "ratio", "exact"], {
      message: "分帳模式須為 equal、ratio 或 exact",
    })
    .optional()
    .default("equal"),
  splits: z
    .array(
      z.object({
        userId: z.string().trim().min(1, "無效的分攤成員編號"),
        shareMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR).optional(),
        weight: z.number().finite().positive().max(10_000).optional(),
      }),
    )
    .max(100)
    .optional(),
  exchangeRateOverride: z
    .number({ message: "覆寫匯率須為數字" })
    .finite("覆寫匯率無效")
    .positive("覆寫匯率必須大於 0")
    .max(MAX_FX_RATE, "覆寫匯率超出上限")
    .optional()
    .nullable()
    .transform((val) => val ?? null),
  note: optionalNullableTrimmedText(500, "備註不可超過 500 個字元").transform(
    (v) => v ?? null,
  ),
});

export type CreateShoppingItemInput = z.input<typeof createShoppingItemSchema>;
export type UpdateShoppingItemInput = z.input<typeof updateShoppingItemSchema>;
export type ConvertShoppingItemToExpenseInput = z.input<
  typeof convertShoppingItemToExpenseSchema
>;
export type ParsedCreateShoppingItemInput = z.output<
  typeof createShoppingItemSchema
>;
export type ParsedUpdateShoppingItemInput = z.output<
  typeof updateShoppingItemSchema
>;
export type ParsedConvertShoppingItemToExpenseInput = z.output<
  typeof convertShoppingItemToExpenseSchema
>;
