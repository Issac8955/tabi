import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "@/db";
import {
  notifications,
  pushSubscriptions,
  tripMembers,
  userNotificationPreferences,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  createCashKitty,
  createCashKittyContribution,
} from "@/services/cash-kitties";
import { createExpense } from "@/services/expenses";
import { exportTripJsonBackup } from "@/services/export";
import {
  createItineraryItem,
  getTripItinerary,
  shiftTripDaySchedule,
  updateItineraryItem,
} from "@/services/itinerary";
import { createItineraryComment } from "@/services/itinerary-comments";
import {
  emitTripNotifications,
  listUserNotifications,
  updateUserNotificationPreferences,
  upsertPushSubscription,
} from "@/services/notifications";
import { createPackingItem, updatePackingItem } from "@/services/packing";
import {
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import {
  dispatchPendingWebPush,
  type PushSender,
  type PushSubscriptionTarget,
  type WebPushPayload,
} from "@/services/push";
import {
  applyBackupTransitLeg,
  upsertTripTransitLeg,
} from "@/services/transit-legs";
import { createTripPoll, promoteTripPollOption } from "@/services/trip-polls";
import { createTrip } from "@/services/trips";
import {
  closeTestDb,
  ensureTestDbMigrated,
  truncateAllTables,
} from "../helpers/db";

let activeHeaders = new Headers();

vi.mock("next/headers", () => ({
  headers: async () => activeHeaders,
  cookies: async () => ({
    getAll: () => [],
    get: () => undefined,
    set: () => undefined,
    delete: () => undefined,
  }),
}));

const OFFLINE_FX_DEPS = {
  fetchFn: (async () =>
    new Response(
      JSON.stringify({
        base: "HKD",
        date: "2026-10-01",
        rates: { JPY: 20, USD: 0.13 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch,
};

function extractCookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

async function signUpApiUser(name: string) {
  const email = `m3pr5-${createId()}@example.com`;
  const password = "TabiM3Pr5TestPassword123!";
  const res = await auth.api.signUpEmail({
    body: { email, password, name },
    asResponse: true,
  });
  if (res.status !== 200) {
    throw new Error(`Unexpected signUp status ${res.status}`);
  }
  const json = (await res.json()) as { user: { id: string } };
  return {
    userId: json.user.id,
    name,
    headers: new Headers({ cookie: extractCookieHeader(res) }),
  };
}

async function setupFourMemberTrip() {
  const db = getDb();
  const [alice, bob, carol, dave] = await Promise.all([
    signUpApiUser("Alice Owner"),
    signUpApiUser("Bob Editor"),
    signUpApiUser("Carol Editor"),
    signUpApiUser("Dave Viewer"),
  ]);

  const { trip, days } = await createTrip(alice.userId, {
    title: "東京關西通知測試",
    destination: "Tokyo",
    startDate: "2026-11-10",
    endDate: "2026-11-13",
    timezone: "Asia/Tokyo",
    baseCurrency: "JPY",
  });

  await db.insert(tripMembers).values([
    { tripId: trip.id, userId: bob.userId, role: "editor" },
    { tripId: trip.id, userId: carol.userId, role: "editor" },
    { tripId: trip.id, userId: dave.userId, role: "viewer" },
  ]);

  return { db, alice, bob, carol, dave, trip, day1: days[0]! };
}

describe("M3 PR #5: In-App Notification Center & Native Web Push VAPID (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  beforeEach(async () => {
    activeHeaders = new Headers();
    await truncateAllTables();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it(
    "triggers itinerary_updated notifications for item update, PR #2 delay shift, and PR #4.5 backup transit without double-notify",
    async () => {
      const { db, alice, bob, carol, dave, trip, day1 } =
        await setupFourMemberTrip();

      const itemA = await createItineraryItem(alice.userId, trip.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "attraction",
        title: "淺草雷門",
        startTime: "09:00",
        endTime: "10:00",
      });
      const itemB = await createItineraryItem(alice.userId, trip.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "food",
        title: "築地壽司",
        startTime: "11:00",
        endTime: "12:00",
      });

      await db.delete(notifications);

      // 1a. Itinerary item update by Alice -> notifies Bob, Carol, Dave (excludes Alice)
      await updateItineraryItem(alice.userId, trip.id, itemA.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "attraction",
        title: "淺草雷門與仲見世通",
        startTime: "09:15",
        endTime: "10:15",
      });

      const afterUpdateRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "itinerary_updated"));
      expect(afterUpdateRows).toHaveLength(3);
      expect(afterUpdateRows.map((r) => r.userId).sort()).toEqual(
        [bob.userId, carol.userId, dave.userId].sort(),
      );
      expect(afterUpdateRows.every((r) => r.readAt === null)).toBe(true);

      // 1b. PR #2 delay shift by Bob -> notifies Alice, Carol, Dave (excludes Bob)
      await db.delete(notifications);
      const beforeShift = await getTripItinerary(bob.userId, trip.id);
      await shiftTripDaySchedule(bob.userId, trip.id, day1.id, {
        startItemId: itemA.id,
        deltaMinutes: 30,
        expectedTripVersion: beforeShift.trip.version,
      });

      const afterShiftRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "itinerary_updated"));
      expect(afterShiftRows).toHaveLength(3);
      expect(afterShiftRows.map((r) => r.userId).sort()).toEqual(
        [alice.userId, carol.userId, dave.userId].sort(),
      );
      expect(afterShiftRows.every((r) => r.actorUserId === bob.userId)).toBe(
        true,
      );

      // 1c. PR #4.5 apply-backup transit by Carol -> single itinerary_updated per other member (no double notify!)
      await db.delete(notifications);
      const leg = await upsertTripTransitLeg(carol.userId, trip.id, {
        fromItemId: itemA.id,
        toItemId: itemB.id,
        mode: "transit",
        lineName: "東京メトロ銀座線",
        plannedDepartureTime: "10:45",
        plannedArrivalTime: "11:15",
        backupDepartureTime: "11:05",
        backupArrivalTime: "11:35",
      });
      const beforeBackup = await getTripItinerary(carol.userId, trip.id);
      await applyBackupTransitLeg(carol.userId, trip.id, leg.id, {
        expectedDayVersion: beforeBackup.trip.version,
        shiftFollowing: true,
      });

      const afterBackupRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "itinerary_updated"));
      expect(afterBackupRows).toHaveLength(3);
      expect(afterBackupRows.map((r) => r.userId).sort()).toEqual(
        [alice.userId, bob.userId, dave.userId].sort(),
      );
    },
    30_000,
  );

  it(
    "triggers sanitized notifications for comment @mentions, task assignments (excluding self-assign), and poll create/promote",
    async () => {
      const { db, alice, bob, carol, dave, trip, day1 } =
        await setupFourMemberTrip();

      const itemA = await createItineraryItem(alice.userId, trip.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "attraction",
        title: "淺草雷門",
        startTime: "09:00",
        endTime: "10:00",
      });

      // 2. Comment @mention by Bob mentioning Carol & himself -> ONLY Carol notified, zero raw comment text
      await db.delete(notifications);
      const commentCanary = ["canary", "comment", createId()].join("-");
      await createItineraryComment(bob.userId, trip.id, itemA.id, {
        content: `@Carol Editor 請核對確認碼 ${commentCanary}`,
        mentionedUserIds: [carol.userId, bob.userId],
      });

      const mentionRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "comment_mention"));
      expect(mentionRows).toHaveLength(1);
      expect(mentionRows[0]!.userId).toBe(carol.userId);
      expect(mentionRows[0]!.actorUserId).toBe(bob.userId);
      expect(mentionRows[0]!.title).not.toContain(commentCanary);
      expect(mentionRows[0]!.body).not.toContain(commentCanary);

      // 3. Task/todo assignment via createPackingItem & updatePackingItem
      await db.delete(notifications);
      // 3a. Alice creates shared todo assigned to Bob -> ONLY Bob notified
      const sharedTodo = await createPackingItem(alice.userId, trip.id, {
        scope: "shared",
        category: "documents",
        title: "領取新幹線實體車票",
        quantity: 1,
        isTodo: true,
        assigneeUserId: bob.userId,
      });
      const taskRows1 = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "task_assigned"));
      expect(taskRows1).toHaveLength(1);
      expect(taskRows1[0]!.userId).toBe(bob.userId);

      // 3b. Self-assign on create -> ZERO notifications
      await db.delete(notifications);
      await createPackingItem(alice.userId, trip.id, {
        scope: "shared",
        category: "general",
        title: "Alice 自己負責的轉接頭",
        quantity: 1,
        isTodo: true,
        assigneeUserId: alice.userId,
      });
      expect(await db.select().from(notifications)).toHaveLength(0);

      // 3c. Re-assign via updatePackingItem to Carol -> ONLY Carol notified
      await updatePackingItem(alice.userId, trip.id, sharedTodo.id, {
        assigneeUserId: carol.userId,
      });
      const taskRows2 = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "task_assigned"));
      expect(taskRows2).toHaveLength(1);
      expect(taskRows2[0]!.userId).toBe(carol.userId);

      // 3d. Re-assign to self via updatePackingItem -> ZERO notifications
      await db.delete(notifications);
      await updatePackingItem(alice.userId, trip.id, sharedTodo.id, {
        assigneeUserId: alice.userId,
      });
      expect(await db.select().from(notifications)).toHaveLength(0);

      // 4. Poll created & poll promoted -> notifies other members, excludes actor
      await db.delete(notifications);
      const poll = await createTripPoll(alice.userId, trip.id, {
        question: "第二天晚餐吃哪家？",
        allowMultiple: false,
        options: [{ title: "敘敘苑燒肉" }, { title: "今半壽喜燒" }],
      });
      const pollCreatedRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "poll_created"));
      expect(pollCreatedRows).toHaveLength(3);
      expect(pollCreatedRows.map((r) => r.userId).sort()).toEqual(
        [bob.userId, carol.userId, dave.userId].sort(),
      );

      await db.delete(notifications);
      await promoteTripPollOption(bob.userId, trip.id, poll.id, {
        optionId: poll.options[0]!.id,
        targetDay: day1.id,
        startTime: "18:30",
      });
      const pollPromotedRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "poll_promoted"));
      expect(pollPromotedRows).toHaveLength(3);
      expect(pollPromotedRows.map((r) => r.userId).sort()).toEqual(
        [alice.userId, carol.userId, dave.userId].sort(),
      );
    },
    30_000,
  );

  it(
    "triggers sanitized expense_added notifications for shared expenses and Cash Kitty deposit/spend while keeping personal expenses silent",
    async () => {
      const { db, alice, bob, carol, dave, trip } = await setupFourMemberTrip();

      // 5a. Shared expense -> notifies others, ZERO raw amount or private note!
      await db.delete(notifications);
      const expenseNoteCanary = ["canary", "expense", "note", createId()].join(
        "-",
      );
      await createExpense(
        alice.userId,
        trip.id,
        {
          title: "東京鐵塔門票",
          category: "attraction",
          expenseDate: "2026-11-10",
          currency: "JPY",
          amountMinor: 88888,
          notes: expenseNoteCanary,
          isPersonal: false,
          splitMode: "equal",
          paidByUserId: alice.userId,
          splits: [{ userId: alice.userId }, { userId: bob.userId }],
        },
        OFFLINE_FX_DEPS,
      );

      const sharedExpenseRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "expense_added"));
      expect(sharedExpenseRows).toHaveLength(3);
      expect(sharedExpenseRows.map((r) => r.userId).sort()).toEqual(
        [bob.userId, carol.userId, dave.userId].sort(),
      );
      for (const row of sharedExpenseRows) {
        expect(row.title).not.toContain("88888");
        expect(row.body).not.toContain("88888");
        expect(row.body).not.toContain("88,888");
        expect(row.body).not.toContain(expenseNoteCanary);
      }

      // 5b. Cash Kitty deposit & spend -> notifies others, ZERO amounts or private notes!
      const kitty = await createCashKitty(alice.userId, trip.id, {
        name: "東京日圓公數袋",
        currency: "JPY",
        custodianUserId: alice.userId,
      });

      await db.delete(notifications);
      const kittyDepositNoteCanary = [
        "canary",
        "deposit",
        "note",
        createId(),
      ].join("-");
      await createCashKittyContribution(bob.userId, trip.id, kitty.id, {
        contributorUserId: bob.userId,
        amountMinor: 77777,
        note: kittyDepositNoteCanary,
      });

      const kittyDepositRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "expense_added"));
      expect(kittyDepositRows).toHaveLength(3);
      expect(kittyDepositRows.map((r) => r.userId).sort()).toEqual(
        [alice.userId, carol.userId, dave.userId].sort(),
      );
      for (const row of kittyDepositRows) {
        expect(row.body).not.toContain("77777");
        expect(row.body).not.toContain(kittyDepositNoteCanary);
      }

      await db.delete(notifications);
      const kittySpendNoteCanary = ["canary", "spend", "note", createId()].join(
        "-",
      );
      await createExpense(
        carol.userId,
        trip.id,
        {
          title: "公數計程車資",
          category: "transit",
          expenseDate: "2026-11-10",
          kittyId: kitty.id,
          currency: "JPY",
          amountMinor: 66666,
          notes: kittySpendNoteCanary,
          isPersonal: false,
          splitMode: "equal",
          splits: [{ userId: alice.userId }, { userId: carol.userId }],
        },
        OFFLINE_FX_DEPS,
      );

      const kittySpendRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.type, "expense_added"));
      expect(kittySpendRows).toHaveLength(3);
      expect(kittySpendRows.map((r) => r.userId).sort()).toEqual(
        [alice.userId, bob.userId, dave.userId].sort(),
      );
      for (const row of kittySpendRows) {
        expect(row.body).not.toContain("66666");
        expect(row.body).not.toContain(kittySpendNoteCanary);
      }

      // 5c. Personal expense (isPersonal: true) -> creates ZERO notifications for anyone!
      await db.delete(notifications);
      const personalNoteCanary = [
        "canary",
        "personal",
        "note",
        createId(),
      ].join("-");
      await createExpense(
        alice.userId,
        trip.id,
        {
          title: "私人限定伴手禮",
          category: "shopping",
          expenseDate: "2026-11-10",
          currency: "JPY",
          amountMinor: 55555,
          notes: personalNoteCanary,
          isPersonal: true,
          paidByUserId: alice.userId,
          splits: [{ userId: alice.userId }],
        },
        OFFLINE_FX_DEPS,
      );
      expect(await db.select().from(notifications)).toHaveLength(0);
    },
    30_000,
  );

  it("respects quiet hours, sends sanitized payloads outside quiet hours, prunes 410/404 stale subscriptions, and handles shared-device endpoint re-registration", async () => {
    const db = getDb();
    const userA = await signUpApiUser("Push User A");
    const userB = await signUpApiUser("Push User B");

    const { trip } = await createTrip(userA.userId, {
      title: "推播測試旅程",
      destination: "Kyoto",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: userB.userId,
      role: "editor",
    });

    // Configure User B in Asia/Hong_Kong with 23:00–07:00 quiet hours
    await updateUserNotificationPreferences(userB.userId, {
      pushEnabled: true,
      quietHoursEnabled: true,
      quietStart: "23:00",
      quietEnd: "07:00",
      timezone: "Asia/Hong_Kong",
    });

    const endpointBHealthy = `https://push.example.com/sub/healthy-${createId()}`;
    const endpointB410 = `https://push.example.com/sub/gone-${createId()}`;
    const endpointB404 = `https://push.example.com/sub/notfound-${createId()}`;

    await upsertPushSubscription(userB.userId, {
      endpoint: endpointBHealthy,
      keys: { p256dh: "p256dh-healthy", auth: "auth-healthy" },
      userAgent: "TestBrowser/Healthy",
    });
    await upsertPushSubscription(userB.userId, {
      endpoint: endpointB410,
      keys: { p256dh: "p256dh-410", auth: "auth-410" },
      userAgent: "TestBrowser/410",
    });
    await upsertPushSubscription(userB.userId, {
      endpoint: endpointB404,
      keys: { p256dh: "p256dh-404", auth: "auth-404" },
      userAgent: "TestBrowser/404",
    });

    // Emit notification for User B
    const emitted = await emitTripNotifications({
      tripId: trip.id,
      actorUserId: userA.userId,
      type: "expense_added",
      title: "新增共用支出",
      body: "Push User A 在「推播測試旅程」新增了一筆共用支出「嵐山小火車」",
      targetPath: `/trips/${trip.id}/expenses`,
    });

    // In-app notification IS created and unread regardless of quiet hours
    expect(emitted.createdNotifications).toHaveLength(1);
    expect(emitted.createdNotifications[0]!.readAt).toBeNull();
    expect(emitted.pendingPushItems).toHaveLength(1);

    // 1. During User B's quiet hours (00:30 HKT = 16:30Z): mock PushSender MUST NOT be called
    const quietSenderMock = vi.fn<PushSender>(async () => ({
      ok: true,
      statusCode: 201,
    }));
    const quietSummary = await dispatchPendingWebPush(
      emitted.pendingPushItems,
      {
        sender: quietSenderMock,
        now: new Date("2026-07-01T16:30:00Z"), // 00:30 Asia/Hong_Kong
      },
    );
    expect(quietSenderMock).not.toHaveBeenCalled();
    expect(quietSummary.skippedQuietHours).toBe(1);
    expect(quietSummary.attempted).toBe(0);
    expect(quietSummary.sent).toBe(0);

    // Verify in-app notification row is still present and unread
    const inboxB = await listUserNotifications(userB.userId);
    expect(inboxB.unreadCount).toBe(1);
    expect(inboxB.notifications).toHaveLength(1);

    // 2. Outside quiet hours (12:00 HKT = 04:00Z): mock PushSender IS called, 410 & 404 pruned!
    const sentPayloads: Array<{
      sub: PushSubscriptionTarget;
      payload: WebPushPayload;
    }> = [];
    const activeSenderMock = vi.fn<PushSender>(async (sub, payload) => {
      sentPayloads.push({ sub, payload });
      if (sub.endpoint === endpointB410) {
        return { ok: false, statusCode: 410 };
      }
      if (sub.endpoint === endpointB404) {
        return { ok: false, statusCode: 404 };
      }
      return { ok: true, statusCode: 201 };
    });

    const activeSummary = await dispatchPendingWebPush(
      emitted.pendingPushItems,
      {
        sender: activeSenderMock,
        now: new Date("2026-07-01T04:00:00Z"), // 12:00 Asia/Hong_Kong
      },
    );

    expect(activeSummary.attempted).toBe(3);
    expect(activeSummary.sent).toBe(1);
    expect(activeSummary.failed).toBe(2);
    expect(activeSummary.removedSubscriptions).toBe(2);
    expect(activeSummary.skippedQuietHours).toBe(0);

    // Verify payload sanitization
    expect(sentPayloads).toHaveLength(3);
    for (const { payload } of sentPayloads) {
      expect(payload.title).toBe("新增共用支出");
      expect(payload.targetPath).toBe(`/trips/${trip.id}/expenses`);
      expect(payload.type).toBe("expense_added");
      expect(payload.notificationId).toBe(emitted.createdNotifications[0]!.id);
    }

    // Verify 410 & 404 rows were automatically deleted while healthy row stays
    const remainingSubsB = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userB.userId));
    expect(remainingSubsB).toHaveLength(1);
    expect(remainingSubsB[0]!.endpoint).toBe(endpointBHealthy);

    // 3. Shared device re-registration: User A registers endpoint X, then User B registers endpoint X
    const sharedEndpoint = `https://push.example.com/sub/shared-device-${createId()}`;
    await updateUserNotificationPreferences(userA.userId, {
      pushEnabled: true,
      quietHoursEnabled: false,
      timezone: "UTC",
    });

    await upsertPushSubscription(userA.userId, {
      endpoint: sharedEndpoint,
      keys: { p256dh: "p256dh-userA", auth: "auth-userA" },
      userAgent: "SharedDevice/1.0",
    });
    await upsertPushSubscription(userB.userId, {
      endpoint: sharedEndpoint,
      keys: { p256dh: "p256dh-userB", auth: "auth-userB" },
      userAgent: "SharedDevice/2.0",
    });

    const sharedRows = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, sharedEndpoint));
    expect(sharedRows).toHaveLength(1);
    expect(sharedRows[0]!.userId).toBe(userB.userId);
    expect(sharedRows[0]!.p256dh).toBe("p256dh-userB");

    // Dispatching a notification intended for User A MUST NOT hit sharedEndpoint
    const sharedCheckSender = vi.fn<PushSender>(async () => ({
      ok: true,
      statusCode: 201,
    }));
    const dispatchForUserA = await dispatchPendingWebPush(
      [
        {
          notificationId: createId(),
          userId: userA.userId,
          type: "itinerary_updated",
          title: "行程項目已更新",
          body: "測試通知",
          targetPath: `/trips/${trip.id}`,
        },
      ],
      {
        sender: sharedCheckSender,
        now: new Date("2026-07-01T04:00:00Z"),
      },
    );
    expect(dispatchForUserA.attempted).toBe(0);
    expect(sharedCheckSender).not.toHaveBeenCalled();

    // Dispatching for User B DOES hit sharedEndpoint (plus healthy endpoint)
    const dispatchForUserB = await dispatchPendingWebPush(
      [
        {
          notificationId: createId(),
          userId: userB.userId,
          type: "itinerary_updated",
          title: "行程項目已更新",
          body: "測試通知",
          targetPath: `/trips/${trip.id}`,
        },
      ],
      {
        sender: sharedCheckSender,
        now: new Date("2026-07-01T04:00:00Z"),
      },
    );
    expect(dispatchForUserB.sent).toBe(2);
    expect(
      sharedCheckSender.mock.calls.some(
        ([sub]) => sub.endpoint === sharedEndpoint && sub.userId === userB.userId,
      ),
    ).toBe(true);
  }, 30_000);

  it("enforces HTTP API contracts, pagination, Anti-IDOR 404, preferences validation, and push subscription ownership", async () => {
    const db = getDb();
    const userA = await signUpApiUser("API User A");
    const userB = await signUpApiUser("API User B");

    const { trip } = await createTrip(userA.userId, {
      title: "API 通知測試",
      destination: "Osaka",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: userB.userId,
      role: "editor",
    });

    // Seed 3 unread notifications for User A and 1 for User B
    const n1 = await emitTripNotifications({
      tripId: trip.id,
      actorUserId: userB.userId,
      type: "itinerary_updated",
      title: "通知一",
      body: "內容一",
      targetPath: `/trips/${trip.id}`,
    });
    await emitTripNotifications({
      tripId: trip.id,
      actorUserId: userB.userId,
      type: "poll_created",
      title: "通知二",
      body: "內容二",
      targetPath: `/trips/${trip.id}`,
    });
    await emitTripNotifications({
      tripId: trip.id,
      actorUserId: userB.userId,
      type: "expense_added",
      title: "通知三",
      body: "內容三",
      targetPath: `/trips/${trip.id}/expenses`,
    });
    await emitTripNotifications({
      tripId: trip.id,
      actorUserId: userA.userId,
      type: "itinerary_updated",
      title: "User B 通知",
      body: "User B 內容",
      targetPath: `/trips/${trip.id}`,
    });

    const notifA1Id = n1.createdNotifications[0]!.id;

    const { GET: getNotificationsRoute } = await import(
      "@/app/api/notifications/route"
    );
    const { PATCH: markReadRoute } = await import(
      "@/app/api/notifications/[id]/read/route"
    );
    const { POST: readAllRoute } = await import(
      "@/app/api/notifications/read-all/route"
    );
    const {
      GET: getPreferencesRoute,
      PATCH: patchPreferencesRoute,
    } = await import("@/app/api/notifications/preferences/route");
    const {
      POST: postPushSubRoute,
      DELETE: deletePushSubRoute,
    } = await import("@/app/api/push/subscriptions/route");

    // 1. Unauthenticated requests -> 401
    activeHeaders = new Headers();
    const unauthRes = await getNotificationsRoute(
      new Request("http://localhost/api/notifications"),
    );
    expect(unauthRes.status).toBe(401);

    // 2. GET /api/notifications pagination + accurate unreadCount
    activeHeaders = userA.headers;
    const page1Res = await getNotificationsRoute(
      new Request("http://localhost/api/notifications?limit=2&offset=0"),
    );
    expect(page1Res.status).toBe(200);
    const page1Json = (await page1Res.json()) as {
      ok: boolean;
      data: {
        notifications: Array<{ id: string; readAt: string | null }>;
        unreadCount: number;
        hasMore: boolean;
      };
    };
    expect(page1Json.ok).toBe(true);
    expect(page1Json.data.notifications).toHaveLength(2);
    expect(page1Json.data.unreadCount).toBe(3);
    expect(page1Json.data.hasMore).toBe(true);

    const page2Res = await getNotificationsRoute(
      new Request("http://localhost/api/notifications?limit=2&offset=2"),
    );
    expect(page2Res.status).toBe(200);
    const page2Json = (await page2Res.json()) as {
      data: { notifications: Array<{ id: string }>; hasMore: boolean };
    };
    expect(page2Json.data.notifications).toHaveLength(1);
    expect(page2Json.data.hasMore).toBe(false);

    // 3. Anti-IDOR: User B attempting to mark User A's notification read -> 404!
    activeHeaders = userB.headers;
    const idorRes = await markReadRoute(
      new Request(`http://localhost/api/notifications/${notifA1Id}/read`, {
        method: "PATCH",
      }),
      { params: Promise.resolve({ id: notifA1Id }) },
    );
    expect(idorRes.status).toBe(404);

    // User A marks own notification read -> 200 & unreadCount becomes 2
    activeHeaders = userA.headers;
    const readOwnRes = await markReadRoute(
      new Request(`http://localhost/api/notifications/${notifA1Id}/read`, {
        method: "PATCH",
      }),
      { params: Promise.resolve({ id: notifA1Id }) },
    );
    expect(readOwnRes.status).toBe(200);
    const readOwnJson = (await readOwnRes.json()) as {
      data: {
        notification: { id: string; readAt: string | null };
        unreadCount: number;
      };
    };
    expect(readOwnJson.data.notification.id).toBe(notifA1Id);
    expect(readOwnJson.data.notification.readAt).not.toBeNull();
    expect(readOwnJson.data.unreadCount).toBe(2);

    // 4. POST /api/notifications/read-all marks User A's remaining unread, leaves User B untouched
    const readAllRes = await readAllRoute();
    expect(readAllRes.status).toBe(200);
    const readAllJson = (await readAllRes.json()) as {
      data: { updatedCount: number; unreadCount: number };
    };
    expect(readAllJson.data.updatedCount).toBe(2);
    expect(readAllJson.data.unreadCount).toBe(0);

    // Verify User B still has 1 unread
    const inboxBAfterReadAll = await listUserNotifications(userB.userId);
    expect(inboxBAfterReadAll.unreadCount).toBe(1);

    // 5. GET / PATCH /api/notifications/preferences returns vapidPublicKey & pushConfigured + validates
    const origPub = process.env.VAPID_PUBLIC_KEY;
    const origPriv = process.env.VAPID_PRIVATE_KEY;
    const origSub = process.env.VAPID_SUBJECT;
    const testVapidPub = Buffer.alloc(32, 0x11).toString("base64url");
    const testVapidPriv = Buffer.alloc(32, 0x22).toString("base64url");
    try {
      process.env.VAPID_PUBLIC_KEY = testVapidPub;
      process.env.VAPID_PRIVATE_KEY = testVapidPriv;
      process.env.VAPID_SUBJECT = "mailto:test@example.com";

      activeHeaders = userA.headers;
      const getPrefRes = await getPreferencesRoute();
      expect(getPrefRes.status).toBe(200);
      const getPrefJson = (await getPrefRes.json()) as {
        data: {
          pushConfigured: boolean;
          vapidPublicKey: string | null;
          preferences: {
            timezone: string;
            quietStart: string;
            quietEnd: string;
          };
        };
      };
      expect(getPrefJson.data.pushConfigured).toBe(true);
      expect(getPrefJson.data.vapidPublicKey).toBe(testVapidPub);

      // Invalid timezone -> 400
      const badTzRes = await patchPreferencesRoute(
        new Request("http://localhost/api/notifications/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timezone: "Mars/Olympus" }),
        }),
      );
      expect(badTzRes.status).toBe(400);

      // Invalid HH:MM -> 400
      const badTimeRes = await patchPreferencesRoute(
        new Request("http://localhost/api/notifications/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quietStart: "25:00" }),
        }),
      );
      expect(badTimeRes.status).toBe(400);

      // Valid PATCH -> 200 and persists in DB
      const okPrefRes = await patchPreferencesRoute(
        new Request("http://localhost/api/notifications/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timezone: "Asia/Hong_Kong",
            quietStart: "22:30",
            quietEnd: "06:45",
            notifyExpenses: false,
          }),
        }),
      );
      expect(okPrefRes.status).toBe(200);
      const okPrefJson = (await okPrefRes.json()) as {
        data: {
          preferences: {
            timezone: string;
            quietStart: string;
            quietEnd: string;
            notifyExpenses: boolean;
          };
        };
      };
      expect(okPrefJson.data.preferences).toMatchObject({
        timezone: "Asia/Hong_Kong",
        quietStart: "22:30",
        quietEnd: "06:45",
        notifyExpenses: false,
      });

      const [prefRow] = await db
        .select()
        .from(userNotificationPreferences)
        .where(eq(userNotificationPreferences.userId, userA.userId));
      expect(prefRow?.timezone).toBe("Asia/Hong_Kong");
      expect(prefRow?.quietStart).toBe("22:30");
      expect(prefRow?.quietEnd).toBe("06:45");
      expect(prefRow?.notifyExpenses).toBe(false);
    } finally {
      if (origPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = origPub;
      if (origPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = origPriv;
      if (origSub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = origSub;
    }

    // 6. POST / DELETE /api/push/subscriptions ownership & upsert
    const endpointX = `https://push.example.com/sub/api-ownership-${createId()}`;
    activeHeaders = userA.headers;
    const subARes = await postPushSubRoute(
      new Request("http://localhost/api/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: endpointX,
          keys: { p256dh: "api-p256dh-A", auth: "api-auth-A" },
          userAgent: "AgentA",
        }),
      }),
    );
    expect(subARes.status).toBe(201);

    // User B re-registers same endpoint -> ownership moves to User B
    activeHeaders = userB.headers;
    const subBRes = await postPushSubRoute(
      new Request("http://localhost/api/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: endpointX,
          keys: { p256dh: "api-p256dh-B", auth: "api-auth-B" },
          userAgent: "AgentB",
        }),
      }),
    );
    expect(subBRes.status).toBe(201);

    // User A CANNOT delete User B's endpoint
    activeHeaders = userA.headers;
    const delByARes = await deletePushSubRoute(
      new Request("http://localhost/api/push/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: endpointX }),
      }),
    );
    expect(delByARes.status).toBe(200);
    const delByAJson = (await delByARes.json()) as {
      data: { deleted: boolean };
    };
    expect(delByAJson.data.deleted).toBe(false);

    const [stillOwnedByB] = await db
      .select()
      .from(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpoint, endpointX),
          eq(pushSubscriptions.userId, userB.userId),
        ),
      );
    expect(stillOwnedByB).toBeDefined();

    // User B CAN delete own endpoint
    activeHeaders = userB.headers;
    const delByBRes = await deletePushSubRoute(
      new Request("http://localhost/api/push/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: endpointX }),
      }),
    );
    expect(delByBRes.status).toBe(200);
    const delByBJson = (await delByBRes.json()) as {
      data: { deleted: boolean };
    };
    expect(delByBJson.data.deleted).toBe(true);

    const remainingX = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpointX));
    expect(remainingX).toHaveLength(0);
  }, 30_000);

  it("strictly isolates notifications, push_subscriptions, and user_notification_preferences from /share/[token] and owner JSON backup", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Isolation Owner");
    const member = await signUpApiUser("Isolation Member");

    const { trip } = await createTrip(owner.userId, {
      title: "隔離驗證旅程",
      destination: "Fukuoka",
      startDate: "2026-12-15",
      endDate: "2026-12-17",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: member.userId,
      role: "editor",
    });

    const canaryTitle = ["canary", "title", createId()].join("-");
    const canaryBody = ["canary", "body", createId()].join("-");
    const canaryEndpoint = `https://push.example.com/sub/canary-${createId()}`;
    const canaryP256dh = Buffer.alloc(16, 0x33).toString("base64url");
    const canaryAuth = Buffer.alloc(16, 0x44).toString("base64url");

    await emitTripNotifications({
      tripId: trip.id,
      actorUserId: member.userId,
      type: "itinerary_updated",
      title: canaryTitle,
      body: canaryBody,
      targetPath: `/trips/${trip.id}`,
    });

    await upsertPushSubscription(owner.userId, {
      endpoint: canaryEndpoint,
      keys: { p256dh: canaryP256dh, auth: canaryAuth },
      userAgent: "TestCanaryAgent/1.0",
    });

    await updateUserNotificationPreferences(owner.userId, {
      timezone: "Pacific/Honolulu",
      quietStart: "21:15",
      quietEnd: "06:15",
    });

    // 1. Public share snapshot (/share/[token])
    const { rawToken } = await createOrRotateTripPublicShare(
      owner.userId,
      trip.id,
    );
    const sharedSnapshot = await getPublicSharedTripByToken(rawToken);
    const serializedShare = JSON.stringify(sharedSnapshot);

    expect(serializedShare).not.toContain("notifications");
    expect(serializedShare).not.toContain("pushSubscriptions");
    expect(serializedShare).not.toContain("push_subscriptions");
    expect(serializedShare).not.toContain("userNotificationPreferences");
    expect(serializedShare).not.toContain("user_notification_preferences");
    expect(serializedShare).not.toContain(canaryTitle);
    expect(serializedShare).not.toContain(canaryBody);
    expect(serializedShare).not.toContain(canaryEndpoint);
    expect(serializedShare).not.toContain(canaryP256dh);
    expect(serializedShare).not.toContain(canaryAuth);
    expect(serializedShare).not.toContain("Pacific/Honolulu");

    // 2. Owner JSON backup (exportTripJsonBackup)
    const backup = await exportTripJsonBackup(owner.userId, trip.id);
    const serializedBackup = JSON.stringify(backup);

    expect(serializedBackup).not.toContain("notifications");
    expect(serializedBackup).not.toContain("pushSubscriptions");
    expect(serializedBackup).not.toContain("push_subscriptions");
    expect(serializedBackup).not.toContain("userNotificationPreferences");
    expect(serializedBackup).not.toContain("user_notification_preferences");
    expect(serializedBackup).not.toContain(canaryTitle);
    expect(serializedBackup).not.toContain(canaryBody);
    expect(serializedBackup).not.toContain(canaryEndpoint);
    expect(serializedBackup).not.toContain(canaryP256dh);
    expect(serializedBackup).not.toContain(canaryAuth);
    expect(serializedBackup).not.toContain("Pacific/Honolulu");
  }, 30_000);
});
