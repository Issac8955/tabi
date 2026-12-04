import { z } from "zod";
import { DEFAULT_BASE_CURRENCY } from "@/lib/constants";
import {
  calculateTripDayCount,
  isValidIanaTimeZone,
  isValidIsoDate,
} from "@/lib/date";

export const MAX_TRIP_DAYS = 365;

const tripBaseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "請輸入旅程名稱")
    .max(100, "旅程名稱不可超過 100 個字元"),
  destination: z
    .string()
    .trim()
    .min(1, "請輸入目的地")
    .max(100, "目的地不可超過 100 個字元"),
  startDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "出發日期格式無效（須為 YYYY-MM-DD）"),
  endDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "回程日期格式無效（須為 YYYY-MM-DD）"),
  timezone: z
    .string()
    .trim()
    .min(1, "請選擇目的地時區")
    .refine(isValidIanaTimeZone, "無效的 IANA 時區代碼"),
  baseCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母")
    .default(DEFAULT_BASE_CURRENCY),
});

function validateTripDateRange(
  data: z.infer<typeof tripBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if (!isValidIsoDate(data.startDate) || !isValidIsoDate(data.endDate)) {
    return;
  }

  if (data.endDate < data.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: "回程日期不可早於出發日期",
    });
    return;
  }

  const dayCount = calculateTripDayCount(data.startDate, data.endDate);
  if (dayCount > MAX_TRIP_DAYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: `旅程天數不可超過 ${MAX_TRIP_DAYS} 天`,
    });
  }
}

export const createTripSchema = tripBaseSchema.superRefine(validateTripDateRange);
export const updateTripSchema = tripBaseSchema.superRefine(validateTripDateRange);

export const deleteTripConfirmSchema = z.object({
  confirmTitle: z.string().trim().min(1, "請輸入旅程名稱以確認刪除"),
});

export type CreateTripInput = z.input<typeof createTripSchema>;
export type UpdateTripInput = z.input<typeof updateTripSchema>;
export type ParsedTripInput = z.output<typeof createTripSchema>;
