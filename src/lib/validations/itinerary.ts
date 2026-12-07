import { z } from "zod";
import { BOOKING_STATUSES, ITINERARY_CATEGORIES } from "@/lib/constants";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import { isSafeHttpUrl } from "@/lib/maps";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function nullableTrimmedString(maxLength: number, maxErrorMessage: string) {
  return z
    .string()
    .trim()
    .max(maxLength, maxErrorMessage)
    .optional()
    .nullable()
    .transform((value) => {
      if (!value) {
        return null;
      }
      return value.length > 0 ? value : null;
    });
}

const nullableTimeSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => value === null || TIME_PATTERN.test(value),
    "時間格式須為 HH:mm（例如 09:30）",
  );

const nullableMapUrlSchema = z
  .string()
  .trim()
  .max(2048, "地圖連結不可超過 2048 個字元")
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => value === null || isSafeHttpUrl(value),
    "地圖連結僅允許 http:// 或 https:// 網址",
  );

const nullableLocalPhoneSchema = z
  .string()
  .trim()
  .max(32, "當地電話不可超過 32 個字元")
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => value === null || isValidLocalPhone(value),
    "當地電話僅允許數字、+、-、空白與括號（須含至少 3 位數字）",
  );

const itineraryItemBaseSchema = z.object({
  tripDayId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  spanEndDayId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  status: z.enum(["scheduled", "wishlist"], {
    message: "項目狀態須為 scheduled 或 wishlist",
  }),
  bookingStatus: z
    .enum(BOOKING_STATUSES, {
      message: "預訂狀態須為 unbooked、booked、waitlist 或 cancelled",
    })
    .optional()
    .default("unbooked"),
  isPlanB: z.boolean().optional().default(false),
  category: z.enum(ITINERARY_CATEGORIES, {
    message: "無效的行程分類",
  }),
  title: z
    .string()
    .trim()
    .min(1, "請輸入行程名稱")
    .max(120, "行程名稱不可超過 120 個字元"),
  startTime: nullableTimeSchema,
  endTime: nullableTimeSchema,
  locationName: nullableTrimmedString(120, "地點名稱不可超過 120 個字元"),
  address: nullableTrimmedString(255, "地址不可超過 255 個字元"),
  localName: nullableTrimmedString(120, "當地名稱不可超過 120 個字元"),
  localAddress: nullableTrimmedString(255, "當地地址不可超過 255 個字元"),
  localPhone: nullableLocalPhoneSchema,
  mapUrl: nullableMapUrlSchema,
  lat: z
    .number()
    .finite("緯度數值無效")
    .min(-90, "緯度須介於 -90 至 90")
    .max(90, "緯度須介於 -90 至 90")
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  lng: z
    .number()
    .finite("經度數值無效")
    .min(-180, "經度須介於 -180 至 180")
    .max(180, "經度須介於 -180 至 180")
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  notes: nullableTrimmedString(2000, "備註不可超過 2000 個字元"),
});

function validateItineraryItemRules(
  data: z.output<typeof itineraryItemBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if (data.status === "scheduled" && !data.tripDayId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tripDayId"],
      message: "已排程項目必須指定對應天數",
    });
  }

  if (data.status === "wishlist" && data.tripDayId !== null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tripDayId"],
      message: "靈感清單項目不可綁定天數",
    });
  }

  if (data.status === "wishlist" && data.isPlanB) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["isPlanB"],
      message: "靈感清單項目不可設為 Plan B 備案",
    });
  }

  if (data.status === "wishlist" && data.spanEndDayId !== null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["spanEndDayId"],
      message: "靈感清單項目不可設為跨日行程",
    });
  }

  if (data.spanEndDayId !== null && data.isPlanB) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["isPlanB"],
      message: "跨日住宿／航班項目不可同時設為 Plan B",
    });
  }

  if (
    data.spanEndDayId !== null &&
    data.tripDayId !== null &&
    data.spanEndDayId === data.tripDayId
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["spanEndDayId"],
      message: "跨日結束天數必須晚於開始天數",
    });
  }

  // Only enforce same-day endTime >= startTime when it is not a multi-day span
  if (
    data.spanEndDayId === null &&
    data.startTime &&
    data.endTime &&
    data.endTime < data.startTime
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endTime"],
      message: "結束時間不可早於開始時間",
    });
  }

  if ((data.lat !== null) !== (data.lng !== null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [data.lat === null ? "lat" : "lng"],
      message: "緯度與經度必須同時填寫或同時留空",
    });
  }
}

export const createItineraryItemSchema = itineraryItemBaseSchema.superRefine(
  validateItineraryItemRules,
);

export const updateItineraryItemSchema = itineraryItemBaseSchema.superRefine(
  validateItineraryItemRules,
);

export const updateTripDaySchema = z.object({
  title: nullableTrimmedString(100, "當日主題不可超過 100 個字元"),
  notes: nullableTrimmedString(1000, "當日備註不可超過 1000 個字元"),
});

export const reorderItineraryItemSchema = z.object({
  itemId: z.string().trim().min(1, "缺少項目識別碼"),
  direction: z.enum(["up", "down"], {
    message: "排序方向須為 up 或 down",
  }),
});

export const moveItineraryItemSchema = z.object({
  itemId: z.string().trim().min(1, "缺少項目識別碼"),
  targetTripDayId: z
    .string()
    .trim()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  targetIndex: z
    .number({ message: "目標索引須為整數" })
    .int("目標索引須為整數")
    .min(0, "目標索引不可為負數"),
});

export const reorderOrMoveItineraryItemSchema = z.union([
  reorderItineraryItemSchema,
  moveItineraryItemSchema,
]);

export const swapTripDaysSchema = z
  .object({
    sourceDayId: z.string().trim().min(1, "請選擇來源天數"),
    targetDayId: z.string().trim().min(1, "請選擇目標天數"),
  })
  .refine((data) => data.sourceDayId !== data.targetDayId, {
    path: ["targetDayId"],
    message: "來源天數與目標天數不可相同",
  });

export const copyTripDaySchema = z
  .object({
    sourceDayId: z.string().trim().min(1, "請選擇來源天數"),
    targetDayId: z.string().trim().min(1, "請選擇目標天數"),
  })
  .refine((data) => data.sourceDayId !== data.targetDayId, {
    path: ["targetDayId"],
    message: "來源天數與目標天數不可相同",
  });

export const planBSwapRequestSchema = z.union([
  z.object({
    action: z.literal("promote"),
  }),
  z.object({
    action: z.literal("demote"),
  }),
  z.object({
    action: z.literal("swap").optional().default("swap"),
    targetMainItemId: z.string().trim().min(1, "請選擇要互換的主行程項目"),
  }),
]);

export type CreateItineraryItemInput = z.input<typeof createItineraryItemSchema>;
export type UpdateItineraryItemInput = z.input<typeof updateItineraryItemSchema>;
export type ParsedItineraryItemInput = z.output<typeof createItineraryItemSchema>;
export type UpdateTripDayInput = z.input<typeof updateTripDaySchema>;
export type ReorderItineraryItemInput = z.input<
  typeof reorderItineraryItemSchema
>;
export type MoveItineraryItemInput = z.input<typeof moveItineraryItemSchema>;
export type SwapTripDaysInput = z.input<typeof swapTripDaysSchema>;
export type CopyTripDayInput = z.input<typeof copyTripDaySchema>;
export type PlanBSwapRequestInput = z.input<typeof planBSwapRequestSchema>;
