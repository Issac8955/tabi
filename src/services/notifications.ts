import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  notifications,
  pushSubscriptions,
  tripMembers,
  trips,
  user,
  userNotificationPreferences,
  type NotificationType,
} from "@/db/schema";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_BODY_MAX_LENGTH,
  NOTIFICATION_TITLE_MAX_LENGTH,
  isNotificationTypeEnabled,
  sanitizeTargetPath,
  truncateNotificationText,
  type NotificationPreferences,
} from "@/lib/notifications";
import {
  createPushSubscriptionSchema,
  deletePushSubscriptionSchema,
  listNotificationsQuerySchema,
  updateNotificationPreferencesSchema,
} from "@/lib/validations/notifications";
import { AppError } from "./errors";
import type { PendingPushItem } from "./push";

export type NotificationDbExecutor = Pick<
  Database,
  "select" | "insert" | "update" | "delete"
>;

export interface NotificationRecord {
  id: string;
  tripId: string | null;
  actorUserId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  readAt: string | null;
  createdAt: string;
}

export interface UserNotificationPreferencesView
  extends NotificationPreferences {
  updatedAt: string | null;
  isConfigured: boolean;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  userAgent: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmitTripNotificationsInput {
  tripId: string;
  actorUserId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  recipientUserIds?: string[];
  tx?: NotificationDbExecutor;
}

export interface EmitTripNotificationsResult {
  createdNotifications: NotificationRecord[];
  pendingPushItems: PendingPushItem[];
}

export interface NotificationDispatchOptions {
  onPendingPush?: (items: PendingPushItem[]) => void;
}

export function notifyPendingPushSafely(
  onPendingPush: ((items: PendingPushItem[]) => void) | undefined,
  items: PendingPushItem[],
): void {
  if (!onPendingPush || items.length === 0) {
    return;
  }
  try {
    onPendingPush(items);
  } catch {
    // Notification push scheduling must never break or alter primary mutations.
  }
}

export async function loadNotificationContext(
  tx: NotificationDbExecutor,
  tripId: string,
  actorUserId: string | null,
): Promise<{ tripTitle: string | null; actorName: string | null }> {
  const [[tripRow], actorRow] = await Promise.all([
    tx
      .select({ title: trips.title })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1),
    actorUserId
      ? tx
          .select({ name: user.name })
          .from(user)
          .where(eq(user.id, actorUserId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ]);

  return {
    tripTitle: tripRow?.title ?? null,
    actorName: actorRow?.name ?? null,
  };
}

export type NotificationTemplateInput =
  | {
      type: "itinerary_updated";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      itemTitle?: string | null;
      action?: "updated" | "shifted" | "backup_transit";
      dayNumber?: number | null;
    }
  | {
      type: "expense_added";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      expenseTitle?: string | null;
      source?: "expense" | "kitty_deposit" | "kitty_spend";
    }
  | {
      type: "comment_mention";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      itemTitle?: string | null;
      dayNumber?: number | null;
    }
  | {
      type: "task_assigned";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      taskTitle?: string | null;
    }
  | {
      type: "poll_created";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      pollQuestion?: string | null;
    }
  | {
      type: "poll_promoted";
      tripId: string;
      tripTitle?: string | null;
      actorName?: string | null;
      optionTitle?: string | null;
      dayNumber?: number | null;
    };

export interface SanitizedNotificationContent {
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
}

function serializeNotification(
  row: typeof notifications.$inferSelect,
): NotificationRecord {
  return {
    id: row.id,
    tripId: row.tripId,
    actorUserId: row.actorUserId,
    type: row.type,
    title: row.title,
    body: row.body,
    targetPath: row.targetPath,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializePushSubscription(
  row: typeof pushSubscriptions.$inferSelect,
): PushSubscriptionRecord {
  return {
    id: row.id,
    userId: row.userId,
    endpoint: row.endpoint,
    userAgent: row.userAgent,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function cleanSnippet(
  raw: string | null | undefined,
  fallback: string,
  maxLen = 40,
): string {
  if (typeof raw !== "string") {
    return fallback;
  }
  const collapsed = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!collapsed) {
    return fallback;
  }
  return truncateNotificationText(collapsed, maxLen);
}

/**
 * Builds sanitized Traditional Chinese notification copy for all 6 supported event types.
 * Strictly excludes monetary amounts, confirmation codes, private notes, and raw comment text.
 */
export function buildSanitizedNotificationContent(
  input: NotificationTemplateInput,
): SanitizedNotificationContent {
  const actor = cleanSnippet(input.actorName, "旅伴", 24);
  const trip = cleanSnippet(input.tripTitle, "旅程", 36);
  const encodedTripId = encodeURIComponent(input.tripId);

  switch (input.type) {
    case "itinerary_updated": {
      const targetPath = sanitizeTargetPath(
        typeof input.dayNumber === "number" && input.dayNumber >= 1
          ? `/trips/${encodedTripId}?day=${Math.floor(input.dayNumber)}`
          : `/trips/${encodedTripId}`,
      );

      if (input.action === "shifted") {
        const dayText =
          typeof input.dayNumber === "number" && input.dayNumber >= 1
            ? `第 ${Math.floor(input.dayNumber)} 天`
            : "當日";
        return {
          type: "itinerary_updated",
          title: truncateNotificationText(
            "行程時間已順延",
            NOTIFICATION_TITLE_MAX_LENGTH,
          ),
          body: truncateNotificationText(
            `${actor} 順延了「${trip}」${dayText}的行程時間`,
            NOTIFICATION_BODY_MAX_LENGTH,
          ),
          targetPath,
        };
      }

      if (input.action === "backup_transit") {
        return {
          type: "itinerary_updated",
          title: truncateNotificationText(
            "交通已切換備用班次",
            NOTIFICATION_TITLE_MAX_LENGTH,
          ),
          body: truncateNotificationText(
            `${actor} 在「${trip}」切換了備用班次並同步行程`,
            NOTIFICATION_BODY_MAX_LENGTH,
          ),
          targetPath,
        };
      }

      const item = cleanSnippet(input.itemTitle, "行程項目", 40);
      return {
        type: "itinerary_updated",
        title: truncateNotificationText(
          "行程項目已更新",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 更新了「${trip}」中的行程「${item}」`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath,
      };
    }

    case "expense_added": {
      const targetPath = sanitizeTargetPath(`/trips/${encodedTripId}/expenses`);
      if (input.source === "kitty_deposit") {
        return {
          type: "expense_added",
          title: truncateNotificationText(
            "公數現金袋有新存入",
            NOTIFICATION_TITLE_MAX_LENGTH,
          ),
          body: truncateNotificationText(
            `${actor} 在「${trip}」登記了一筆公數現金袋存入紀錄`,
            NOTIFICATION_BODY_MAX_LENGTH,
          ),
          targetPath,
        };
      }

      const label = input.expenseTitle
        ? `「${cleanSnippet(input.expenseTitle, "", 36)}」`
        : "";

      if (input.source === "kitty_spend") {
        return {
          type: "expense_added",
          title: truncateNotificationText(
            "公數現金袋有新支出",
            NOTIFICATION_TITLE_MAX_LENGTH,
          ),
          body: truncateNotificationText(
            `${actor} 在「${trip}」登記了一筆公數袋支出${label}`,
            NOTIFICATION_BODY_MAX_LENGTH,
          ),
          targetPath,
        };
      }

      return {
        type: "expense_added",
        title: truncateNotificationText(
          "新增共用支出",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 在「${trip}」新增了一筆共用支出${label}`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath,
      };
    }

    case "comment_mention": {
      const item = cleanSnippet(input.itemTitle, "行程項目", 40);
      const targetPath = sanitizeTargetPath(
        typeof input.dayNumber === "number" && input.dayNumber >= 1
          ? `/trips/${encodedTripId}?day=${Math.floor(input.dayNumber)}`
          : `/trips/${encodedTripId}`,
      );
      return {
        type: "comment_mention",
        title: truncateNotificationText(
          "有人在行程留言提及你",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 在「${trip}」的行程「${item}」留言中提及了你`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath,
      };
    }

    case "task_assigned": {
      const task = cleanSnippet(input.taskTitle, "行前待辦", 40);
      return {
        type: "task_assigned",
        title: truncateNotificationText(
          "你被指派了新的行前待辦",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 在「${trip}」指派了待辦「${task}」給你`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath: sanitizeTargetPath(`/trips/${encodedTripId}/packing`),
      };
    }

    case "poll_created": {
      const question = cleanSnippet(input.pollQuestion, "方案投票", 40);
      return {
        type: "poll_created",
        title: truncateNotificationText(
          "旅程發起新的決策投票",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 在「${trip}」發起了新投票「${question}」`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath: sanitizeTargetPath(`/trips/${encodedTripId}?view=wishlist`),
      };
    }

    case "poll_promoted": {
      const option = cleanSnippet(input.optionTitle, "勝出方案", 40);
      const targetPath = sanitizeTargetPath(
        typeof input.dayNumber === "number" && input.dayNumber >= 1
          ? `/trips/${encodedTripId}?day=${Math.floor(input.dayNumber)}`
          : `/trips/${encodedTripId}`,
      );
      return {
        type: "poll_promoted",
        title: truncateNotificationText(
          "投票方案已排入行程",
          NOTIFICATION_TITLE_MAX_LENGTH,
        ),
        body: truncateNotificationText(
          `${actor} 將「${trip}」的投票方案「${option}」排入行程`,
          NOTIFICATION_BODY_MAX_LENGTH,
        ),
        targetPath,
      };
    }
  }
}

async function countUnreadNotifications(
  executor: NotificationDbExecutor,
  userId: string,
): Promise<number> {
  const [row] = await executor
    .select({
      count: sql<number>`count(*)::int`,
    })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

  return Number(row?.count ?? 0);
}

export async function getUserNotificationPreferences(
  userId: string,
): Promise<{ preferences: UserNotificationPreferencesView }> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(userNotificationPreferences)
    .where(eq(userNotificationPreferences.userId, userId))
    .limit(1);

  if (!row) {
    return {
      preferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        updatedAt: null,
        isConfigured: false,
      },
    };
  }

  return {
    preferences: {
      pushEnabled: row.pushEnabled,
      notifyItinerary: row.notifyItinerary,
      notifyExpenses: row.notifyExpenses,
      notifyMentions: row.notifyMentions,
      notifyTasks: row.notifyTasks,
      notifyPolls: row.notifyPolls,
      quietHoursEnabled: row.quietHoursEnabled,
      quietStart: row.quietStart,
      quietEnd: row.quietEnd,
      timezone: row.timezone,
      updatedAt: row.updatedAt.toISOString(),
      isConfigured: true,
    },
  };
}

export async function updateUserNotificationPreferences(
  userId: string,
  rawInput: unknown,
): Promise<{ preferences: UserNotificationPreferencesView }> {
  const parsed = updateNotificationPreferencesSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "通知偏好設定格式無效",
    );
  }

  const input = parsed.data;
  const now = new Date();
  const db = getDb();

  const updateSet: Partial<typeof userNotificationPreferences.$inferInsert> = {
    updatedAt: now,
  };
  if (input.pushEnabled !== undefined) updateSet.pushEnabled = input.pushEnabled;
  if (input.notifyItinerary !== undefined)
    updateSet.notifyItinerary = input.notifyItinerary;
  if (input.notifyExpenses !== undefined)
    updateSet.notifyExpenses = input.notifyExpenses;
  if (input.notifyMentions !== undefined)
    updateSet.notifyMentions = input.notifyMentions;
  if (input.notifyTasks !== undefined) updateSet.notifyTasks = input.notifyTasks;
  if (input.notifyPolls !== undefined) updateSet.notifyPolls = input.notifyPolls;
  if (input.quietHoursEnabled !== undefined)
    updateSet.quietHoursEnabled = input.quietHoursEnabled;
  if (input.quietStart !== undefined) updateSet.quietStart = input.quietStart;
  if (input.quietEnd !== undefined) updateSet.quietEnd = input.quietEnd;
  if (input.timezone !== undefined) updateSet.timezone = input.timezone;

  const [row] = await db
    .insert(userNotificationPreferences)
    .values({
      userId,
      pushEnabled:
        input.pushEnabled ?? DEFAULT_NOTIFICATION_PREFERENCES.pushEnabled,
      notifyItinerary:
        input.notifyItinerary ??
        DEFAULT_NOTIFICATION_PREFERENCES.notifyItinerary,
      notifyExpenses:
        input.notifyExpenses ?? DEFAULT_NOTIFICATION_PREFERENCES.notifyExpenses,
      notifyMentions:
        input.notifyMentions ?? DEFAULT_NOTIFICATION_PREFERENCES.notifyMentions,
      notifyTasks:
        input.notifyTasks ?? DEFAULT_NOTIFICATION_PREFERENCES.notifyTasks,
      notifyPolls:
        input.notifyPolls ?? DEFAULT_NOTIFICATION_PREFERENCES.notifyPolls,
      quietHoursEnabled:
        input.quietHoursEnabled ??
        DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnabled,
      quietStart:
        input.quietStart ?? DEFAULT_NOTIFICATION_PREFERENCES.quietStart,
      quietEnd: input.quietEnd ?? DEFAULT_NOTIFICATION_PREFERENCES.quietEnd,
      timezone: input.timezone ?? DEFAULT_NOTIFICATION_PREFERENCES.timezone,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userNotificationPreferences.userId,
      set: updateSet,
    })
    .returning();

  if (!row) {
    throw new AppError("INTERNAL_ERROR", "無法儲存通知偏好設定");
  }

  return {
    preferences: {
      pushEnabled: row.pushEnabled,
      notifyItinerary: row.notifyItinerary,
      notifyExpenses: row.notifyExpenses,
      notifyMentions: row.notifyMentions,
      notifyTasks: row.notifyTasks,
      notifyPolls: row.notifyPolls,
      quietHoursEnabled: row.quietHoursEnabled,
      quietStart: row.quietStart,
      quietEnd: row.quietEnd,
      timezone: row.timezone,
      updatedAt: row.updatedAt.toISOString(),
      isConfigured: true,
    },
  };
}

export async function upsertPushSubscription(
  userId: string,
  rawInput: unknown,
): Promise<{ subscription: PushSubscriptionRecord }> {
  const parsed = createPushSubscriptionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "推播訂閱資料格式無效",
    );
  }

  const input = parsed.data;
  const now = new Date();
  const db = getDb();

  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.userAgent,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: input.userAgent,
        updatedAt: now,
      },
    })
    .returning();

  if (!row) {
    throw new AppError("INTERNAL_ERROR", "無法儲存推播訂閱資料");
  }

  return {
    subscription: serializePushSubscription(row),
  };
}

export async function deletePushSubscription(
  userId: string,
  rawInput: unknown,
): Promise<{ deleted: boolean }> {
  const parsed = deletePushSubscriptionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "推播端點格式無效",
    );
  }

  const db = getDb();
  const deletedRows = await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.endpoint, parsed.data.endpoint),
        eq(pushSubscriptions.userId, userId),
      ),
    )
    .returning({ id: pushSubscriptions.id });

  return {
    deleted: deletedRows.length > 0,
  };
}

export async function listUserNotifications(
  userId: string,
  rawQuery?: unknown,
): Promise<{
  notifications: NotificationRecord[];
  unreadCount: number;
  hasMore: boolean;
}> {
  const parsed = listNotificationsQuerySchema.safeParse(rawQuery ?? {});
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "查詢參數格式無效",
    );
  }

  const { limit, offset, unreadOnly } = parsed.data;
  const db = getDb();

  const whereClause = unreadOnly
    ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
    : eq(notifications.userId, userId);

  const [rows, unreadCount] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .offset(offset)
      .limit(limit + 1),
    countUnreadNotifications(db, userId),
  ]);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  return {
    notifications: pageRows.map(serializeNotification),
    unreadCount,
    hasMore,
  };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<{ notification: NotificationRecord; unreadCount: number }> {
  const trimmedId = notificationId.trim();
  if (!trimmedId) {
    throw new AppError("NOT_FOUND", "找不到此通知");
  }

  const db = getDb();
  const [updated] = await db
    .update(notifications)
    .set({
      readAt: sql`COALESCE(${notifications.readAt}, NOW())`,
    })
    .where(
      and(eq(notifications.id, trimmedId), eq(notifications.userId, userId)),
    )
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "找不到此通知");
  }

  const unreadCount = await countUnreadNotifications(db, userId);

  return {
    notification: serializeNotification(updated),
    unreadCount,
  };
}

export async function markAllNotificationsRead(
  userId: string,
): Promise<{ updatedCount: number; unreadCount: 0 }> {
  const db = getDb();
  const updatedRows = await db
    .update(notifications)
    .set({
      readAt: new Date(),
    })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });

  return {
    updatedCount: updatedRows.length,
    unreadCount: 0,
  };
}

export async function emitTripNotifications(
  params: EmitTripNotificationsInput,
): Promise<EmitTripNotificationsResult> {
  const executor = params.tx ?? getDb();

  const memberRows = await executor
    .select({ userId: tripMembers.userId })
    .from(tripMembers)
    .where(eq(tripMembers.tripId, params.tripId));

  if (memberRows.length === 0) {
    return { createdNotifications: [], pendingPushItems: [] };
  }

  const validMemberIds = new Set(memberRows.map((row) => row.userId));
  const rawCandidates =
    params.recipientUserIds !== undefined
      ? params.recipientUserIds.filter((id) => validMemberIds.has(id))
      : Array.from(validMemberIds);

  const candidateUserIds = Array.from(
    new Set(
      rawCandidates.filter((id) =>
        params.actorUserId ? id !== params.actorUserId : true,
      ),
    ),
  );

  if (candidateUserIds.length === 0) {
    return { createdNotifications: [], pendingPushItems: [] };
  }

  const prefRows = await executor
    .select()
    .from(userNotificationPreferences)
    .where(inArray(userNotificationPreferences.userId, candidateUserIds));

  const prefsByUserId = new Map<string, NotificationPreferences>();
  for (const row of prefRows) {
    prefsByUserId.set(row.userId, {
      pushEnabled: row.pushEnabled,
      notifyItinerary: row.notifyItinerary,
      notifyExpenses: row.notifyExpenses,
      notifyMentions: row.notifyMentions,
      notifyTasks: row.notifyTasks,
      notifyPolls: row.notifyPolls,
      quietHoursEnabled: row.quietHoursEnabled,
      quietStart: row.quietStart,
      quietEnd: row.quietEnd,
      timezone: row.timezone,
    });
  }

  const eligibleUserIds = candidateUserIds.filter((recipientId) => {
    const prefs =
      prefsByUserId.get(recipientId) ?? DEFAULT_NOTIFICATION_PREFERENCES;
    return isNotificationTypeEnabled(params.type, prefs);
  });

  if (eligibleUserIds.length === 0) {
    return { createdNotifications: [], pendingPushItems: [] };
  }

  const safeTitle =
    truncateNotificationText(params.title, NOTIFICATION_TITLE_MAX_LENGTH) ||
    "Tabi 旅程通知";
  const safeBody =
    truncateNotificationText(params.body, NOTIFICATION_BODY_MAX_LENGTH) ||
    "點擊檢視最新旅程動態";
  const safeTargetPath = sanitizeTargetPath(params.targetPath, "/trips");

  const insertedRows = await executor
    .insert(notifications)
    .values(
      eligibleUserIds.map((recipientId) => ({
        userId: recipientId,
        tripId: params.tripId,
        actorUserId: params.actorUserId,
        type: params.type,
        title: safeTitle,
        body: safeBody,
        targetPath: safeTargetPath,
      })),
    )
    .returning();

  const createdNotifications = insertedRows.map(serializeNotification);
  const pendingPushItems: PendingPushItem[] = insertedRows.map((row) => ({
    notificationId: row.id,
    userId: row.userId,
    type: row.type,
    title: row.title,
    body: row.body,
    targetPath: row.targetPath,
  }));

  return {
    createdNotifications,
    pendingPushItems,
  };
}
