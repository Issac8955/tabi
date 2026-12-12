import { z } from "zod";
import { ITINERARY_CATEGORIES } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/date";
import { MAX_FX_RATE } from "@/lib/fx";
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
  weight: z
    .number({ message: "比例份數須為數字" })
    .finite("比例份數無效")
    .positive("比例份數須大於 0")
    .max(10_000, "比例份數超出上限")
    .optional(),
});

const expensePayerEntrySchema = z.object({
  userId: z.string().trim().min(1, "無效的付款成員編號"),
  amountMinor: z
    .number()
    .int("墊付金額須為整數最小貨幣單位")
    .positive("墊付金額須大於 0")
    .max(MAX_AMOUNT_MINOR, "墊付金額超出上限"),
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
  kittyId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  isPersonal: z.boolean().optional().default(false),
  paidByUserId: z.string().trim().min(1, "請選擇付款人").optional(),
  payers: z
    .array(expensePayerEntrySchema)
    .min(1, "至少須有一位付款成員")
    .max(100, "付款人數不可超過 100 人")
    .optional(),
  currency: currencySchema,
  amountMinor: z
    .number()
    .int("支出金額須為整數最小貨幣單位")
    .positive("支出金額須大於 0")
    .max(MAX_AMOUNT_MINOR, "支出金額超出上限"),
  taxOrServiceMinor: z
    .number()
    .int("稅金／服務費須為整數最小貨幣單位")
    .min(0, "稅金／服務費不可小於 0")
    .max(MAX_AMOUNT_MINOR, "稅金／服務費超出上限")
    .optional()
    .default(0),
  exchangeRateMicros: z
    .number()
    .int("匯率微率須為正整數")
    .positive("匯率須大於 0")
    .max(MAX_RATE_MICROS, "匯率數值超出上限")
    .optional(),
  exchangeRateOverride: z
    .number({ message: "覆寫匯率須為數字" })
    .finite("覆寫匯率無效")
    .positive("覆寫匯率必須大於 0")
    .max(MAX_FX_RATE, "覆寫匯率超出上限")
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  splitMode: z
    .enum(["equal", "ratio", "exact", "custom"], {
      message: "分帳模式須為 equal、ratio 或 exact",
    })
    .default("equal")
    .transform((mode): "equal" | "ratio" | "exact" =>
      mode === "custom" ? "exact" : mode,
    ),
  splits: z
    .array(expenseSplitEntrySchema)
    .max(100, "分攤人數不可超過 100 人")
    .optional()
    .default([]),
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
  const grandTotalMinor = data.amountMinor + data.taxOrServiceMinor;
  if (grandTotalMinor > MAX_AMOUNT_MINOR) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["taxOrServiceMinor"],
      message: "含稅總金額超出系統上限",
    });
    return;
  }

  if (data.kittyId && data.isPersonal) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["isPersonal"],
      message: "公數現金袋支出不可設為純個人記帳",
    });
    return;
  }

  if (data.isPersonal) {
    return;
  }

  if (!data.kittyId && !data.paidByUserId && (!data.payers || data.payers.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["paidByUserId"],
      message: "請選擇付款人或填寫多人墊付明細",
    });
    return;
  }

  if (data.payers && data.payers.length > 0) {
    const seenPayers = new Set<string>();
    let payerSum = 0;
    for (const payer of data.payers) {
      if (seenPayers.has(payer.userId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payers"],
          message: "付款名單不可包含重複成員",
        });
        return;
      }
      seenPayers.add(payer.userId);
      payerSum += payer.amountMinor;
    }

    if (payerSum !== grandTotalMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payers"],
        message: "多人墊付金額總和必須等於含稅總金額",
      });
      return;
    }
  }

  if (data.splits.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["splits"],
      message: "至少須選擇一位分攤成員",
    });
    return;
  }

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

  if (data.splitMode === "ratio") {
    for (const split of data.splits) {
      if (split.weight === undefined || !Number.isFinite(split.weight) || split.weight <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["splits"],
          message: "按比例分攤須為每位參與者填寫大於 0 的份數",
        });
        return;
      }
    }
  }

  if (data.splitMode === "exact") {
    let sum = 0;
    for (const split of data.splits) {
      if (split.shareMinor === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["splits"],
          message: "指定金額分帳須填寫每位參與者的分攤金額",
        });
        return;
      }
      sum += split.shareMinor;
    }

    if (sum !== grandTotalMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["splits"],
        message: "指定分攤金額總和必須等於含稅總金額",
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

export const createSettlementSchema = z
  .object({
    fromUserId: z.string().trim().min(1, "請選擇還款人"),
    toUserId: z.string().trim().min(1, "請選擇收款人"),
    amountMinor: z
      .number()
      .int("還款金額須為整數最小貨幣單位")
      .positive("還款金額須大於 0")
      .max(MAX_AMOUNT_MINOR, "還款金額超出上限"),
    currency: currencySchema,
    settledAt: z
      .string()
      .trim()
      .optional()
      .refine((val) => {
        if (!val) return true;
        return !Number.isNaN(Date.parse(val));
      }, "還款時間格式無效"),
    note: z
      .string()
      .trim()
      .max(300, "備註不可超過 300 個字元")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .refine(
    (data) => data.fromUserId !== data.toUserId,
    "還款人與收款人不可為同一位成員",
  );

export type CreateExpenseInput = z.input<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;
export type ParsedExpenseInput = z.output<typeof createExpenseSchema>;
export type UpsertExchangeRateInput = z.input<typeof upsertExchangeRateSchema>;
export type ParsedUpsertExchangeRateInput = z.output<
  typeof upsertExchangeRateSchema
>;
export type CreateSettlementInput = z.input<typeof createSettlementSchema>;
export type ParsedCreateSettlementInput = z.output<
  typeof createSettlementSchema
>;
