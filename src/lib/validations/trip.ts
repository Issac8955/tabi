import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";
import type { EmergencyInfo, QuickLinkItem } from "@/db/schema";
import { DEFAULT_BASE_CURRENCY } from "@/lib/constants";
import {
  calculateTripDayCount,
  isValidIanaTimeZone,
  isValidIsoDate,
} from "@/lib/date";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import { MAX_FX_RATE } from "@/lib/fx";
import { isSafeHttpUrl } from "@/lib/maps";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

export const MAX_TRIP_DAYS = 365;

function nullableSafePhoneSchema(label: string) {
  return z
    .string()
    .trim()
    .max(32, `${label}長度不可超過 32 個字元`)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine(
      (value) => value === null || isValidLocalPhone(value),
      `${label}僅限數字、+、-、空白與括號（3–32 碼，至少 3 位數字）`,
    );
}

function nullableTrimmedString(maxLength: number, maxErrorMessage: string) {
  return z
    .string()
    .trim()
    .max(maxLength, maxErrorMessage)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null));
}

export const emergencyInfoSchema = z
  .object({
    insurancePolicyNumber: nullableTrimmedString(
      100,
      "旅遊保險單號不可超過 100 個字元",
    ),
    insurance24hHotline: nullableSafePhoneSchema("24 小時保險熱線"),
    localMedicalPhone: nullableSafePhoneSchema("當地緊急醫療電話"),
    localPolicePhone: nullableSafePhoneSchema("當地報警電話"),
    consulatePhone: nullableSafePhoneSchema("領事館／駐外代表處電話"),
    dietaryRestrictionsNote: nullableTrimmedString(
      500,
      "飲食忌口與過敏說明不可超過 500 個字元",
    ),
  })
  .transform((info): EmergencyInfo | null => {
    const nonEmptyEntries = Object.entries(info).filter(
      ([, v]) => v !== null && v !== undefined && v !== "",
    );
    if (nonEmptyEntries.length === 0) {
      return null;
    }
    return Object.fromEntries(nonEmptyEntries) as EmergencyInfo;
  });

export const quickLinkItemSchema = z.object({
  id: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : createId())),
  title: z
    .string()
    .trim()
    .min(1, "請輸入常用連結標題")
    .max(80, "連結標題不可超過 80 個字元"),
  url: z
    .string()
    .trim()
    .min(1, "請輸入連結網址")
    .max(2048, "連結網址不可超過 2048 個字元")
    .refine(
      isSafeHttpUrl,
      "常用連結僅允許 http:// 或 https:// 開頭的合法網址",
    ),
  note: nullableTrimmedString(160, "連結備註不可超過 160 個字元"),
});

export const quickLinksSchema = z
  .array(quickLinkItemSchema)
  .max(30, "常用連結最多可儲存 30 筆")
  .nullable()
  .transform((items): QuickLinkItem[] | null =>
    items && items.length > 0 ? items : null,
  );

export const updateTripEmergencyAndLinksSchema = z.object({
  emergencyInfo: emergencyInfoSchema
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  quickLinks: quickLinksSchema.optional().transform((value) => value ?? null),
});

export function sanitizeEmergencyInfo(
  raw: EmergencyInfo | null | undefined,
): EmergencyInfo | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const candidate: EmergencyInfo = {
    insurancePolicyNumber:
      typeof raw.insurancePolicyNumber === "string"
        ? raw.insurancePolicyNumber.trim().slice(0, 100) || null
        : null,
    insurance24hHotline:
      typeof raw.insurance24hHotline === "string" &&
      isValidLocalPhone(raw.insurance24hHotline)
        ? raw.insurance24hHotline.trim()
        : null,
    localMedicalPhone:
      typeof raw.localMedicalPhone === "string" &&
      isValidLocalPhone(raw.localMedicalPhone)
        ? raw.localMedicalPhone.trim()
        : null,
    localPolicePhone:
      typeof raw.localPolicePhone === "string" &&
      isValidLocalPhone(raw.localPolicePhone)
        ? raw.localPolicePhone.trim()
        : null,
    consulatePhone:
      typeof raw.consulatePhone === "string" &&
      isValidLocalPhone(raw.consulatePhone)
        ? raw.consulatePhone.trim()
        : null,
    dietaryRestrictionsNote:
      typeof raw.dietaryRestrictionsNote === "string"
        ? raw.dietaryRestrictionsNote.trim().slice(0, 500) || null
        : null,
  };

  const parsed = emergencyInfoSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function sanitizeQuickLinks(
  raw: QuickLinkItem[] | null | undefined,
): QuickLinkItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const safeLinks: QuickLinkItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const parsed = quickLinkItemSchema.safeParse(item);
    if (parsed.success) {
      safeLinks.push(parsed.data);
    }
    if (safeLinks.length >= 30) break;
  }
  return safeLinks;
}

export const lockedFxRatesSchema = z
  .record(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "貨幣代碼須為 3 碼大寫英文字母"),
    z
      .number({ message: "匯率須為數字" })
      .finite("匯率數值無效")
      .positive("所有鎖定匯率必須大於 0")
      .max(MAX_FX_RATE, "匯率數值超出上限"),
  )
  .nullable()
  .transform((rates): Record<string, number> | null => {
    if (!rates) return null;
    const normalized: Record<string, number> = {};
    for (const [key, val] of Object.entries(rates)) {
      normalized[key.trim().toUpperCase()] = val;
    }
    return Object.keys(normalized).length > 0 ? normalized : null;
  });

export const budgetLimitMinorSchema = z
  .number({ message: "預算上限須為整數" })
  .int("預算上限須為整數最小貨幣單位")
  .min(0, "預算上限不可小於 0")
  .max(MAX_AMOUNT_MINOR, "預算上限超出系統上限")
  .nullable();

export const expectedTripVersionSchema = z
  .number({ message: "旅程版本號須為正整數" })
  .int("旅程版本號須為正整數")
  .min(1, "旅程版本號須為正整數")
  .optional();

export const updateTripFinanceSettingsSchema = z
  .object({
    lockedFxRates: lockedFxRatesSchema.optional(),
    budgetLimitMinor: budgetLimitMinorSchema.optional(),
    expectedTripVersion: expectedTripVersionSchema,
  })
  .refine(
    (data) =>
      data.lockedFxRates !== undefined || data.budgetLimitMinor !== undefined,
    "請提供至少一項旅程財務設定（鎖定匯率或預算上限）",
  );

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
  centerLat: z
    .number({ message: "中心緯度須為數字" })
    .finite("中心緯度數值無效")
    .min(-90, "中心緯度須介於 -90 至 90")
    .max(90, "中心緯度須介於 -90 至 90")
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  centerLng: z
    .number({ message: "中心經度須為數字" })
    .finite("中心經度數值無效")
    .min(-180, "中心經度須介於 -180 至 180")
    .max(180, "中心經度須介於 -180 至 180")
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  emergencyInfo: emergencyInfoSchema.optional().nullable(),
  quickLinks: quickLinksSchema.optional(),
  lockedFxRates: lockedFxRatesSchema.optional(),
  budgetLimitMinor: budgetLimitMinorSchema.optional(),
});

function validateTripDateRange(
  data: z.infer<typeof tripBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if ((data.centerLat !== null) !== (data.centerLng !== null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [data.centerLat === null ? "centerLat" : "centerLng"],
      message: "目的地中心緯度與經度必須同時填寫或同時留空",
    });
  }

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
export const updateTripSchema = tripBaseSchema
  .extend({
    expectedTripVersion: expectedTripVersionSchema,
  })
  .superRefine(validateTripDateRange);

export const deleteTripConfirmSchema = z.object({
  confirmTitle: z.string().trim().min(1, "請輸入旅程名稱以確認刪除"),
});

export const setTripArchivedSchema = z.object({
  archived: z.boolean({ message: "archived 須為布林值" }),
});

export const updateTripTimezoneSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, "請選擇目的地時區")
    .refine(isValidIanaTimeZone, "無效的 IANA 時區代碼"),
  expectedTripVersion: expectedTripVersionSchema,
});

export const cloneTripBlueprintSchema = z.object({
  startDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "出發日期格式無效（須為 YYYY-MM-DD）"),
  title: z
    .string()
    .trim()
    .max(100, "旅程名稱不可超過 100 個字元")
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  includePins: z.boolean().optional().default(true),
  includeBudgetStructure: z.boolean().optional().default(false),
  includeSharedPacking: z.boolean().optional().default(false),
});

export type CreateTripInput = z.input<typeof createTripSchema>;
export type UpdateTripInput = z.input<typeof updateTripSchema>;
export type ParsedTripInput = z.output<typeof createTripSchema>;
export type ParsedUpdateTripInput = z.output<typeof updateTripSchema>;
export type UpdateTripFinanceSettingsInput = z.input<
  typeof updateTripFinanceSettingsSchema
>;
export type ParsedTripFinanceSettingsInput = z.output<
  typeof updateTripFinanceSettingsSchema
>;
export type SetTripArchivedInput = z.input<typeof setTripArchivedSchema>;
export type UpdateTripTimezoneInput = z.input<typeof updateTripTimezoneSchema>;
export type CloneTripBlueprintInput = z.input<typeof cloneTripBlueprintSchema>;
export type ParsedCloneTripBlueprintInput = z.output<
  typeof cloneTripBlueprintSchema
>;
