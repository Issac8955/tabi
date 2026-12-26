import { z } from "zod";
import {
  NOTIFICATION_TYPES,
  type NotificationType,
  isValidIanaTimeZone,
  isValidQuietTime,
} from "@/lib/notifications";

export { NOTIFICATION_TYPES, type NotificationType };

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES, {
  message: "無效的通知類型",
});

function isSafeHttpsEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

const pushEndpointSchema = z
  .string()
  .trim()
  .min(1, "缺少推播端點網址")
  .max(2048, "推播端點網址不可超過 2048 個字元")
  .refine(isSafeHttpsEndpoint, "推播端點必須為有效的 https:// 網址");

export const updateNotificationPreferencesSchema = z
  .object({
    pushEnabled: z.boolean({ message: "pushEnabled 須為布林值" }).optional(),
    notifyItinerary: z
      .boolean({ message: "notifyItinerary 須為布林值" })
      .optional(),
    notifyExpenses: z
      .boolean({ message: "notifyExpenses 須為布林值" })
      .optional(),
    notifyMentions: z
      .boolean({ message: "notifyMentions 須為布林值" })
      .optional(),
    notifyTasks: z.boolean({ message: "notifyTasks 須為布林值" }).optional(),
    notifyPolls: z.boolean({ message: "notifyPolls 須為布林值" }).optional(),
    quietHoursEnabled: z
      .boolean({ message: "quietHoursEnabled 須為布林值" })
      .optional(),
    quietStart: z
      .string()
      .trim()
      .refine(
        isValidQuietTime,
        "靜音開始時間格式無效（須為 24 小時制 HH:MM，例如 23:00）",
      )
      .optional(),
    quietEnd: z
      .string()
      .trim()
      .refine(
        isValidQuietTime,
        "靜音結束時間格式無效（須為 24 小時制 HH:MM，例如 07:00）",
      )
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(1, "請提供有效的 IANA 時區代碼")
      .max(100, "時區代碼不可超過 100 個字元")
      .refine(isValidIanaTimeZone, "無效的 IANA 時區代碼")
      .optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "請提供至少一項欲更新的通知偏好設定",
  });

export const createPushSubscriptionSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: z
      .string()
      .trim()
      .min(1, "缺少推播加密金鑰 p256dh")
      .max(512, "p256dh 金鑰長度超出上限"),
    auth: z
      .string()
      .trim()
      .min(1, "缺少推播驗證金鑰 auth")
      .max(256, "auth 金鑰長度超出上限"),
  }),
  userAgent: z
    .string()
    .trim()
    .max(512, "裝置識別資訊不可超過 512 個字元")
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export const deletePushSubscriptionSchema = z.object({
  endpoint: pushEndpointSchema,
});

export const listNotificationsQuerySchema = z.object({
  limit: z.coerce
    .number({ message: "limit 須為整數" })
    .int("limit 須為整數")
    .min(1, "limit 至少為 1")
    .max(100, "limit 不可超過 100")
    .optional()
    .default(20),
  offset: z.coerce
    .number({ message: "offset 須為整數" })
    .int("offset 須為整數")
    .min(0, "offset 不可為負數")
    .max(10000, "offset 超出上限")
    .optional()
    .default(0),
  cursor: z
    .string()
    .trim()
    .min(1, "cursor 不可為空字串")
    .max(128, "cursor 長度超出上限")
    .optional(),
  unreadOnly: z
    .union([
      z.boolean(),
      z.enum(["true", "false"]).transform((value) => value === "true"),
    ])
    .optional()
    .default(false),
});

export type UpdateNotificationPreferencesInput = z.input<
  typeof updateNotificationPreferencesSchema
>;
export type ParsedUpdateNotificationPreferencesInput = z.output<
  typeof updateNotificationPreferencesSchema
>;
export type CreatePushSubscriptionInput = z.input<
  typeof createPushSubscriptionSchema
>;
export type ParsedCreatePushSubscriptionInput = z.output<
  typeof createPushSubscriptionSchema
>;
export type DeletePushSubscriptionInput = z.input<
  typeof deletePushSubscriptionSchema
>;
export type ParsedDeletePushSubscriptionInput = z.output<
  typeof deletePushSubscriptionSchema
>;
export type ListNotificationsQueryInput = z.input<
  typeof listNotificationsQuerySchema
>;
export type ParsedListNotificationsQuery = z.output<
  typeof listNotificationsQuerySchema
>;
