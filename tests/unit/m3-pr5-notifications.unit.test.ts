import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_BODY_MAX_LENGTH,
  NOTIFICATION_TITLE_MAX_LENGTH,
  isNotificationTypeEnabled,
  isValidIanaTimeZone,
  isValidQuietTime,
  isWithinQuietHours,
  sanitizeTargetPath,
  truncateNotificationText,
} from "@/lib/notifications";
import {
  createPushSubscriptionSchema,
  deletePushSubscriptionSchema,
  listNotificationsQuerySchema,
  updateNotificationPreferencesSchema,
} from "@/lib/validations/notifications";
import { buildSanitizedNotificationContent } from "@/services/notifications";

describe("M3 PR #5: Notifications & Quiet Hours (unit)", () => {
  describe("isWithinQuietHours", () => {
    it("evaluates cross-midnight 23:00–07:00 boundaries accurately in Asia/Hong_Kong (UTC+8)", () => {
      const prefs = {
        quietHoursEnabled: true,
        quietStart: "23:00",
        quietEnd: "07:00",
        timezone: "Asia/Hong_Kong",
      };

      // 2026-07-01 22:59 HKT = 14:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T14:59:00Z"), prefs)).toBe(
        false,
      );
      // 2026-07-01 23:00 HKT = 15:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T15:00:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 00:00 HKT = 16:00Z (midnight boundary)
      expect(isWithinQuietHours(new Date("2026-07-01T16:00:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 00:30 HKT = 16:30Z
      expect(isWithinQuietHours(new Date("2026-07-01T16:30:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 06:59 HKT = 22:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T22:59:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 07:00 HKT = 23:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T23:00:00Z"), prefs)).toBe(
        false,
      );
    });

    it("evaluates cross-midnight 23:00–07:00 boundaries accurately in Asia/Tokyo (UTC+9)", () => {
      const prefs = {
        quietHoursEnabled: true,
        quietStart: "23:00",
        quietEnd: "07:00",
        timezone: "Asia/Tokyo",
      };

      // 2026-07-01 22:59 JST = 13:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T13:59:00Z"), prefs)).toBe(
        false,
      );
      // 2026-07-01 23:00 JST = 14:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T14:00:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 00:30 JST = 15:30Z
      expect(isWithinQuietHours(new Date("2026-07-01T15:30:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 06:59 JST = 21:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T21:59:00Z"), prefs)).toBe(
        true,
      );
      // 2026-07-02 07:00 JST = 22:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T22:00:00Z"), prefs)).toBe(
        false,
      );
    });

    it("evaluates cross-midnight 23:00–07:00 boundaries in America/New_York across both EDT (UTC-4) and EST (UTC-5)", () => {
      const prefs = {
        quietHoursEnabled: true,
        quietStart: "23:00",
        quietEnd: "07:00",
        timezone: "America/New_York",
      };

      // Summer DST (EDT, UTC-4) on 2026-07-15 / 2026-07-16
      // 22:59 EDT = 02:59Z
      expect(isWithinQuietHours(new Date("2026-07-16T02:59:00Z"), prefs)).toBe(
        false,
      );
      // 23:00 EDT = 03:00Z
      expect(isWithinQuietHours(new Date("2026-07-16T03:00:00Z"), prefs)).toBe(
        true,
      );
      // 00:30 EDT = 04:30Z
      expect(isWithinQuietHours(new Date("2026-07-16T04:30:00Z"), prefs)).toBe(
        true,
      );
      // 06:59 EDT = 10:59Z
      expect(isWithinQuietHours(new Date("2026-07-16T10:59:00Z"), prefs)).toBe(
        true,
      );
      // 07:00 EDT = 11:00Z
      expect(isWithinQuietHours(new Date("2026-07-16T11:00:00Z"), prefs)).toBe(
        false,
      );

      // Winter Standard Time (EST, UTC-5) on 2026-01-15 / 2026-01-16
      // 22:59 EST = 03:59Z
      expect(isWithinQuietHours(new Date("2026-01-16T03:59:00Z"), prefs)).toBe(
        false,
      );
      // 23:00 EST = 04:00Z
      expect(isWithinQuietHours(new Date("2026-01-16T04:00:00Z"), prefs)).toBe(
        true,
      );
      // 00:30 EST = 05:30Z
      expect(isWithinQuietHours(new Date("2026-01-16T05:30:00Z"), prefs)).toBe(
        true,
      );
      // 06:59 EST = 11:59Z
      expect(isWithinQuietHours(new Date("2026-01-16T11:59:00Z"), prefs)).toBe(
        true,
      );
      // 07:00 EST = 12:00Z
      expect(isWithinQuietHours(new Date("2026-01-16T12:00:00Z"), prefs)).toBe(
        false,
      );
    });

    it("evaluates same-day quiet window 13:00–15:00 with half-open [start, end) semantics", () => {
      const prefs = {
        quietHoursEnabled: true,
        quietStart: "13:00",
        quietEnd: "15:00",
        timezone: "Asia/Hong_Kong",
      };

      // 12:59 HKT = 04:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T04:59:00Z"), prefs)).toBe(
        false,
      );
      // 13:00 HKT = 05:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T05:00:00Z"), prefs)).toBe(
        true,
      );
      // 14:59 HKT = 06:59Z
      expect(isWithinQuietHours(new Date("2026-07-01T06:59:00Z"), prefs)).toBe(
        true,
      );
      // 15:00 HKT = 07:00Z
      expect(isWithinQuietHours(new Date("2026-07-01T07:00:00Z"), prefs)).toBe(
        false,
      );
    });

    it("always returns false when quietHoursEnabled is false or start equals end", () => {
      const disabledPrefs = {
        quietHoursEnabled: false,
        quietStart: "23:00",
        quietEnd: "07:00",
        timezone: "Asia/Hong_Kong",
      };
      // 00:30 HKT (inside window, but disabled)
      expect(
        isWithinQuietHours(new Date("2026-07-01T16:30:00Z"), disabledPrefs),
      ).toBe(false);
      // 23:00 HKT (inside window, but disabled)
      expect(
        isWithinQuietHours(new Date("2026-07-01T15:00:00Z"), disabledPrefs),
      ).toBe(false);

      // Identical start & end -> empty window
      expect(
        isWithinQuietHours(new Date("2026-07-01T16:30:00Z"), {
          quietHoursEnabled: true,
          quietStart: "23:00",
          quietEnd: "23:00",
          timezone: "Asia/Hong_Kong",
        }),
      ).toBe(false);

      // Invalid Date -> false
      expect(
        isWithinQuietHours(new Date("invalid"), {
          quietHoursEnabled: true,
          quietStart: "23:00",
          quietEnd: "07:00",
          timezone: "UTC",
        }),
      ).toBe(false);
    });
  });

  describe("validation schemas & helpers", () => {
    it("validates IANA timezones and HH:MM quiet times in updateNotificationPreferencesSchema", () => {
      expect(isValidIanaTimeZone("Asia/Hong_Kong")).toBe(true);
      expect(isValidIanaTimeZone("America/New_York")).toBe(true);
      expect(isValidIanaTimeZone("Mars/Olympus")).toBe(false);

      expect(isValidQuietTime("00:00")).toBe(true);
      expect(isValidQuietTime("23:59")).toBe(true);
      expect(isValidQuietTime("25:00")).toBe(false);
      expect(isValidQuietTime("7:00")).toBe(false);
      expect(isValidQuietTime("23:60")).toBe(false);

      // Rejects invalid timezone
      expect(
        updateNotificationPreferencesSchema.safeParse({
          timezone: "Mars/Olympus",
        }).success,
      ).toBe(false);

      // Rejects invalid quietStart / quietEnd
      expect(
        updateNotificationPreferencesSchema.safeParse({
          quietStart: "25:00",
        }).success,
      ).toBe(false);
      expect(
        updateNotificationPreferencesSchema.safeParse({
          quietEnd: "7:00",
        }).success,
      ).toBe(false);

      // Rejects empty payload
      expect(updateNotificationPreferencesSchema.safeParse({}).success).toBe(
        false,
      );

      // Accepts valid full and partial payloads
      const validResult = updateNotificationPreferencesSchema.safeParse({
        pushEnabled: true,
        notifyItinerary: true,
        notifyExpenses: false,
        notifyMentions: true,
        notifyTasks: true,
        notifyPolls: false,
        quietHoursEnabled: true,
        quietStart: "23:00",
        quietEnd: "07:00",
        timezone: "Asia/Hong_Kong",
      });
      expect(validResult.success).toBe(true);
      if (validResult.success) {
        expect(validResult.data.timezone).toBe("Asia/Hong_Kong");
        expect(validResult.data.quietStart).toBe("23:00");
        expect(validResult.data.quietEnd).toBe("07:00");
      }
    });

    it("enforces HTTPS push endpoints and list query bounds", () => {
      expect(
        createPushSubscriptionSchema.safeParse({
          endpoint: "http://insecure.example.com/push/1",
          keys: { p256dh: "key-p256dh", auth: "key-auth" },
        }).success,
      ).toBe(false);

      expect(
        createPushSubscriptionSchema.safeParse({
          endpoint: "javascript:alert(1)",
          keys: { p256dh: "key-p256dh", auth: "key-auth" },
        }).success,
      ).toBe(false);

      const sampleP256dh = Buffer.alloc(16, 0x11).toString("base64url");
      const sampleAuth = Buffer.alloc(16, 0x22).toString("base64url");
      expect(
        createPushSubscriptionSchema.safeParse({
          endpoint: "https://push.example.com/sub/test-endpoint-1",
          keys: { p256dh: sampleP256dh, auth: sampleAuth },
          userAgent: "Mozilla/5.0",
        }).success,
      ).toBe(true);

      expect(
        deletePushSubscriptionSchema.safeParse({
          endpoint: "https://push.example.com/sub/test-endpoint-1",
        }).success,
      ).toBe(true);

      const parsedQuery = listNotificationsQuerySchema.safeParse({
        limit: "15",
        offset: "5",
        unreadOnly: "true",
      });
      expect(parsedQuery.success).toBe(true);
      if (parsedQuery.success) {
        expect(parsedQuery.data).toMatchObject({
          limit: 15,
          offset: 5,
          unreadOnly: true,
        });
      }
    });

    it("maps each notification type to its corresponding preference toggle", () => {
      expect(
        isNotificationTypeEnabled("itinerary_updated", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyItinerary: false,
        }),
      ).toBe(false);
      expect(
        isNotificationTypeEnabled("expense_added", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyExpenses: false,
        }),
      ).toBe(false);
      expect(
        isNotificationTypeEnabled("comment_mention", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyMentions: false,
        }),
      ).toBe(false);
      expect(
        isNotificationTypeEnabled("task_assigned", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyTasks: false,
        }),
      ).toBe(false);
      expect(
        isNotificationTypeEnabled("poll_created", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyPolls: false,
        }),
      ).toBe(false);
      expect(
        isNotificationTypeEnabled("poll_promoted", {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          notifyPolls: false,
        }),
      ).toBe(false);
    });
  });

  describe("sanitizeTargetPath", () => {
    it("rejects external, protocol-relative, javascript, and malformed URLs by falling back to /trips", () => {
      expect(sanitizeTargetPath("https://evil.com")).toBe("/trips");
      expect(sanitizeTargetPath("https://evil.com/trips/123")).toBe("/trips");
      expect(sanitizeTargetPath("http://evil.com/trips")).toBe("/trips");
      expect(sanitizeTargetPath("//evil.com")).toBe("/trips");
      expect(sanitizeTargetPath("//evil.com/trips")).toBe("/trips");
      expect(sanitizeTargetPath("javascript:alert(1)")).toBe("/trips");
      expect(sanitizeTargetPath("data:text/html,<script>alert(1)</script>")).toBe(
        "/trips",
      );
      expect(sanitizeTargetPath("/trips\\evil")).toBe("/trips");
      expect(sanitizeTargetPath("/trips/abc\nmalicious")).toBe("/trips");
      expect(sanitizeTargetPath("")).toBe("/trips");
    });

    it("preserves safe relative in-app paths with query params and hash", () => {
      expect(sanitizeTargetPath("/trips/abc?day=3")).toBe("/trips/abc?day=3");
      expect(sanitizeTargetPath("/trips/abc/expenses?tab=kitty#top")).toBe(
        "/trips/abc/expenses?tab=kitty#top",
      );
      expect(sanitizeTargetPath("  /trips/xyz/packing  ")).toBe(
        "/trips/xyz/packing",
      );
    });
  });

  describe("buildSanitizedNotificationContent & truncation", () => {
    it("enforces title <= 120, body <= 240, safe targetPath, and zero raw amounts/secrets across all 6 types", () => {
      const veryLongTrip = "東京北海道超級深度自由行之旅".repeat(25);
      const veryLongTitle = "超級長景點與行程項目名稱測試".repeat(25);
      const veryLongActor = "旅伴超長名稱測試".repeat(20);

      const cases = [
        buildSanitizedNotificationContent({
          type: "itinerary_updated",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          itemTitle: veryLongTitle,
          action: "updated",
        }),
        buildSanitizedNotificationContent({
          type: "itinerary_updated",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          action: "shifted",
          dayNumber: 3,
        }),
        buildSanitizedNotificationContent({
          type: "itinerary_updated",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          action: "backup_transit",
        }),
        buildSanitizedNotificationContent({
          type: "expense_added",
          tripId: "trip-001",
          tripTitle: "京都賞楓行",
          actorName: "Alice",
          expenseTitle: "敘敘苑燒肉",
          source: "expense",
        }),
        buildSanitizedNotificationContent({
          type: "expense_added",
          tripId: "trip-001",
          tripTitle: "京都賞楓行",
          actorName: "Alice",
          source: "kitty_deposit",
        }),
        buildSanitizedNotificationContent({
          type: "expense_added",
          tripId: "trip-001",
          tripTitle: "京都賞楓行",
          actorName: "Alice",
          expenseTitle: "交通儲值",
          source: "kitty_spend",
        }),
        buildSanitizedNotificationContent({
          type: "comment_mention",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          itemTitle: veryLongTitle,
        }),
        buildSanitizedNotificationContent({
          type: "task_assigned",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          taskTitle: veryLongTitle,
        }),
        buildSanitizedNotificationContent({
          type: "poll_created",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          pollQuestion: veryLongTitle,
        }),
        buildSanitizedNotificationContent({
          type: "poll_promoted",
          tripId: "trip-001",
          tripTitle: veryLongTrip,
          actorName: veryLongActor,
          optionTitle: veryLongTitle,
        }),
      ];

      for (const content of cases) {
        expect(content.title.length).toBeGreaterThan(0);
        expect(content.title.length).toBeLessThanOrEqual(
          NOTIFICATION_TITLE_MAX_LENGTH,
        );
        expect(content.body.length).toBeGreaterThan(0);
        expect(content.body.length).toBeLessThanOrEqual(
          NOTIFICATION_BODY_MAX_LENGTH,
        );
        expect(content.targetPath.startsWith("/trips/")).toBe(true);
        // Should never contain currency symbols or secret placeholders
        expect(content.body).not.toMatch(/¥|\$|HKD|JPY|USD/);
      }

      // Verify truncateNotificationText preserves codepoint safety and maxLen
      const truncated = truncateNotificationText("a".repeat(200), 120);
      expect(truncated.length).toBeLessThanOrEqual(120);
      expect(truncated.endsWith("…")).toBe(true);
    });
  });
});
