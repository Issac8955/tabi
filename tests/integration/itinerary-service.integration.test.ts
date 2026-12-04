import { createId } from "@paralleldrive/cuid2";
import { asc, eq, inArray } from "drizzle-orm";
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
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { AppError } from "@/services/errors";
import {
  createItineraryItem,
  deleteItineraryItem,
  getTripItinerary,
  reorderItineraryItem,
  updateItineraryItem,
  updateTripDay,
} from "@/services/itinerary";
import { createTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("itinerary service & transactional invariants (integration)", () => {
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
        email: `itin-svc-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to seed test user");
    }
    createdUserIds.push(created.id);
    return created;
  }

  async function seedTrip(ownerId: string, title = "東京四日遊") {
    const { trip, days } = await createTrip(ownerId, {
      title,
      destination: "東京",
      startDate: "2026-04-01",
      endDate: "2026-04-04",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);
    return { trip, days };
  }

  it("creates scheduled & wishlist items chronologically, updates day header, moves items across containers, reorders ▲/▼, and compacts sortOrder on delete", async () => {
    const owner = await seedUser("擁有者");
    const { trip, days } = await seedTrip(owner.id);

    const updatedDay = await updateTripDay(owner.id, trip.id, days[0]!.id, {
      title: "抵達淺草",
      notes: "先放行李再去晴空塔",
    });
    expect(updatedDay.title).toBe("抵達淺草");
    expect(updatedDay.notes).toBe("先放行李再去晴空塔");

    // Create 14:00 first, then 09:00 -> 09:00 should insert at sortOrder 0
    const afternoon = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "晴空塔展望",
      startTime: "14:00",
      endTime: "16:00",
      localAddress: "東京都墨田区押上1-1-2",
    });
    const morning = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "築地早餐",
      startTime: "09:00",
      endTime: "10:30",
    });
    const evening = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "shopping",
      title: "銀座逛街",
      startTime: "18:00",
    });

    expect(morning.sortOrder).toBe(0);
    expect(evening.sortOrder).toBe(2);

    // Reorder afternoon up -> swaps with morning
    const reorderedUp = await reorderItineraryItem(owner.id, trip.id, {
      itemId: afternoon.id,
      direction: "up",
    });
    expect(
      reorderedUp
        .filter((item) => item.tripDayId === days[0]!.id)
        .map((item) => [item.id, item.sortOrder]),
    ).toEqual([
      [afternoon.id, 0],
      [morning.id, 1],
      [evening.id, 2],
    ]);

    // Boundary move down on last item is a safe no-op
    const boundary = await reorderItineraryItem(owner.id, trip.id, {
      itemId: evening.id,
      direction: "down",
    });
    expect(boundary.find((i) => i.id === evening.id)?.sortOrder).toBe(2);

    // Move morning item to wishlist -> Day 1 compacts to [afternoon: 0, evening: 1]
    const movedToWishlist = await updateItineraryItem(
      owner.id,
      trip.id,
      morning.id,
      {
        tripDayId: null,
        status: "wishlist",
        category: "food",
        title: "築地早餐（改天再去）",
      },
    );
    expect(movedToWishlist.status).toBe("wishlist");
    expect(movedToWishlist.tripDayId).toBeNull();

    const afterMove = await getTripItinerary(owner.id, trip.id);
    const day1AfterMove = afterMove.items.filter(
      (i) => i.tripDayId === days[0]!.id,
    );
    expect(day1AfterMove.map((i) => [i.id, i.sortOrder])).toEqual([
      [afternoon.id, 0],
      [evening.id, 1],
    ]);

    // Delete afternoon -> evening compacts to sortOrder 0
    await deleteItineraryItem(owner.id, trip.id, afternoon.id);
    const afterDelete = await getTripItinerary(owner.id, trip.id);
    const day1AfterDelete = afterDelete.items.filter(
      (i) => i.tripDayId === days[0]!.id,
    );
    expect(day1AfterDelete.map((i) => [i.id, i.sortOrder])).toEqual([
      [evening.id, 0],
    ]);
  });

  it("enforces cross-trip IDOR protection (404) and RBAC (404 non-member, 403 viewer)", async () => {
    const db = getDb();
    const owner = await seedUser("擁有者");
    const editor = await seedUser("編輯者");
    const viewer = await seedUser("檢視者");
    const outsider = await seedUser("非成員");

    const { trip: tripA, days: daysA } = await seedTrip(owner.id, "旅程 A");
    const { trip: tripB, days: daysB } = await seedTrip(owner.id, "旅程 B");

    await db.insert(tripMembers).values([
      { tripId: tripA.id, userId: editor.id, role: "editor" },
      { tripId: tripA.id, userId: viewer.id, role: "viewer" },
    ]);

    const itemB = await createItineraryItem(owner.id, tripB.id, {
      tripDayId: daysB[0]!.id,
      status: "scheduled",
      category: "other",
      title: "旅程 B 專屬項目",
    });

    // Cross-trip attacks from tripA (even as owner of both trips) -> NOT_FOUND
    await expect(
      createItineraryItem(owner.id, tripA.id, {
        tripDayId: daysB[0]!.id,
        status: "scheduled",
        category: "food",
        title: "跨旅程塞入",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      updateTripDay(owner.id, tripA.id, daysB[0]!.id, {
        title: "跨旅程改天數標題",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      updateItineraryItem(owner.id, tripA.id, itemB.id, {
        tripDayId: daysA[0]!.id,
        status: "scheduled",
        category: "other",
        title: "跨旅程偷改",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      reorderItineraryItem(owner.id, tripA.id, {
        itemId: itemB.id,
        direction: "up",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      deleteItineraryItem(owner.id, tripA.id, itemB.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Outsider -> NOT_FOUND
    await expect(getTripItinerary(outsider.id, tripA.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Viewer -> read succeeds, writes return FORBIDDEN
    const viewerData = await getTripItinerary(viewer.id, tripA.id);
    expect(viewerData.role).toBe("viewer");

    await expect(
      createItineraryItem(viewer.id, tripA.id, {
        tripDayId: daysA[0]!.id,
        status: "scheduled",
        category: "food",
        title: "檢視者不可寫",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    await expect(
      updateTripDay(viewer.id, tripA.id, daysA[0]!.id, {
        title: "檢視者不可改",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Editor can write
    const editorItem = await createItineraryItem(editor.id, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "transit",
      title: "編輯者新增車次",
    });
    expect(editorItem.tripId).toBe(tripA.id);
  });

  it("rolls back multi-table writes (item insert, sibling sortOrder shift, trip updatedAt) when transaction fails", async () => {
    const db = getDb();
    const owner = await seedUser("回滾測試");
    const { trip, days } = await seedTrip(owner.id, "回滾旅程");

    const existing = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "既有午後行程",
      startTime: "15:00",
    });

    const [tripBefore] = await db
      .select({ updatedAt: trips.updatedAt })
      .from(trips)
      .where(eq(trips.id, trip.id));

    const originalTransaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: Parameters<typeof db.transaction>[0],
    ) => {
      return originalTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated failure after multi-table writes");
      });
    }) as typeof db.transaction);

    const orphanTitle = `ShouldRollback-${createId()}`;

    await expect(
      createItineraryItem(owner.id, trip.id, {
        tripDayId: days[0]!.id,
        status: "scheduled",
        category: "food",
        title: orphanTitle,
        startTime: "08:00",
      }),
    ).rejects.toThrow(/Simulated failure/);

    const itemsAfter = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, trip.id))
      .orderBy(asc(itineraryItems.sortOrder));

    expect(itemsAfter).toHaveLength(1);
    expect(itemsAfter[0]?.id).toBe(existing.id);
    expect(itemsAfter[0]?.sortOrder).toBe(0);

    const [tripAfter] = await db
      .select({ updatedAt: trips.updatedAt })
      .from(trips)
      .where(eq(trips.id, trip.id));

    expect(tripAfter?.updatedAt.getTime()).toBe(
      tripBefore?.updatedAt.getTime(),
    );
  });
});
