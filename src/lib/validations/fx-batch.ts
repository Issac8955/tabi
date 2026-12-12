import { z } from "zod";
import { isValidIsoDate } from "@/lib/date";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母");

export const fxBatchBaseSchema = z.object({
  tripId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  baseCurrency: currencySchema,
  targetCurrency: currencySchema,
  baseAmountMinor: z
    .number()
    .int("實付基準幣金額須為整數最小貨幣單位")
    .positive("實付基準幣金額必須大於 0")
    .max(MAX_AMOUNT_MINOR, "實付金額超出上限"),
  targetAmountMinor: z
    .number()
    .int("換得外幣金額須為整數最小貨幣單位")
    .positive("換得外幣金額必須大於 0")
    .max(MAX_AMOUNT_MINOR, "外幣金額超出上限"),
  exchangedOn: z
    .string()
    .trim()
    .refine(isValidIsoDate, "換匯日期格式無效（須為 YYYY-MM-DD）"),
  note: z
    .string()
    .trim()
    .max(200, "找換店備註不可超過 200 個字元")
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export const createFxBatchSchema = fxBatchBaseSchema.superRefine((data, ctx) => {
  if (data.baseCurrency === data.targetCurrency) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["targetCurrency"],
      message: "基準貨幣與外幣不可相同",
    });
  }
});

export const updateFxBatchSchema = fxBatchBaseSchema.partial().superRefine((data, ctx) => {
  if (
    data.baseCurrency !== undefined &&
    data.targetCurrency !== undefined &&
    data.baseCurrency === data.targetCurrency
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["targetCurrency"],
      message: "基準貨幣與外幣不可相同",
    });
  }
});

export type CreateFxBatchInput = z.input<typeof createFxBatchSchema>;
export type UpdateFxBatchInput = z.input<typeof updateFxBatchSchema>;
