import { z } from "zod";
import { SHARE_VIEW_MODES } from "@/db/schema";
import { isValidIsoDate } from "@/lib/date";

const CLONE_SUFFIX = "（複製）";
const MAX_TRIP_TITLE_LENGTH = 100;

export const cloneSharedTripSchema = z.object({
  startDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "出發日期格式無效（須為 YYYY-MM-DD）"),
  title: z
    .string()
    .trim()
    .max(
      MAX_TRIP_TITLE_LENGTH,
      `旅程名稱不可超過 ${MAX_TRIP_TITLE_LENGTH} 個字元`,
    )
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  includePins: z.boolean().optional().default(true),
  includeBudgetStructure: z.boolean().optional().default(false),
  includeSharedPacking: z.boolean().optional().default(false),
});

const shareExpiresAtSchema = z
  .union([
    z.null(),
    z
      .string()
      .trim()
      .transform((val) => (val.length === 0 ? null : val)),
  ])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const ms = Date.parse(val);
    if (Number.isNaN(ms)) {
      return Symbol.for("INVALID_DATE");
    }
    return new Date(ms);
  })
  .refine(
    (val) => val !== Symbol.for("INVALID_DATE"),
    "有效期限格式無效（請提供有效的 ISO 日期時間）",
  )
  .transform((val) => (val instanceof Date || val === null ? val : undefined));

export const updatePublicShareSettingsSchema = z
  .object({
    defaultViewMode: z
      .enum(SHARE_VIEW_MODES, {
        message: "分享顯示模式須為 standard 或 companion",
      })
      .optional(),
    showSharedTickets: z.boolean().optional(),
    expiresAt: shareExpiresAtSchema,
    password: z
      .union([
        z.null(),
        z.literal(""),
        z
          .string()
          .min(4, "通行密碼至少需 4 個字元")
          .max(64, "通行密碼不可超過 64 個字元"),
      ])
      .optional(),
  })
  .refine(
    (data) =>
      data.defaultViewMode !== undefined ||
      data.showSharedTickets !== undefined ||
      data.expiresAt !== undefined ||
      data.password !== undefined,
    "請提供至少一項分享設定",
  );

export const unlockPublicShareSchema = z.object({
  password: z
    .string({ message: "請輸入通行密碼" })
    .min(1, "請輸入通行密碼")
    .max(64, "通行密碼不可超過 64 個字元"),
});

export function buildDefaultCloneTitle(sourceTitle: string): string {
  const trimmed = sourceTitle.trim() || "未命名旅程";
  const maxBaseLength = MAX_TRIP_TITLE_LENGTH - CLONE_SUFFIX.length;
  const base =
    trimmed.length > maxBaseLength
      ? trimmed.slice(0, maxBaseLength)
      : trimmed;
  return `${base}${CLONE_SUFFIX}`;
}

export type CloneSharedTripInput = z.input<typeof cloneSharedTripSchema>;
export type ParsedCloneSharedTripInput = z.output<typeof cloneSharedTripSchema>;
export type UpdatePublicShareSettingsInput = z.input<
  typeof updatePublicShareSettingsSchema
>;
export type ParsedUpdatePublicShareSettingsInput = z.output<
  typeof updatePublicShareSettingsSchema
>;
export type UnlockPublicShareInput = z.input<typeof unlockPublicShareSchema>;
