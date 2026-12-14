import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import {
  itineraryComments,
  itineraryItems,
  itineraryNotes,
  tripExpenses,
  tripMembers,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  createDaySnapshot,
  listDaySnapshots,
  restoreDaySnapshot,
} from "@/services/day-snapshots";
import { createExpense } from "@/services/expenses";
import { createItineraryItem, getTripItinerary } from "@/services/itinerary";
import {
  createItineraryComment,
  deleteItineraryComment,
  listItemComments,
} from "@/services/itinerary-comments";
import { createItineraryNote } from "@/services/itinerary-notes";
import { createPackingItem, getTripPackingList } from "@/services/packing";
import {
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import {
  createTripPoll,
  promoteTripPollOption,
  voteTripPoll,
} from "@/services/trip-polls";
import { createTrip, setTripArchived } from "@/services/trips";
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

async function signUpTestUser(name: string) {
  const email = `m3pr4-${createId()}@example.com`;
  const password = "TabiM3Pr4TestPassword123!";
  const res = await auth.api.signUpEmail({
    body: { email, password, name },
    asResponse: true,
  });
  if (res.status !== 200) {
    throw new Error(`Unexpected signUp status ${res.status}`);
  }
  const json = (await res.json()) as { user: { id: string } };
  return { userId: json.user.id, name };
}

describe("M3 PR #4: Comments, Polls, Task Assignment & Day Snapshots (integration)", () => {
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

  it("validates @mention membership, comment delete permissions, and archived/IDOR guards", async () => {
    const db = getDb();
    const owner = await signUpTestUser("Owner Alice");
    const editor = await signUpTestUser("Editor Bob");
    const editor2 = await signUpTestUser("Editor Carol");
    const viewer = await signUpTestUser("Viewer Dave");
    const outsider = await signUpTestUser("Outsider Eve");

    const { trip, days } = await createTrip(owner.userId, {
      title: "東京留言測試",
      destination: "Tokyo",
      startDate: "2026-10-10",
      endDate: "2026-10-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: editor2.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const item = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "築地場外市場",
    });

    // Valid @mention creates comment
    const comment = await createItineraryComment(
      editor.userId,
      trip.id,
      item.id,
      {
        content: "@Owner Alice 記得早上 8 點前排隊！",
        mentionedUserIds: [owner.userId],
      },
    );
    expect(comment.mentionedUserIds).toEqual([owner.userId]);
    expect(comment.mentionedUsers).toEqual([
      { userId: owner.userId, name: owner.name },
    ]);

    // Invalid mention outside trip rejects with 400 VALIDATION_ERROR
    await expect(
      createItineraryComment(editor.userId, trip.id, item.id, {
        content: "@Outsider",
        mentionedUserIds: [outsider.userId],
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    // Viewer write rejects 403 FORBIDDEN
    await expect(
      createItineraryComment(viewer.userId, trip.id, item.id, {
        content: "檢視者不可留言",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Non-member reads/writes reject 404 NOT_FOUND
    await expect(
      listItemComments(outsider.userId, trip.id, item.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Other editor cannot delete editor's comment (403)
    await expect(
      deleteItineraryComment(editor2.userId, trip.id, comment.id),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Owner CAN delete editor's comment
    const deleted = await deleteItineraryComment(
      owner.userId,
      trip.id,
      comment.id,
    );
    expect(deleted.deletedCommentId).toBe(comment.id);

    // Archived trip blocks comment creation with 403 FORBIDDEN
    await setTripArchived(owner.userId, trip.id, true);
    await expect(
      createItineraryComment(owner.userId, trip.id, item.id, {
        content: "已歸檔不可留言",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
  });

  it("handles single/multi choice polls, expiry conflicts, and prevents concurrent double-promote", async () => {
    const db = getDb();
    const owner = await signUpTestUser("Poll Owner");
    const editor = await signUpTestUser("Poll Editor");

    const { trip, days } = await createTrip(owner.userId, {
      title: "大阪投票測試",
      destination: "Osaka",
      startDate: "2026-11-01",
      endDate: "2026-11-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: editor.userId,
      role: "editor",
    });

    // Single choice switches vote atomically
    const singlePoll = await createTripPoll(owner.userId, trip.id, {
      question: "Day 2 晚餐二選一",
      allowMultiple: false,
      options: [{ title: "章魚燒老店" }, { title: "大阪燒名店" }],
    });

    const opt1 = singlePoll.options[0]!;
    const opt2 = singlePoll.options[1]!;

    const afterVote1 = await voteTripPoll(owner.userId, trip.id, singlePoll.id, {
      optionId: opt1.id,
    });
    expect(afterVote1.totalVotes).toBe(1);
    expect(afterVote1.options[0]!.hasVoted).toBe(true);

    const afterSwitch = await voteTripPoll(
      owner.userId,
      trip.id,
      singlePoll.id,
      { optionId: opt2.id },
    );
    expect(afterSwitch.totalVotes).toBe(1);
    expect(afterSwitch.options[0]!.hasVoted).toBe(false);
    expect(afterSwitch.options[1]!.hasVoted).toBe(true);

    // Multi choice accumulates votes
    const multiPoll = await createTripPoll(owner.userId, trip.id, {
      question: "點心都要吃什麼",
      allowMultiple: true,
      options: [{ title: "抹茶" }, { title: "刨冰" }],
    });
    await voteTripPoll(owner.userId, trip.id, multiPoll.id, {
      optionId: multiPoll.options[0]!.id,
    });
    const afterMulti = await voteTripPoll(owner.userId, trip.id, multiPoll.id, {
      optionId: multiPoll.options[1]!.id,
    });
    expect(afterMulti.totalVotes).toBe(2);

    // Expired poll rejects votes with 409 CONFLICT
    const expiredPoll = await createTripPoll(owner.userId, trip.id, {
      question: "已過期投票",
      allowMultiple: false,
      closesAt: new Date(Date.now() - 60_000).toISOString(),
      options: [{ title: "A" }, { title: "B" }],
    });
    await expect(
      voteTripPoll(owner.userId, trip.id, expiredPoll.id, {
        optionId: expiredPoll.options[0]!.id,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "CONFLICT" });

    // Concurrent double promote: exactly one succeeds and one throws CONFLICT (409), zero duplicate items
    const results = await Promise.allSettled([
      promoteTripPollOption(owner.userId, trip.id, singlePoll.id, {
        optionId: opt2.id,
        targetDay: days[1]!.id,
        startTime: "18:30",
      }),
      promoteTripPollOption(editor.userId, trip.id, singlePoll.id, {
        optionId: opt2.id,
        targetDay: days[1]!.id,
        startTime: "19:00",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      (rejected[0] as PromiseRejectedResult).reason,
    ).toMatchObject({ name: "AppError", code: "CONFLICT" });

    const scheduledRows = await db
      .select()
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, trip.id),
          eq(itineraryItems.tripDayId, days[1]!.id),
        ),
      );
    expect(scheduledRows).toHaveLength(1);
    expect(scheduledRows[0]!.title).toBe("大阪燒名店");
  });

  it("enforces FIFO 3 snapshots, ADR-6 Plan B protection preserving expenses/notes/comments, task readiness & zero share leakage", async () => {
    const db = getDb();
    const owner = await signUpTestUser("Snapshot Owner");
    const editor = await signUpTestUser("Snapshot Editor");
    const outsider = await signUpTestUser("Snapshot Outsider");

    const { trip, days } = await createTrip(owner.userId, {
      title: "京都快照與分享隔離",
      destination: "Kyoto",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: editor.userId,
      role: "editor",
    });

    const day1 = days[0]!;
    const itemOriginal = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "attraction",
      title: "清水寺參拜",
      startTime: "09:00",
      endTime: "10:30",
    });

    // Save 4 snapshots sequentially -> FIFO cap keeps latest 3 only
    const snap1 = await createDaySnapshot(owner.userId, trip.id, day1.id, {
      label: "快照一（最早）",
    });
    const snap2 = await createDaySnapshot(owner.userId, trip.id, day1.id, {
      label: "快照二",
    });
    const snap3 = await createDaySnapshot(owner.userId, trip.id, day1.id, {
      label: "快照三",
    });
    const snap4 = await createDaySnapshot(owner.userId, trip.id, day1.id, {
      label: "快照四（最新）",
    });

    const listedSnaps = await listDaySnapshots(owner.userId, trip.id, day1.id);
    expect(listedSnaps).toHaveLength(3);
    const snapIds = listedSnaps.map((s) => s.id);
    expect(snapIds).not.toContain(snap1.id);
    expect(snapIds).toContain(snap2.id);
    expect(snapIds).toContain(snap3.id);
    expect(snapIds).toContain(snap4.id);

    // After snapshots, add a new item AND link an expense + note + comment to it
    const postSnapItem = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "food",
      title: "快照後新增的嵐山懷石料理",
      startTime: "12:30",
      endTime: "14:00",
    });

    const createdExpense = await createExpense(owner.userId, trip.id, {
      title: "懷石料理訂金",
      category: "food",
      expenseDate: "2026-04-01",
      itineraryItemId: postSnapItem.id,
      paidByUserId: owner.userId,
      currency: "JPY",
      amountMinor: 12000,
      taxOrServiceMinor: 0,
      splitMode: "equal",
      splits: [{ userId: owner.userId }, { userId: editor.userId }],
    });

    const createdNote = await createItineraryNote(
      owner.userId,
      trip.id,
      postSnapItem.id,
      {
        visibility: "shared",
        content: "SECRET_POST_SNAP_NOTE 靠窗座位",
      },
    );

    const createdComment = await createItineraryComment(
      owner.userId,
      trip.id,
      postSnapItem.id,
      {
        content: "SECRET_COMMENT @Snapshot Editor 不可遲到",
        mentionedUserIds: [editor.userId],
      },
    );

    // Restore snap2 -> postSnapItem MUST NOT be deleted; it must move to Day 1 Plan B with expense/note/comment 100% intact
    const restoreResult = await restoreDaySnapshot(
      owner.userId,
      trip.id,
      day1.id,
      snap2.id,
    );
    expect(restoreResult.movedToPlanBItems).toEqual([
      { id: postSnapItem.id, title: "快照後新增的嵐山懷石料理" },
    ]);
    expect(restoreResult.restoredCount).toBe(1);

    const itineraryAfter = await getTripItinerary(owner.userId, trip.id);
    const movedItem = itineraryAfter.items.find(
      (i) => i.id === postSnapItem.id,
    );
    expect(movedItem).toBeDefined();
    expect(movedItem!.isPlanB).toBe(true);
    expect(movedItem!.tripDayId).toBe(day1.id);

    const originalRestored = itineraryAfter.items.find(
      (i) => i.id === itemOriginal.id,
    );
    expect(originalRestored?.isPlanB).toBe(false);

    const [expenseRow] = await db
      .select()
      .from(tripExpenses)
      .where(eq(tripExpenses.id, createdExpense.id));
    expect(expenseRow?.itineraryItemId).toBe(postSnapItem.id);

    const [noteRow] = await db
      .select()
      .from(itineraryNotes)
      .where(eq(itineraryNotes.id, createdNote.id));
    expect(noteRow?.itineraryItemId).toBe(postSnapItem.id);

    const [commentRow] = await db
      .select()
      .from(itineraryComments)
      .where(eq(itineraryComments.id, createdComment.id));
    expect(commentRow?.itineraryItemId).toBe(postSnapItem.id);

    // Task assignment + dueDate + readiness + invalid member guard
    await expect(
      createPackingItem(owner.userId, trip.id, {
        scope: "shared",
        isTodo: true,
        title: "非法負責人測試",
        assigneeUserId: outsider.userId,
        dueDate: "2026-03-30",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    await createPackingItem(owner.userId, trip.id, {
      scope: "shared",
      isTodo: true,
      title: "SECRET_TODO_ASSIGN_JR_PASS",
      assigneeUserId: editor.userId,
      dueDate: "2026-03-25",
    });

    const packingOverview = await getTripPackingList(owner.userId, trip.id);
    expect(packingOverview.readiness.totalTodos).toBe(1);
    expect(packingOverview.readiness.completedTodos).toBe(0);
    expect(packingOverview.items[0]!.dueDate).toBe("2026-03-25");

    // Also add a poll so we verify /share/[token] never leaks polls/comments/todo assignees
    await createTripPoll(owner.userId, trip.id, {
      question: "SECRET_POLL_QUESTION_茶道體驗",
      allowMultiple: false,
      options: [{ title: "選項甲" }, { title: "選項乙" }],
    });

    const { rawToken } = await createOrRotateTripPublicShare(
      owner.userId,
      trip.id,
    );
    const publicData = await getPublicSharedTripByToken(rawToken);
    const serialized = JSON.stringify(publicData);
    expect(serialized).not.toContain("SECRET_COMMENT");
    expect(serialized).not.toContain("SECRET_POLL_QUESTION_茶道體驗");
    expect(serialized).not.toContain("SECRET_TODO_ASSIGN_JR_PASS");
    expect(serialized).not.toContain("SECRET_POST_SNAP_NOTE");
  });
});
