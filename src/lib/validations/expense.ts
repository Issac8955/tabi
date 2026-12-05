import { z } from "zod";
import { ITINERARY_CATEGORIES } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/date";
import { MAX_AMOUNT_MINOR, MAX_RATE_MICROS } from "@/lib/money";

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母");

const expenseSplitEntrySchema = z.object({
  userId: z.string().trim().min(1, "無效的參與成員編號"),
  shareMinor: z
    .number()
    .int("分攤金額須為整數最小貨幣單位")
    .min(0, "分攤金額不可小於 0")
    .max(MAX_AMOUNT_MINOR, "分攤金額超出上限")
    .optional(),
});

const expenseBaseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "請輸入支出項目名稱")
    .max(120, "支出名稱不可超過 120 個字元"),
  category: z.enum(ITINERARY_CATEGORIES, {
    message: "無效的支出分類",
  }),
  expenseDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "支出日期格式無效（須為 YYYY-MM-DD）"),
  itineraryItemId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  paidByUserId: z.string().trim().min(1, "請選擇付款人"),
  currency: currencySchema,
  amountMinor: z
    .number()
    .int("支出金額須為整數最小貨幣單位")
    .positive("支出金額須大於 0")
    .max(MAX_AMOUNT_MINOR, "支出金額超出上限"),
  exchangeRateMicros: z
    .number()
    .int("匯率微率須為正整數")
    .positive("匯率須大於 0")
    .max(MAX_RATE_MICROS, "匯率數值超出上限")
    .optional(),
  splitMode: z.enum(["equal", "custom"], {
    message: "分帳模式須為 equal 或 custom",
  }),
  splits: z
    .array(expenseSplitEntrySchema)
    .min(1, "至少須選擇一位分攤成員")
    .max(100, "分攤人數不可超過 100 人"),
  saveExchangeRate: z.boolean().optional().default(true),
  notes: z
    .string()
    .trim()
    .max(1000, "備註不可超過 1000 個字元")
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

function validateExpenseRules(
  data: z.output<typeof expenseBaseSchema>,
  ctx: z.RefinementCtx,
) {
  const seenUserIds = new Set<string>();
  for (const split of data.splits) {
    if (seenUserIds.has(split.userId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["splits"],
        message: "分攤名單不可包含重複成員",
      });
      return;
    }
    seenUserIds.add(split.userId);
  }

  if (data.splitMode === "custom") {
    let sum = 0;
    for (const split of data.splits) {
      if (split.shareMinor === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["splits"],
          message: "自訂分帳須填寫每位參與者的分攤金額",
        });
        return;
      }
      sum += split.shareMinor;
    }

    if (sum !== data.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["splits"],
        message: "自訂分攤總和必須等於支出總金額",
      });
    }
  }
}

export const createExpenseSchema =
  expenseBaseSchema.superRefine(validateExpenseRules);
export const updateExpenseSchema =
  expenseBaseSchema.superRefine(validateExpenseRules);

export const upsertExchangeRateSchema = z.object({
  currency: currencySchema,
  rateToBaseMicros: z
    .number()
    .int("匯率微率須為正整數")
    .positive("匯率須大於 0")
    .max(MAX_RATE_MICROS, "匯率數值超出上限"),
});

export type CreateExpenseInput = z.input<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;
export type ParsedExpenseInput = z.output<typeof createExpenseSchema>;
export type UpsertExchangeRateInput = z.input<typeof upsertExchangeRateSchema>;
export type ParsedUpsertExchangeRateInput = z.output<
  typeof upsertExchangeRateSchema
>;
