import { NOTIFICATION_TYPES, type NotificationType } from "@/db/schema";

export { NOTIFICATION_TYPES, type NotificationType };

export const NOTIFICATION_TITLE_MAX_LENGTH = 120;
export const NOTIFICATION_BODY_MAX_LENGTH = 240;

const QUIET_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_TARGET_PATH_LENGTH = 500;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

export interface NotificationPreferences {
  pushEnabled: boolean;
  notifyItinerary: boolean;
  notifyExpenses: boolean;
  notifyMentions: boolean;
  notifyTasks: boolean;
  notifyPolls: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  timezone: string;
}

export interface NotificationQuietHoursConfig {
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  timezone: string;
}

export type NotificationTypePreferences = Pick<
  NotificationPreferences,
  | "notifyItinerary"
  | "notifyExpenses"
  | "notifyMentions"
  | "notifyTasks"
  | "notifyPolls"
>;

export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences> =
  Object.freeze({
    pushEnabled: true,
    notifyItinerary: true,
    notifyExpenses: true,
    notifyMentions: true,
    notifyTasks: true,
    notifyPolls: true,
    quietHoursEnabled: true,
    quietStart: "23:00",
    quietEnd: "07:00",
    timezone: "UTC",
  });

export function isValidIanaTimeZone(tz: string): boolean {
  if (typeof tz !== "string") {
    return false;
  }

  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 100) {
    return false;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function isValidQuietTime(value: string): boolean {
  if (typeof value !== "string") {
    return false;
  }
  return QUIET_TIME_PATTERN.test(value);
}

function parseQuietTimeToMinutes(value: string): number | null {
  if (!isValidQuietTime(value)) {
    return null;
  }
  const [hourStr, minuteStr] = value.split(":");
  return Number(hourStr) * 60 + Number(minuteStr);
}

/**
 * Checks whether `now` falls inside the user's configured quiet hours window
 * evaluated in the user's personal/device IANA timezone (ADR-7).
 *
 * Uses half-open interval `[quietStart, quietEnd)`:
 * - Same-day window (e.g., `13:00`–`15:00`): `start <= current < end`
 * - Cross-midnight window (e.g., `23:00`–`07:00`): `current >= start || current < end`
 * - Identical `quietStart === quietEnd`: treated as empty window (`false`).
 */
export function isWithinQuietHours(
  now: Date,
  prefs: NotificationQuietHoursConfig,
): boolean {
  if (!prefs.quietHoursEnabled) {
    return false;
  }

  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return false;
  }

  const startMinutes = parseQuietTimeToMinutes(prefs.quietStart);
  const endMinutes = parseQuietTimeToMinutes(prefs.quietEnd);
  if (startMinutes === null || endMinutes === null) {
    return false;
  }

  if (startMinutes === endMinutes) {
    return false;
  }

  const safeTimeZone = isValidIanaTimeZone(prefs.timezone)
    ? prefs.timezone.trim()
    : "UTC";

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(now);
  const hourPart = parts.find((part) => part.type === "hour")?.value;
  const minutePart = parts.find((part) => part.type === "minute")?.value;
  if (!hourPart || !minutePart) {
    return false;
  }

  const rawHour = Number(hourPart);
  const minute = Number(minutePart);
  if (!Number.isInteger(rawHour) || !Number.isInteger(minute)) {
    return false;
  }

  // Some ICU locales format midnight as "24" even with hour12: false; normalize via mod 24.
  const hour = rawHour % 24;
  const currentMinutes = hour * 60 + minute;

  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export function isNotificationTypeEnabled(
  type: NotificationType,
  prefs: NotificationTypePreferences,
): boolean {
  switch (type) {
    case "itinerary_updated":
      return prefs.notifyItinerary;
    case "expense_added":
      return prefs.notifyExpenses;
    case "comment_mention":
      return prefs.notifyMentions;
    case "task_assigned":
      return prefs.notifyTasks;
    case "poll_created":
    case "poll_promoted":
      return prefs.notifyPolls;
  }
}

export function sanitizeTargetPath(
  path: string,
  fallback = "/trips",
): string {
  if (typeof path !== "string") {
    return fallback;
  }

  const trimmed = path.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_TARGET_PATH_LENGTH ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_PATTERN.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return fallback;
    }

    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (
      !normalized.startsWith("/") ||
      normalized.startsWith("//") ||
      normalized.length > MAX_TARGET_PATH_LENGTH ||
      CONTROL_CHAR_PATTERN.test(normalized)
    ) {
      return fallback;
    }

    return normalized;
  } catch {
    return fallback;
  }
}

export function truncateNotificationText(text: string, maxLen: number): string {
  if (typeof text !== "string" || maxLen <= 0) {
    return "";
  }

  const trimmed = text.trim();
  if (trimmed.length <= maxLen) {
    return trimmed;
  }

  if (maxLen === 1) {
    return "…";
  }

  let acc = "";
  const budget = maxLen - 1;
  for (const ch of trimmed) {
    if (acc.length + ch.length > budget) {
      break;
    }
    acc += ch;
  }

  const cleaned = acc.trimEnd();
  return cleaned.length > 0 ? `${cleaned}…` : "…";
}
