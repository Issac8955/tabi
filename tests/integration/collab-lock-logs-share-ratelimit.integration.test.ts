import { createId } from "@paralleldrive/cuid2";
import { inArray } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "@/db";
import {
  itineraryItems,
  rateLimitEntries,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { SHARE_UNLOCK_COOKIE_NAME } from "@/lib/share-auth";
import { listTripActivityLogs } from "@/services/activity-log";
import { AppError } from "@/services/errors";
import { createExpense } from "@/services/expenses";
import { exportTripJsonBackup } from "@/services/export";
import {
  copyTripDay,
  createItineraryItem,
  moveAndReorderItineraryItem,
  swapTripDays,
  updateItineraryItem,
} from "@/services/itinerary";
import { createPackingItem } from "@/services/packing";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
  updateTripPublicShareSettings,
} from "@/services/public-share";
import { consumeRateLimit } from "@/services/rate-limit";
import { createShoppingItem } from "@/services/shopping";
import { createTicket } from "@/services/tickets";
import { createTrip, updateTrip } from "@/services/trips";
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

function extractCookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

describe("PR #7 Collaboration safety, optimistic locking, activity log, share upgrades & Neon rate limiting (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdRateLimitKeys: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
    await truncateAllTables();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
    const db = getDb();

    if (createdRateLimitKeys.length > 0) {
      await db
        .delete(rateLimitEntries)
        .where(inArray(rateLimitEntries.key, createdRateLimitKeys));
      createdRateLimitKeys.length = 0;
    }

    if (createdTripIds.length > 0) {
      await db
        .delete(itineraryItems)
        .where(inArray(itineraryItems.tripId, createdTripIds));
      await db.delete(trips).where(inArray(trips.id, createdTripIds));
      createdTripIds.length = 0;
    }

    if (createdUserIds.length > 0) {
      await db.delete(user).where(inArray(user.id, createdUserIds));
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeTestDb();
  });

  async function signUpTestUser(name: string) {
    const email = `pr7-${createId()}@example.com`;
    const password = "TabiTestPassword123!";
    const signUpRes = await auth.api.signUpEmail({
      body: { email, password, name },
      asResponse: true,
    });
    if (signUpRes.status !== 200) {
      throw new Error(`Unexpected sign-up status ${signUpRes.status}`);
    }
    const body = (await signUpRes.json()) as { user: { id: string } };
    createdUserIds.push(body.user.id);
    return {
      userId: body.user.id,
      headers: new Headers({ cookie: extractCookieHeader(signUpRes) }),
    };
  }

  it("enforces fine-grained item and trip optimistic locking (409 + latest) without blocking distinct items", async () => {
    const owner = await signUpTestUser("Lock Owner");
    const editor = await signUpTestUser("Lock Editor");

    const { trip, days } = await createTrip(owner.userId, {
      title: "樂觀鎖測試旅程",
      destination: "大阪",
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db
      .insert(tripMembers)
      .values({ tripId: trip.id, userId: editor.userId, role: "editor" });

    const itemA = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "道頓堀章魚燒",
      startTime: "12:00",
    });
    const itemB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "大阪城天守閣",
      startTime: "15:00",
    });

    expect(itemA.version).toBe(1);
    expect(itemB.version).toBe(1);
    expect(trip.version).toBe(1);

    // 1. Concurrent updates on two DIFFERENT items succeed independently
    const [resA, resB] = await Promise.all([
      updateItineraryItem(owner.userId, trip.id, itemA.id, {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "food",
        title: "道頓堀本店章魚燒",
        startTime: "12:00",
        expectedVersion: itemA.version,
      }),
      updateItineraryItem(editor.userId, trip.id, itemB.id, {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "attraction",
        title: "大阪城公園＋天守閣",
        startTime: "15:00",
        expectedVersion: itemB.version,
      }),
    ]);

    expect(resA.version).toBe(2);
    expect(resB.version).toBe(2);

    // 2. Concurrent same-version updates to itemA: 1 succeeds (v3), 1 fails with CONFLICT + latest(v3)
    const concurrentSame = await Promise.allSettled([
      updateItineraryItem(owner.userId, trip.id, itemA.id, {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "food",
        title: "Owner 更新版本",
        expectedVersion: 2,
      }),
      updateItineraryItem(editor.userId, trip.id, itemA.id, {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "food",
        title: "Editor 競爭版本",
        expectedVersion: 2,
      }),
    ]);

    const fulfilled = concurrentSame.filter((r) => r.status === "fulfilled");
    const rejected = concurrentSame.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winner = (fulfilled[0] as PromiseFulfilledResult<typeof resA>).value;
    const err = (rejected[0] as PromiseRejectedResult).reason as AppError;
    expect(winner.version).toBe(3);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("CONFLICT");
    expect((err.details as { latest: typeof resA }).latest.version).toBe(3);
    expect((err.details as { latest: typeof resA }).latest.title).toBe(
      winner.title,
    );

    // 3. Force overwrite using latest.version succeeds
    const overwritten = await updateItineraryItem(
      editor.userId,
      trip.id,
      itemA.id,
      {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "food",
        title: "Editor 覆蓋最終版",
        expectedVersion: (err.details as { latest: typeof resA }).latest.version,
      },
    );
    expect(overwritten.version).toBe(4);
    expect(overwritten.title).toBe("Editor 覆蓋最終版");

    // 4. Trip-level version locking: updateTrip bumps version, stale expectedTripVersion triggers 409 on DnD / day ops
    const updatedTripRes = await updateTrip(owner.userId, trip.id, {
      title: "樂觀鎖測試旅程 v2",
      destination: "大阪",
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
      expectedTripVersion: 1,
    });
    expect(updatedTripRes.trip.version).toBe(2);

    await expect(
      swapTripDays(editor.userId, trip.id, {
        sourceDayId: days[0]!.id,
        targetDayId: days[1]!.id,
        expectedTripVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" } satisfies Partial<AppError>);

    await expect(
      copyTripDay(editor.userId, trip.id, {
        sourceDayId: days[0]!.id,
        targetDayId: days[2]!.id,
        expectedTripVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" } satisfies Partial<AppError>);

    await expect(
      moveAndReorderItineraryItem(editor.userId, trip.id, {
        itemId: itemB.id,
        targetTripDayId: days[1]!.id,
        targetIndex: 0,
        expectedTripVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" } satisfies Partial<AppError>);

    // Valid expectedTripVersion succeeds
    await swapTripDays(owner.userId, trip.id, {
      sourceDayId: days[0]!.id,
      targetDayId: days[1]!.id,
      expectedTripVersion: 2,
    });
  });

  it("isolates private/personal records from activity logs and owner JSON backup, and enforces owner-only backup RBAC", async () => {
    const owner = await signUpTestUser("Backup Owner");
    const editor = await signUpTestUser("Backup Editor");
    const viewer = await signUpTestUser("Backup Viewer");
    const outsider = await signUpTestUser("Backup Outsider");

    const { trip, days } = await createTrip(owner.userId, {
      title: "安全備份隔離測試",
      destination: "京都",
      startDate: "2026-10-01",
      endDate: "2026-10-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // Shared records
    await createItineraryItem(editor.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "SHARED_KIYOMIZU_TEMPLE",
    });
    await createTicket(editor.userId, trip.id, {
      ticketType: "train",
      visibility: "shared",
      title: "SHARED_HARUKA_TICKET",
    });
    await createExpense(editor.userId, trip.id, {
      title: "SHARED_DINNER_EXPENSE",
      category: "food",
      expenseDate: "2026-10-01",
      paidByUserId: editor.userId,
      currency: "JPY",
      amountMinor: 4000,
      splitMode: "equal",
      isPersonal: false,
      splits: [{ userId: owner.userId }, { userId: editor.userId }],
    });

    // Owner's own private/personal records (allowed in owner backup, NEVER in activity logs)
    await createTicket(owner.userId, trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "OWNER_PRIVATE_PASS",
    });
    await createShoppingItem(owner.userId, trip.id, {
      scope: "personal",
      title: "OWNER_PERSONAL_WATCH",
      currency: "JPY",
    });

    // Editor's private/personal records (MUST NEVER appear in activity logs OR owner JSON backup!)
    await createTicket(editor.userId, trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "EDITOR_SECRET_PRIVATE_TICKET",
    });
    await createPackingItem(editor.userId, trip.id, {
      scope: "personal",
      category: "documents",
      title: "EDITOR_SECRET_PERSONAL_PACKING",
      quantity: 1,
    });
    await createShoppingItem(editor.userId, trip.id, {
      scope: "personal",
      title: "EDITOR_SECRET_PERSONAL_SHOPPING",
      currency: "JPY",
    });
    await createExpense(editor.userId, trip.id, {
      title: "EDITOR_SECRET_PERSONAL_EXPENSE",
      category: "shopping",
      expenseDate: "2026-10-01",
      paidByUserId: editor.userId,
      currency: "JPY",
      amountMinor: 9999,
      splitMode: "equal",
      isPersonal: true,
      splits: [{ userId: editor.userId }],
    });

    // Verify activity logs record shared events and ZERO private/personal events
    const { logs } = await listTripActivityLogs(owner.userId, trip.id);
    const logsSerialized = JSON.stringify(logs);
    expect(logsSerialized).toContain("SHARED_KIYOMIZU_TEMPLE");
    expect(logsSerialized).toContain("SHARED_HARUKA_TICKET");
    expect(logsSerialized).toContain("SHARED_DINNER_EXPENSE");
    expect(logsSerialized).not.toContain("OWNER_PRIVATE_PASS");
    expect(logsSerialized).not.toContain("OWNER_PERSONAL_WATCH");
    expect(logsSerialized).not.toContain("EDITOR_SECRET_");

    // Verify RBAC for owner JSON backup
    await expect(
      exportTripJsonBackup(editor.userId, trip.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
    await expect(
      exportTripJsonBackup(viewer.userId, trip.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
    await expect(
      exportTripJsonBackup(outsider.userId, trip.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Verify owner backup includes shared + owner's own private, and ZERO editor private data
    const backup = await exportTripJsonBackup(owner.userId, trip.id);
    expect(backup.schemaVersion).toBe("2.0");
    expect(backup.sharedTickets.map((t) => t.title)).toEqual([
      "SHARED_HARUKA_TICKET",
    ]);
    expect(backup.privateTickets.map((t) => t.title)).toEqual([
      "OWNER_PRIVATE_PASS",
    ]);
    expect(backup.personalShopping.map((s) => s.title)).toEqual([
      "OWNER_PERSONAL_WATCH",
    ]);
    expect(backup.expenses.map((e) => e.title)).toEqual([
      "SHARED_DINNER_EXPENSE",
    ]);
    expect(backup.personalExpenses).toHaveLength(0);

    const backupSerialized = JSON.stringify(backup);
    expect(backupSerialized).not.toContain("EDITOR_SECRET_PRIVATE_TICKET");
    expect(backupSerialized).not.toContain("EDITOR_SECRET_PERSONAL_PACKING");
    expect(backupSerialized).not.toContain("EDITOR_SECRET_PERSONAL_SHOPPING");
    expect(backupSerialized).not.toContain("EDITOR_SECRET_PERSONAL_EXPENSE");

    // Verify HTTP backup route + activity-logs route Anti-IDOR
    const { GET: getBackup } = await import(
      "@/app/api/trips/[tripId]/export/json/route"
    );
    const { GET: getActivityLogs } = await import(
      "@/app/api/trips/[tripId]/activity-logs/route"
    );

    activeHeaders = outsider.headers;
    expect(
      (
        await getActivityLogs(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/activity-logs`,
          ),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = editor.headers;
    expect(
      (
        await getBackup(
          new Request(`http://localhost:3000/api/trips/${trip.id}/export/json`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    activeHeaders = owner.headers;
    const backupRes = await getBackup(
      new Request(`http://localhost:3000/api/trips/${trip.id}/export/json`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(backupRes.status).toBe(200);
    expect(backupRes.headers.get("content-disposition")).toContain("attachment");
  });

  it("enforces share password protection, immediate cookie revocation on password change, expiry 410, and companion showSharedTickets boundaries", async () => {
    const owner = await signUpTestUser("Share Sec Owner");
    const cloner = await signUpTestUser("Share Sec Cloner");

    const { trip, days } = await createTrip(owner.userId, {
      title: "同行者密碼分享測試",
      destination: "札幌",
      startDate: "2026-12-01",
      endDate: "2026-12-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "大通公園集合",
      startTime: "09:00",
    });
    await createTicket(owner.userId, trip.id, {
      ticketType: "train",
      visibility: "shared",
      title: "SHARED_JR_PASS",
    });
    await createTicket(owner.userId, trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "NEVER_LEAK_PRIVATE_TICKET",
    });

    const createdShare = await createOrRotateTripPublicShare(
      owner.userId,
      trip.id,
    );

    // Configure companion mode + password + showSharedTickets=false
    await updateTripPublicShareSettings(owner.userId, trip.id, {
      defaultViewMode: "companion",
      showSharedTickets: false,
      password: "pass-one-1111",
    });

    const { POST: postUnlock } = await import(
      "@/app/api/share/[token]/unlock/route"
    );
    const { GET: getPublicShare } = await import(
      "@/app/api/share/[token]/route"
    );

    // 1. Unauthenticated request without unlock cookie -> 401
    const lockedRes = await getPublicShare(
      new Request(`http://localhost:3000/api/share/${createdShare.rawToken}`),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(lockedRes.status).toBe(401);

    // 2. Wrong password -> 401
    const badUnlockRes = await postUnlock(
      new Request(
        `http://localhost:3000/api/share/${createdShare.rawToken}/unlock`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({ password: "wrong-password" }),
        },
      ),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(badUnlockRes.status).toBe(401);

    // 3. Correct password -> 200 + HttpOnly unlock cookie
    const goodUnlockRes = await postUnlock(
      new Request(
        `http://localhost:3000/api/share/${createdShare.rawToken}/unlock`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({ password: "pass-one-1111" }),
        },
      ),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(goodUnlockRes.status).toBe(200);
    const cookiePair = extractCookieHeader(goodUnlockRes);
    expect(cookiePair).toContain(`${SHARE_UNLOCK_COOKIE_NAME}=`);

    // 4. Companion mode with showSharedTickets = false hides ALL tickets
    const companionRes = await getPublicShare(
      new Request(`http://localhost:3000/api/share/${createdShare.rawToken}`, {
        headers: { cookie: cookiePair },
      }),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(companionRes.status).toBe(200);
    const companionJson = (await companionRes.json()) as {
      data: Awaited<ReturnType<typeof getPublicSharedTripByToken>>;
    };
    expect(companionJson.data.shareConfig.effectiveViewMode).toBe("companion");
    expect(companionJson.data.sharedTickets).toEqual([]);

    // 5. Enable showSharedTickets = true -> shared ticket appears, private NEVER appears
    await updateTripPublicShareSettings(owner.userId, trip.id, {
      showSharedTickets: true,
    });
    const withSharedRes = await getPublicShare(
      new Request(`http://localhost:3000/api/share/${createdShare.rawToken}`, {
        headers: { cookie: cookiePair },
      }),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(withSharedRes.status).toBe(200);
    const withSharedJson = (await withSharedRes.json()) as {
      data: Awaited<ReturnType<typeof getPublicSharedTripByToken>>;
    };
    expect(withSharedJson.data.sharedTickets.map((t) => t.title)).toEqual([
      "SHARED_JR_PASS",
    ]);
    expect(JSON.stringify(withSharedJson)).not.toContain(
      "NEVER_LEAK_PRIVATE_TICKET",
    );

    // 6. Owner changes password -> previous cookiePair IMMEDIATELY invalidated (401)!
    await updateTripPublicShareSettings(owner.userId, trip.id, {
      password: "pass-two-2222",
    });
    const staleCookieRes = await getPublicShare(
      new Request(`http://localhost:3000/api/share/${createdShare.rawToken}`, {
        headers: { cookie: cookiePair },
      }),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(staleCookieRes.status).toBe(401);

    // 7. Expired expiresAt -> 410 GONE on public GET, unlock, and clone
    await updateTripPublicShareSettings(owner.userId, trip.id, {
      password: null,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredRes = await getPublicShare(
      new Request(`http://localhost:3000/api/share/${createdShare.rawToken}`),
      { params: Promise.resolve({ token: createdShare.rawToken }) },
    );
    expect(expiredRes.status).toBe(410);

    await expect(
      clonePublicSharedTrip(cloner.userId, createdShare.rawToken, {
        startDate: "2027-01-01",
      }),
    ).rejects.toMatchObject({ code: "GONE" } satisfies Partial<AppError>);
  });

  it("enforces atomic Neon Postgres rate limit (429 + Retry-After) and resets after window expiry", async () => {
    const key = `test-rate:${createId()}`;
    createdRateLimitKeys.push(key);
    const t0 = new Date("2026-12-09T12:00:00.000Z");

    const r1 = await consumeRateLimit({
      key,
      limit: 3,
      windowMs: 60_000,
      now: t0,
      cleanupProbability: 0,
    });
    const r2 = await consumeRateLimit({
      key,
      limit: 3,
      windowMs: 60_000,
      now: new Date(t0.getTime() + 1000),
      cleanupProbability: 0,
    });
    const r3 = await consumeRateLimit({
      key,
      limit: 3,
      windowMs: 60_000,
      now: new Date(t0.getTime() + 2000),
      cleanupProbability: 0,
    });
    const r4 = await consumeRateLimit({
      key,
      limit: 3,
      windowMs: 60_000,
      now: new Date(t0.getTime() + 3000),
      cleanupProbability: 0,
    });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(true);
    expect(r4.allowed).toBe(false);
    expect(r4.count).toBe(4);
    expect(r4.retryAfterSeconds).toBeGreaterThanOrEqual(50);

    // HTTP unlock endpoint returns 429 + Retry-After after 10 attempts
    const owner = await signUpTestUser("RL Owner");
    const { trip } = await createTrip(owner.userId, {
      title: "限流測試",
      destination: "台北",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });
    createdTripIds.push(trip.id);

    const share = await createOrRotateTripPublicShare(owner.userId, trip.id);
    await updateTripPublicShareSettings(owner.userId, trip.id, {
      password: "test-1111",
    });

    const { POST: postUnlock } = await import(
      "@/app/api/share/[token]/unlock/route"
    );

    const clientIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 10; i += 1) {
      const attempt = await postUnlock(
        new Request(
          `http://localhost:3000/api/share/${share.rawToken}/unlock`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": clientIp,
            },
            body: JSON.stringify({ password: "wrong-password" }),
          },
        ),
        { params: Promise.resolve({ token: share.rawToken }) },
      );
      expect(attempt.status).toBe(401);
    }

    const blocked = await postUnlock(
      new Request(`http://localhost:3000/api/share/${share.rawToken}/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": clientIp,
        },
        body: JSON.stringify({ password: "test-1111" }),
      }),
      { params: Promise.resolve({ token: share.rawToken }) },
    );
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);

    // Window resets cleanly once past windowResetAt
    const afterWindow = await consumeRateLimit({
      key,
      limit: 3,
      windowMs: 60_000,
      now: new Date(t0.getTime() + 65_000),
      cleanupProbability: 0,
    });
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.count).toBe(1);
  });
});
