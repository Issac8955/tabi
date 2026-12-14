import { z } from "zod";

const TIME_24H_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const optionalDateTimeSchema = z
  .union([z.string().trim(), z.date(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "截止時間格式無效",
        });
        return z.NEVER;
      }
      return value;
    }
    const parsedMs = Date.parse(value);
    if (Number.isNaN(parsedMs)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "截止時間須為有效的 ISO 日期時間",
      });
      return z.NEVER;
    }
    return new Date(parsedMs);
  });

export const pollOptionInputSchema = z.object({
  title: z
    .string({ message: "請輸入選項標題" })
    .trim()
    .min(1, "選項標題不可為空")
    .max(120, "選項標題不可超過 120 個字元"),
  note: z
    .string()
    .trim()
    .max(240, "選項備註不可超過 240 個字元")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  wishlistItemId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const createTripPollSchema = z.object({
  question: z
    .string({ message: "請輸入投票問題" })
    .trim()
    .min(1, "請輸入投票問題")
    .max(200, "投票問題不可超過 200 個字元"),
  allowMultiple: z.boolean().default(false),
  closesAt: optionalDateTimeSchema,
  options: z
    .array(pollOptionInputSchema, { message: "請提供至少 2 個投票選項" })
    .min(2, "至少須包含 2 個投票選項")
    .max(10, "單一投票最多 10 個選項"),
});

export const updateTripPollSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, "投票問題不可為空")
      .max(200, "投票問題不可超過 200 個字元")
      .optional(),
    status: z
      .enum(["open", "closed"], {
        message: "投票狀態僅可更新為 open 或 closed",
      })
      .optional(),
    closesAt: optionalDateTimeSchema,
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "未提供任何可更新的欄位",
  });

export const voteTripPollSchema = z.object({
  optionId: z
    .string({ message: "請選擇投票選項" })
    .trim()
    .min(1, "請選擇投票選項"),
});

export const promoteTripPollSchema = z.object({
  optionId: z
    .string({ message: "請選擇要採用排入的選項" })
    .trim()
    .min(1, "請選擇要採用排入的選項"),
  targetDay: z
    .string({ message: "請指定要排入的天數" })
    .trim()
    .min(1, "請指定要排入的天數"),
  startTime: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v, ctx) => {
      if (v === undefined) return undefined;
      if (v === null || v === "") return null;
      if (!TIME_24H_REGEX.test(v)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "開始時間須為 HH:MM（24 小時制）",
        });
        return z.NEVER;
      }
      return v;
    }),
});

export type CreateTripPollInput = z.input<typeof createTripPollSchema>;
export type ParsedCreateTripPollInput = z.output<typeof createTripPollSchema>;
export type UpdateTripPollInput = z.input<typeof updateTripPollSchema>;
export type VoteTripPollInput = z.input<typeof voteTripPollSchema>;
export type PromoteTripPollInput = z.input<typeof promoteTripPollSchema>;
