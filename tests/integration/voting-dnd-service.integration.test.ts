import { createId } from "@paralleldrive/cuid2";
import { eq, inArray } from "drizzle-orm";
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
  itineraryItemVotes,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { AppError } from "@/services/errors";
import {
  createItineraryItem,
  getTripItinerary,
  moveAndReorderItineraryItem,
  toggleWishlistVote,
} from "@/services/itinerary";
import { createTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("wishlist voting & drag-and-drop service invariants (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const db = getDb();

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

  async function seedUser(name = "測試旅人") {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        name,
        email: `vote-dnd-svc-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to seed test user");
    }
    createdUserIds.push(created.id);
    return created;
  }

  async function seedTrip(ownerId: string, title = "東京美食與路線") {
    const { trip, days } = await createTrip(ownerId, {
      title,
      destination: "東京",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);
    return { trip, days };
  }

  it("allows owner, editor, and viewer to toggle wishlist votes, computes voteCount/hasVoted per user, and rejects scheduled/cross-trip voting", async () => {
    const db = getDb();
    const owner = await seedUser("主辦人");
    const editor = await seedUser("編輯者");
    const viewer = await seedUser("檢視者");
    const outsider = await seedUser("非成員");

    const { trip: tripA, days: daysA } = await seedTrip(owner.id, "旅程 A");
    const { trip: tripB } = await seedTrip(owner.id, "旅程 B");

    await db.insert(tripMembers).values([
      { tripId: tripA.id, userId: editor.id, role: "editor" },
      { tripId: tripA.id, userId: viewer.id, role: "viewer" },
    ]);

    const wishItem = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "銀座壽司候補",
    });

    const scheduledItem = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "flight",
      title: "羽田抵達",
    });

    const tripBWish = await createItineraryItem(owner.id, tripB.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "旅程 B 靈感",
    });

    // Owner, Editor, Viewer all vote -> voteCount = 3
    expect(await toggleWishlistVote(owner.id, tripA.id, wishItem.id)).toEqual({
      itemId: wishItem.id,
      voted: true,
      voteCount: 1,
    });
    expect(await toggleWishlistVote(editor.id, tripA.id, wishItem.id)).toEqual({
      itemId: wishItem.id,
      voted: true,
      voteCount: 2,
    });
    expect(await toggleWishlistVote(viewer.id, tripA.id, wishItem.id)).toEqual({
      itemId: wishItem.id,
      voted: true,
      voteCount: 3,
    });

    // Viewer toggles off -> voteCount = 2
    expect(await toggleWishlistVote(viewer.id, tripA.id, wishItem.id)).toEqual({
      itemId: wishItem.id,
      voted: false,
      voteCount: 2,
    });

    const viewerItinerary = await getTripItinerary(viewer.id, tripA.id);
    const viewerWish = viewerItinerary.items.find((i) => i.id === wishItem.id);
    expect(viewerWish?.voteCount).toBe(2);
    expect(viewerWish?.hasVoted).toBe(false);

    const ownerItinerary = await getTripItinerary(owner.id, tripA.id);
    const ownerWish = ownerItinerary.items.find((i) => i.id === wishItem.id);
    expect(ownerWish?.voteCount).toBe(2);
    expect(ownerWish?.hasVoted).toBe(true);

    // Voting on a scheduled item -> VALIDATION_ERROR
    await expect(
      toggleWishlistVote(owner.id, tripA.id, scheduledItem.id),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Non-member or cross-trip itemId -> NOT_FOUND
    await expect(
      toggleWishlistVote(outsider.id, tripA.id, wishItem.id),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    await expect(
      toggleWishlistVote(owner.id, tripA.id, tripBWish.id),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);
  });

  it("supports same-day DnD reorder, cross-day move, and wishlist<->day move while preserving votes and enforcing RBAC/anti-IDOR", async () => {
    const db = getDb();
    const owner = await seedUser("主辦人");
    const editor = await seedUser("編輯者");
    const viewer = await seedUser("檢視者");

    const { trip: tripA, days: daysA } = await seedTrip(owner.id, "東京之旅");
    const { days: daysB } = await seedTrip(owner.id, "京都之旅");

    await db.insert(tripMembers).values([
      { tripId: tripA.id, userId: editor.id, role: "editor" },
      { tripId: tripA.id, userId: viewer.id, role: "viewer" },
    ]);

    const d1a = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "Day1-A",
      startTime: "09:00",
    });
    const d1b = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "food",
      title: "Day1-B",
      startTime: "12:00",
    });
    const d1c = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "shopping",
      title: "Day1-C",
      startTime: "16:00",
    });
    const d2a = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: daysA[1]!.id,
      status: "scheduled",
      category: "attraction",
      title: "Day2-A",
      startTime: "10:00",
    });
    const wish = await createItineraryItem(owner.id, tripA.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "靈感拉麵",
    });

    await toggleWishlistVote(viewer.id, tripA.id, wish.id);

    // 1. Same-day reorder: move d1a (index 0) -> index 2
    await moveAndReorderItineraryItem(editor.id, tripA.id, {
      itemId: d1a.id,
      targetTripDayId: daysA[0]!.id,
      targetIndex: 2,
    });

    let snapshot = await getTripItinerary(owner.id, tripA.id);
    expect(
      snapshot.items
        .filter((i) => i.tripDayId === daysA[0]!.id)
        .map((i) => [i.id, i.sortOrder]),
    ).toEqual([
      [d1b.id, 0],
      [d1c.id, 1],
      [d1a.id, 2],
    ]);

    // 2. Cross-day move: move d1c from Day 1 -> Day 2 at index 0
    await moveAndReorderItineraryItem(editor.id, tripA.id, {
      itemId: d1c.id,
      targetTripDayId: daysA[1]!.id,
      targetIndex: 0,
    });

    snapshot = await getTripItinerary(owner.id, tripA.id);
    expect(
      snapshot.items
        .filter((i) => i.tripDayId === daysA[0]!.id)
        .map((i) => [i.id, i.sortOrder]),
    ).toEqual([
      [d1b.id, 0],
      [d1a.id, 1],
    ]);
    expect(
      snapshot.items
        .filter((i) => i.tripDayId === daysA[1]!.id)
        .map((i) => [i.id, i.sortOrder]),
    ).toEqual([
      [d1c.id, 0],
      [d2a.id, 1],
    ]);

    // 3. Move wishlist -> Day 2 (index 1) and back to wishlist, preserving voteCount
    await moveAndReorderItineraryItem(owner.id, tripA.id, {
      itemId: wish.id,
      targetTripDayId: daysA[1]!.id,
      targetIndex: 1,
    });
    snapshot = await getTripItinerary(viewer.id, tripA.id);
    expect(
      snapshot.items
        .filter((i) => i.tripDayId === daysA[1]!.id)
        .map((i) => [i.id, i.sortOrder]),
    ).toEqual([
      [d1c.id, 0],
      [wish.id, 1],
      [d2a.id, 2],
    ]);

    await moveAndReorderItineraryItem(owner.id, tripA.id, {
      itemId: wish.id,
      targetTripDayId: null,
      targetIndex: 0,
    });
    snapshot = await getTripItinerary(viewer.id, tripA.id);
    const restoredWish = snapshot.items.find((i) => i.id === wish.id);
    expect(restoredWish?.status).toBe("wishlist");
    expect(restoredWish?.voteCount).toBe(1);
    expect(restoredWish?.hasVoted).toBe(true);

    // 4. Viewer cannot drag-reorder -> FORBIDDEN
    await expect(
      moveAndReorderItineraryItem(viewer.id, tripA.id, {
        itemId: d1b.id,
        targetTripDayId: daysA[0]!.id,
        targetIndex: 1,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // 5. Cross-trip targetTripDayId -> NOT_FOUND
    await expect(
      moveAndReorderItineraryItem(owner.id, tripA.id, {
        itemId: d1b.id,
        targetTripDayId: daysB[0]!.id,
        targetIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  });

  it("rolls back both drag-move and vote transactions cleanly on failure without orphan changes", async () => {
    const db = getDb();
    const owner = await seedUser("回滾測試者");
    const { trip, days } = await seedTrip(owner.id, "交易回滾旅程");

    const day1Item = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "Day1 項目",
    });

    const wishItem = await createItineraryItem(owner.id, trip.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "靈感項目",
    });

    const [tripBefore] = await db
      .select({ updatedAt: trips.updatedAt })
      .from(trips)
      .where(eq(trips.id, trip.id));

    const originalTransaction = db.transaction.bind(db);

    // Rollback cross-day move
    vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: Parameters<typeof db.transaction>[0],
    ) => {
      return originalTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated move rollback");
      });
    }) as typeof db.transaction);

    await expect(
      moveAndReorderItineraryItem(owner.id, trip.id, {
        itemId: day1Item.id,
        targetTripDayId: days[1]!.id,
        targetIndex: 0,
      }),
    ).rejects.toThrow(/Simulated move rollback/);

    const [itemAfterMoveFail] = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.id, day1Item.id));
    expect(itemAfterMoveFail?.tripDayId).toBe(days[0]!.id);
    expect(itemAfterMoveFail?.sortOrder).toBe(0);

    // Rollback vote insert
    vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: Parameters<typeof db.transaction>[0],
    ) => {
      return originalTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated vote rollback");
      });
    }) as typeof db.transaction);

    await expect(
      toggleWishlistVote(owner.id, trip.id, wishItem.id),
    ).rejects.toThrow(/Simulated vote rollback/);

    const orphanVotes = await db
      .select()
      .from(itineraryItemVotes)
      .where(eq(itineraryItemVotes.itemId, wishItem.id));
    expect(orphanVotes).toHaveLength(0);

    const [tripAfter] = await db
      .select({ updatedAt: trips.updatedAt })
      .from(trips)
      .where(eq(trips.id, trip.id));
    expect(tripAfter?.updatedAt.getTime()).toBe(
      tripBefore?.updatedAt.getTime(),
    );
  });
});
