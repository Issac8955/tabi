import { z } from "zod";
import {
  BOOKING_STATUSES,
  ITINERARY_CATEGORIES,
  TRANSIT_MODES,
} from "@/lib/constants";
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

export const transitMetaSchema = z
  .object({
    mode: z.enum(TRANSIT_MODES, {
      message: "無效的交通方式",
    }),
    lineName: nullableTrimmedString(80, "路線／班次名稱不可超過 80 個字元"),
    platformOrGate: nullableTrimmedString(40, "月台／閘口不可超過 40 個字元"),
    durationMinutes: z
      .number({ message: "車程分鐘數須為整數" })
      .int("車程分鐘數須為整數")
      .min(1, "車程至少需 1 分鐘")
      .max(10080, "車程不可超過 10080 分鐘")
      .optional()
      .nullable()
      .transform((value) => value ?? null),
    fareAmount: z
      .number({ message: "票價／費用須為數字" })
      .finite("票價／費用數值無效")
      .min(0, "票價／費用不可為負數")
      .max(100_000_000, "票價／費用數值過大")
      .optional()
      .nullable()
      .transform((value) => value ?? null),
    fareCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null))
      .refine(
        (value) => value === null || /^[A-Z]{3}$/.test(value),
        "交通費用幣別須為 3 碼大寫英文字母",
      ),
    contactNote: nullableTrimmedString(200, "交通聯絡／包車備註不可超過 200 個字元"),
  })
  .optional()
  .nullable()
  .transform((value) => value ?? null);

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
  isTimeLocked: z.boolean().optional().default(false),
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
  transitMeta: transitMetaSchema,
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

export const updateItineraryItemSchema = itineraryItemBaseSchema
  .extend({
    expectedVersion: z
      .number({ message: "版本號須為正整數" })
      .int("版本號須為正整數")
      .min(1, "版本號須為正整數")
      .optional(),
  })
  .superRefine(validateItineraryItemRules);

export const updateTripDaySchema = z.object({
  title: nullableTrimmedString(100, "當日主題不可超過 100 個字元"),
  notes: nullableTrimmedString(1000, "當日備註不可超過 1000 個字元"),
});

const optionalExpectedTripVersion = z
  .number({ message: "旅程版本號須為正整數" })
  .int("旅程版本號須為正整數")
  .min(1, "旅程版本號須為正整數")
  .optional();

export const reorderItineraryItemSchema = z.object({
  itemId: z.string().trim().min(1, "缺少項目識別碼"),
  direction: z.enum(["up", "down"], {
    message: "排序方向須為 up 或 down",
  }),
  expectedTripVersion: optionalExpectedTripVersion,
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
  expectedTripVersion: optionalExpectedTripVersion,
});

export const reorderOrMoveItineraryItemSchema = z.union([
  reorderItineraryItemSchema,
  moveItineraryItemSchema,
]);

export const swapTripDaysSchema = z
  .object({
    sourceDayId: z.string().trim().min(1, "請選擇來源天數"),
    targetDayId: z.string().trim().min(1, "請選擇目標天數"),
    expectedTripVersion: optionalExpectedTripVersion,
  })
  .refine((data) => data.sourceDayId !== data.targetDayId, {
    path: ["targetDayId"],
    message: "來源天數與目標天數不可相同",
  });

export const copyTripDaySchema = z
  .object({
    sourceDayId: z.string().trim().min(1, "請選擇來源天數"),
    targetDayId: z.string().trim().min(1, "請選擇目標天數"),
    expectedTripVersion: optionalExpectedTripVersion,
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

export const MAX_BATCH_IMPORT_ITEMS = 30;

const batchImportItemSchema = z
  .object({
    category: z
      .enum(ITINERARY_CATEGORIES, {
        message: "無效的行程分類",
      })
      .optional()
      .default("attraction"),
    title: z
      .string()
      .trim()
      .min(1, "請輸入行程名稱")
      .max(120, "行程名稱不可超過 120 個字元"),
    startTime: nullableTimeSchema,
    endTime: nullableTimeSchema,
    locationName: nullableTrimmedString(120, "地點名稱不可超過 120 個字元"),
    address: nullableTrimmedString(255, "地址不可超過 255 個字元"),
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
  })
  .superRefine((data, ctx) => {
    if (data.startTime && data.endTime && data.endTime < data.startTime) {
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
  });

export const batchCreateItineraryItemsSchema = z.object({
  tripDayId: z.string().trim().min(1, "請選擇要匯入的目標天數"),
  items: z
    .array(batchImportItemSchema)
    .min(1, "請至少提供一筆要匯入的行程項目")
    .max(
      MAX_BATCH_IMPORT_ITEMS,
      `單次批次匯入不可超過 ${MAX_BATCH_IMPORT_ITEMS} 筆行程`,
    ),
});

export const resolveMapUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "請貼上 Google Maps 分享網址")
    .max(2048, "網址不可超過 2048 個字元"),
});

export const patchItineraryItemOpsSchema = z
  .object({
    isTimeLocked: z.boolean().optional(),
    arrived: z.boolean().optional(),
    arrivedAt: z
      .union([z.null(), z.string().datetime({ message: "到達時間格式無效" })])
      .optional(),
    expectedVersion: z
      .number({ message: "版本號須為正整數" })
      .int("版本號須為正整數")
      .min(1, "版本號須為正整數")
      .optional(),
  })
  .refine(
    (data) =>
      data.isTimeLocked !== undefined ||
      data.arrived !== undefined ||
      data.arrivedAt !== undefined,
    { message: "請提供欲更新的現場操作欄位" },
  );

export const shiftTripDayScheduleSchema = z.object({
  startItemId: z.string().trim().min(1, "請選擇要開始順延的行程項目"),
  deltaMinutes: z
    .number({ message: "順延分鐘數須為整數" })
    .int("順延分鐘數須為整數")
    .min(-720, "單次調整不可超過 -720 分鐘")
    .max(720, "單次調整不可超過 +720 分鐘")
    .refine((val) => val !== 0, "調整分鐘數不可為 0"),
  expectedTripVersion: optionalExpectedTripVersion,
  expectedItemVersions: z
    .record(
      z.string().min(1),
      z.number().int().min(1),
    )
    .optional(),
});

export type CreateItineraryItemInput = z.input<typeof createItineraryItemSchema>;
export type UpdateItineraryItemInput = z.input<typeof updateItineraryItemSchema>;
export type ParsedItineraryItemInput = z.output<typeof createItineraryItemSchema>;
export type ParsedUpdateItineraryItemInput = z.output<
  typeof updateItineraryItemSchema
>;
export type UpdateTripDayInput = z.input<typeof updateTripDaySchema>;
export type ReorderItineraryItemInput = z.input<
  typeof reorderItineraryItemSchema
>;
export type MoveItineraryItemInput = z.input<typeof moveItineraryItemSchema>;
export type SwapTripDaysInput = z.input<typeof swapTripDaysSchema>;
export type CopyTripDayInput = z.input<typeof copyTripDaySchema>;
export type PlanBSwapRequestInput = z.input<typeof planBSwapRequestSchema>;
export type BatchCreateItineraryItemsInput = z.input<
  typeof batchCreateItineraryItemsSchema
>;
export type ParsedBatchCreateItineraryItemsInput = z.output<
  typeof batchCreateItineraryItemsSchema
>;
export type ResolveMapUrlInput = z.input<typeof resolveMapUrlSchema>;
export type PatchItineraryItemOpsInput = z.input<
  typeof patchItineraryItemOpsSchema
>;
export type ShiftTripDayScheduleInput = z.input<
  typeof shiftTripDayScheduleSchema
>;
