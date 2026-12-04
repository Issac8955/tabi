import { createId } from "@paralleldrive/cuid2";
import { asc, eq, inArray } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { getDb } from "@/db";
import {
  itineraryItems,
  tripDays,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { AppError } from "@/services/errors";
import {
  createTrip,
  deleteTrip,
  getTripWithDays,
  listUserTrips,
  updateTrip,
} from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("trips service & transactional invariants (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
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
        email: `trip-svc-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to seed test user");
    }
    createdUserIds.push(created.id);
    return created;
  }

  it("atomically creates trip, owner membership, and ordered trip_days", async () => {
    const owner = await seedUser("行程建立者");

    const { trip, days } = await createTrip(owner.id, {
      title: "東京五日賞櫻",
      destination: "東京",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    expect(trip.title).toBe("東京五日賞櫻");
    expect(trip.baseCurrency).toBe("JPY");
    expect(days.map((d) => d.dayNumber)).toEqual([1, 2, 3, 4, 5]);

    const db = getDb();
    const members = await db
      .select()
      .from(tripMembers)
      .where(eq(tripMembers.tripId, trip.id));
    expect(members).toHaveLength(1);
    expect(members[0]?.userId).toBe(owner.id);
    expect(members[0]?.role).toBe("owner");

    const listed = await listUserTrips(owner.id);
    expect(listed.some((entry) => entry.id === trip.id && entry.dayCount === 5)).toBe(true);
  });

  it("rolls back the entire transaction without leaving orphan trips or days when member insert fails", async () => {
    const db = getDb();
    const nonExistentUserId = createId();
    const uniqueTitle = `RollbackCheck-${createId()}`;

    await expect(
      createTrip(nonExistentUserId, {
        title: uniqueTitle,
        destination: "札幌",
        startDate: "2026-07-01",
        endDate: "2026-07-03",
        timezone: "Asia/Tokyo",
        baseCurrency: "HKD",
      }),
    ).rejects.toThrow();

    const orphanTrips = await db
      .select()
      .from(trips)
      .where(eq(trips.title, uniqueTitle));
    expect(orphanTrips).toHaveLength(0);
  });

  it("extends days and shifts dates while preserving existing trip_days IDs and metadata", async () => {
    const db = getDb();
    const owner = await seedUser();

    const { trip, days: initialDays } = await createTrip(owner.id, {
      title: "台北三日小旅行",
      destination: "台北",
      startDate: "2026-06-01",
      endDate: "2026-06-03",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });
    createdTripIds.push(trip.id);

    await db
      .update(tripDays)
      .set({ title: "抵達台北與夜市" })
      .where(eq(tripDays.id, initialDays[0]!.id));

    // Shift dates with same 3-day duration
    const shifted = await updateTrip(owner.id, trip.id, {
      title: "台北三日小旅行",
      destination: "台北",
      startDate: "2026-06-10",
      endDate: "2026-06-12",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });

    expect(shifted.movedToWishlistCount).toBe(0);
    expect(shifted.days.map((d) => d.id)).toEqual(initialDays.map((d) => d.id));
    expect(shifted.days[0]?.title).toBe("抵達台北與夜市");

    // Extend from 3 days to 5 days
    const extended = await updateTrip(owner.id, trip.id, {
      title: "台北五日慢遊",
      destination: "台北",
      startDate: "2026-06-10",
      endDate: "2026-06-14",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });

    expect(extended.movedToWishlistCount).toBe(0);
    expect(extended.days.map((d) => d.dayNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(extended.days.slice(0, 3).map((d) => d.id)).toEqual(
      initialDays.map((d) => d.id),
    );
    expect(extended.days[0]?.title).toBe("抵達台北與夜市");
  });

  it("safely moves itinerary items on removed days to wishlist when shrinking trip days", async () => {
    const db = getDb();
    const owner = await seedUser();

    const { trip, days } = await createTrip(owner.id, {
      title: "大阪京都四日遊",
      destination: "大阪",
      startDate: "2026-09-01",
      endDate: "2026-09-04",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const [day2Item, day4Item] = await db
      .insert(itineraryItems)
      .values([
        {
          tripId: trip.id,
          tripDayId: days[1]!.id,
          status: "scheduled",
          category: "food",
          title: "黑門市場午餐",
        },
        {
          tripId: trip.id,
          tripDayId: days[3]!.id,
          status: "scheduled",
          category: "attraction",
          title: "清水寺參拜",
        },
      ])
      .returning();

    const shrunk = await updateTrip(owner.id, trip.id, {
      title: "大阪兩日快閃",
      destination: "大阪",
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    expect(shrunk.movedToWishlistCount).toBe(1);
    expect(shrunk.days.map((d) => d.dayNumber)).toEqual([1, 2]);

    const itemsAfter = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, trip.id))
      .orderBy(asc(itineraryItems.title));

    expect(itemsAfter).toHaveLength(2);

    const preservedDay2 = itemsAfter.find((item) => item.id === day2Item!.id);
    const movedDay4 = itemsAfter.find((item) => item.id === day4Item!.id);

    expect(preservedDay2?.status).toBe("scheduled");
    expect(preservedDay2?.tripDayId).toBe(days[1]!.id);

    expect(movedDay4?.status).toBe("wishlist");
    expect(movedDay4?.tripDayId).toBeNull();
  });

  it("enforces RBAC (404 non-member, 403 viewer/editor) and supports owner hard delete with items", async () => {
    const db = getDb();
    const owner = await seedUser("擁有者");
    const editor = await seedUser("編輯者");
    const viewer = await seedUser("檢視者");
    const outsider = await seedUser("非成員");

    const { trip, days } = await createTrip(owner.id, {
      title: "曼谷週末遊",
      destination: "曼谷",
      startDate: "2026-10-01",
      endDate: "2026-10-03",
      timezone: "Asia/Bangkok",
      baseCurrency: "THB",
    });
    createdTripIds.push(trip.id);

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    await db.insert(itineraryItems).values({
      tripId: trip.id,
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "flight",
      title: "飛抵曼谷素萬那普",
    });

    // Outsider receives NOT_FOUND across all operations
    await expect(getTripWithDays(outsider.id, trip.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);
    await expect(
      updateTrip(outsider.id, trip.id, {
        title: "越權修改",
        destination: "曼谷",
        startDate: "2026-10-01",
        endDate: "2026-10-03",
        timezone: "Asia/Bangkok",
        baseCurrency: "THB",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
    await expect(deleteTrip(outsider.id, trip.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Viewer can read, cannot update or delete (FORBIDDEN)
    const viewerRead = await getTripWithDays(viewer.id, trip.id);
    expect(viewerRead.role).toBe("viewer");

    await expect(
      updateTrip(viewer.id, trip.id, {
        title: "檢視者嘗試修改",
        destination: "曼谷",
        startDate: "2026-10-01",
        endDate: "2026-10-03",
        timezone: "Asia/Bangkok",
        baseCurrency: "THB",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    await expect(deleteTrip(viewer.id, trip.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<AppError>);

    // Editor can update, cannot delete (FORBIDDEN)
    const editorUpdated = await updateTrip(editor.id, trip.id, {
      title: "曼谷美食三日",
      destination: "曼谷",
      startDate: "2026-10-01",
      endDate: "2026-10-03",
      timezone: "Asia/Bangkok",
      baseCurrency: "THB",
    });
    expect(editorUpdated.trip.title).toBe("曼谷美食三日");

    await expect(deleteTrip(editor.id, trip.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<AppError>);

    // Owner confirmation mismatch throws VALIDATION_ERROR
    await expect(
      deleteTrip(owner.id, trip.id, { confirmTitle: "打錯名稱" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Owner hard delete removes trip + items cleanly despite ON DELETE restrict
    const deleted = await deleteTrip(owner.id, trip.id, {
      confirmTitle: "曼谷美食三日",
    });
    expect(deleted.deletedTripId).toBe(trip.id);

    await expect(getTripWithDays(owner.id, trip.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);
  });
});
