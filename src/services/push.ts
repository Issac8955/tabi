import { inArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import { getDb } from "@/db";
import {
  pushSubscriptions,
  userNotificationPreferences,
  type NotificationType,
} from "@/db/schema";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isNotificationTypeEnabled,
  isWithinQuietHours,
  type NotificationPreferences,
} from "@/lib/notifications";

export type VapidConfig =
  | {
      configured: true;
      publicKey: string;
      privateKey: string;
      subject: string;
    }
  | {
      configured: false;
      publicKey: null;
    };

export interface WebPushPayload {
  title: string;
  body: string;
  targetPath: string;
  notificationId: string;
  type: NotificationType;
}

export interface PushSubscriptionTarget {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendResult {
  ok: boolean;
  statusCode?: number;
}

export type PushSender = (
  subscription: PushSubscriptionTarget,
  payload: WebPushPayload,
  options?: { timeoutMs?: number },
) => Promise<PushSendResult>;

export interface PendingPushItem {
  notificationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
}

export interface DispatchWebPushDeps {
  sender?: PushSender;
  now?: Date;
  timeoutMs?: number;
}

export interface DispatchWebPushSummary {
  attempted: number;
  sent: number;
  skippedQuietHours: number;
  skippedDisabled: number;
  removedSubscriptions: number;
  failed: number;
}

const DEFAULT_PUSH_TIMEOUT_MS = 5000;

export function getVapidConfig(): VapidConfig {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.VAPID_SUBJECT?.trim() ?? "";

  if (publicKey.length > 0 && privateKey.length > 0 && subject.length > 0) {
    return {
      configured: true,
      publicKey,
      privateKey,
      subject,
    };
  }

  return {
    configured: false,
    publicKey: null,
  };
}

function extractStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const maybeStatus = (error as { statusCode?: unknown }).statusCode;
  return typeof maybeStatus === "number" && Number.isFinite(maybeStatus)
    ? maybeStatus
    : undefined;
}

export function createWebPushSender(): PushSender {
  return async (subscription, payload, options) => {
    const config = getVapidConfig();
    if (!config.configured) {
      return { ok: false };
    }

    try {
      const result = await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.p256dh,
            auth: subscription.auth,
          },
        },
        JSON.stringify(payload),
        {
          vapidDetails: {
            subject: config.subject,
            publicKey: config.publicKey,
            privateKey: config.privateKey,
          },
          timeout: options?.timeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS,
        },
      );

      return {
        ok: true,
        statusCode: result.statusCode,
      };
    } catch (error) {
      return {
        ok: false,
        statusCode: extractStatusCode(error),
      };
    }
  };
}

export async function dispatchPendingWebPush(
  items: PendingPushItem[],
  deps?: DispatchWebPushDeps,
): Promise<DispatchWebPushSummary> {
  if (items.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      skippedQuietHours: 0,
      skippedDisabled: 0,
      removedSubscriptions: 0,
      failed: 0,
    };
  }

  if (!deps?.sender && !getVapidConfig().configured) {
    return {
      attempted: 0,
      sent: 0,
      skippedQuietHours: 0,
      skippedDisabled: items.length,
      removedSubscriptions: 0,
      failed: 0,
    };
  }

  const db = getDb();
  const sender = deps?.sender ?? createWebPushSender();
  const now = deps?.now ?? new Date();
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;

  const uniqueUserIds = Array.from(new Set(items.map((item) => item.userId)));

  const prefRows = await db
    .select()
    .from(userNotificationPreferences)
    .where(inArray(userNotificationPreferences.userId, uniqueUserIds));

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

  let skippedDisabled = 0;
  let skippedQuietHours = 0;
  const eligibleItems: PendingPushItem[] = [];

  for (const item of items) {
    const prefs =
      prefsByUserId.get(item.userId) ?? DEFAULT_NOTIFICATION_PREFERENCES;

    if (!prefs.pushEnabled || !isNotificationTypeEnabled(item.type, prefs)) {
      skippedDisabled += 1;
      continue;
    }

    if (isWithinQuietHours(now, prefs)) {
      skippedQuietHours += 1;
      continue;
    }

    eligibleItems.push(item);
  }

  if (eligibleItems.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      skippedQuietHours,
      skippedDisabled,
      removedSubscriptions: 0,
      failed: 0,
    };
  }

  const eligibleUserIds = Array.from(
    new Set(eligibleItems.map((item) => item.userId)),
  );

  const subscriptionRows = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, eligibleUserIds));

  const subscriptionsByUserId = new Map<string, PushSubscriptionTarget[]>();
  for (const sub of subscriptionRows) {
    const list = subscriptionsByUserId.get(sub.userId);
    if (list) {
      list.push(sub);
    } else {
      subscriptionsByUserId.set(sub.userId, [sub]);
    }
  }

  const tasks: Array<{
    subscription: PushSubscriptionTarget;
    payload: WebPushPayload;
  }> = [];

  for (const item of eligibleItems) {
    const userSubs = subscriptionsByUserId.get(item.userId);
    if (!userSubs || userSubs.length === 0) {
      continue;
    }

    const payload: WebPushPayload = {
      title: item.title,
      body: item.body,
      targetPath: item.targetPath,
      notificationId: item.notificationId,
      type: item.type,
    };

    for (const subscription of userSubs) {
      tasks.push({ subscription, payload });
    }
  }

  if (tasks.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      skippedQuietHours,
      skippedDisabled,
      removedSubscriptions: 0,
      failed: 0,
    };
  }

  const settledResults = await Promise.allSettled(
    tasks.map(({ subscription, payload }) =>
      sender(subscription, payload, { timeoutMs }),
    ),
  );

  let sent = 0;
  let failed = 0;
  const staleSubscriptionIds = new Set<string>();

  for (let i = 0; i < settledResults.length; i += 1) {
    const settled = settledResults[i];
    const task = tasks[i];
    if (!settled || !task) {
      continue;
    }

    const subscriptionId = task.subscription.id;

    if (settled.status === "fulfilled" && settled.value.ok) {
      sent += 1;
      continue;
    }

    failed += 1;
    const statusCode =
      settled.status === "fulfilled"
        ? settled.value.statusCode
        : extractStatusCode(settled.reason);

    if (statusCode === 404 || statusCode === 410) {
      staleSubscriptionIds.add(subscriptionId);
    }
  }

  let removedSubscriptions = 0;
  if (staleSubscriptionIds.size > 0) {
    const deleted = await db
      .delete(pushSubscriptions)
      .where(
        inArray(pushSubscriptions.id, Array.from(staleSubscriptionIds)),
      )
      .returning({ id: pushSubscriptions.id });
    removedSubscriptions = deleted.length;
  }

  return {
    attempted: tasks.length,
    sent,
    skippedQuietHours,
    skippedDisabled,
    removedSubscriptions,
    failed,
  };
}
