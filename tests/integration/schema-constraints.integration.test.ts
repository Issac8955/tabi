import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import {
  itineraryItems,
  tripDays,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import {
  closeTestDb,
  ensureTestDbMigrated,
  truncateAllTables,
} from "../helpers/db";

async function seedUserAndTrip() {
  const db = getDb();
  const [createdUser] = await db
    .insert(user)
    .values({
      name: "測試旅人",
      email: `traveler-${createId()}@example.com`,
      emailVerified: false,
    })
    .returning();

  const [createdTrip] = await db
    .insert(trips)
    .values({
      title: "東京五日賞櫻",
      destination: "東京",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    })
    .returning();

  if (!createdUser || !createdTrip) {
    throw new Error("Failed to seed user and trip");
  }

  return { db, createdUser, createdTrip };
}

describe("Drizzle schema & PostgreSQL constraints (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  beforeEach(async () => {
    await truncateAllTables();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it("generates CUID2 text primary keys across auth and domain tables", async () => {
    const { db, createdUser, createdTrip } = await seedUserAndTrip();

    const [member] = await db
      .insert(tripMembers)
      .values({
        tripId: createdTrip.id,
        userId: createdUser.id,
        role: "owner",
      })
      .returning();

    const [day] = await db
      .insert(tripDays)
      .values({
        tripId: createdTrip.id,
        dayNumber: 1,
        title: "抵達東京",
      })
      .returning();

    const [item] = await db
      .insert(itineraryItems)
      .values({
        tripId: createdTrip.id,
        tripDayId: day!.id,
        status: "scheduled",
        category: "flight",
        title: "香港飛往成田",
      })
      .returning();

    for (const id of [
      createdUser.id,
      createdTrip.id,
      member!.id,
      day!.id,
      item!.id,
    ]) {
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThanOrEqual(20);
      expect(/^\d+$/.test(id)).toBe(false);
    }
  });

  it("enforces trips CHECK (end_date >= start_date)", async () => {
    const db = getDb();

    await expect(
      db.insert(trips).values({
        title: "無效日期旅程",
        destination: "大阪",
        startDate: "2026-05-10",
        endDate: "2026-05-09",
        timezone: "Asia/Tokyo",
      }),
    ).rejects.toThrow();

    const [sameDayTrip] = await db
      .insert(trips)
      .values({
        title: "一日快閃",
        destination: "澳門",
        startDate: "2026-05-10",
        endDate: "2026-05-10",
        timezone: "Asia/Macau",
      })
      .returning();

    expect(sameDayTrip?.id).toBeTruthy();
  });

  it("enforces trip_members unique (trip_id, user_id)", async () => {
    const { db, createdUser, createdTrip } = await seedUserAndTrip();

    await db.insert(tripMembers).values({
      tripId: createdTrip.id,
      userId: createdUser.id,
      role: "owner",
    });

    await expect(
      db.insert(tripMembers).values({
        tripId: createdTrip.id,
        userId: createdUser.id,
        role: "editor",
      }),
    ).rejects.toThrow();
  });

  it("enforces trip_days CHECK (day_number >= 1) and unique (trip_id, day_number)", async () => {
    const { db, createdTrip } = await seedUserAndTrip();

    await expect(
      db.insert(tripDays).values({
        tripId: createdTrip.id,
        dayNumber: 0,
        title: "Day 0",
      }),
    ).rejects.toThrow();

    await db.insert(tripDays).values({
      tripId: createdTrip.id,
      dayNumber: 1,
      title: "Day 1",
    });

    await expect(
      db.insert(tripDays).values({
        tripId: createdTrip.id,
        dayNumber: 1,
        title: "Duplicate Day 1",
      }),
    ).rejects.toThrow();
  });

  it("enforces itinerary_items status/trip_day_id consistency CHECK", async () => {
    const { db, createdTrip } = await seedUserAndTrip();

    const [day] = await db
      .insert(tripDays)
      .values({
        tripId: createdTrip.id,
        dayNumber: 1,
      })
      .returning();

    await expect(
      db.insert(itineraryItems).values({
        tripId: createdTrip.id,
        tripDayId: null,
        status: "scheduled",
        category: "food",
        title: "無歸屬日期卻標為已排程",
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(itineraryItems).values({
        tripId: createdTrip.id,
        tripDayId: day!.id,
        status: "wishlist",
        category: "food",
        title: "靈感清單卻綁定某天",
      }),
    ).rejects.toThrow();

    const [wishlistItem] = await db
      .insert(itineraryItems)
      .values({
        tripId: createdTrip.id,
        tripDayId: null,
        status: "wishlist",
        category: "attraction",
        title: "築地市場早餐",
      })
      .returning();

    expect(wishlistItem?.status).toBe("wishlist");
    expect(wishlistItem?.tripDayId).toBeNull();
  });

  it("protects itinerary_items with ON DELETE RESTRICT and supports transactional fallback to wishlist", async () => {
    const { db, createdTrip } = await seedUserAndTrip();

    const [day2] = await db
      .insert(tripDays)
      .values({
        tripId: createdTrip.id,
        dayNumber: 2,
        title: "鎌倉一日遊",
      })
      .returning();

    const [item] = await db
      .insert(itineraryItems)
      .values({
        tripId: createdTrip.id,
        tripDayId: day2!.id,
        status: "scheduled",
        category: "attraction",
        title: "江之電鎌倉高校前",
      })
      .returning();

    // Direct deletion of trip_days must fail because of ON DELETE RESTRICT
    await expect(
      db.delete(tripDays).where(eq(tripDays.id, day2!.id)),
    ).rejects.toThrow();

    // Moving affected items to wishlist first inside a transaction succeeds cleanly
    await db.transaction(async (tx) => {
      await tx
        .update(itineraryItems)
        .set({ tripDayId: null, status: "wishlist" })
        .where(eq(itineraryItems.tripDayId, day2!.id));

      await tx.delete(tripDays).where(eq(tripDays.id, day2!.id));
    });

    const [preserved] = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.id, item!.id));

    expect(preserved?.status).toBe("wishlist");
    expect(preserved?.tripDayId).toBeNull();
  });

  it("enforces http/https protocol CHECK on itinerary_items.map_url", async () => {
    const { db, createdTrip } = await seedUserAndTrip();

    await expect(
      db.insert(itineraryItems).values({
        tripId: createdTrip.id,
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "惡意連結",
        mapUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(itineraryItems).values({
        tripId: createdTrip.id,
        tripDayId: null,
        status: "wishlist",
        category: "other",
        title: "Data URI",
        mapUrl: "data:text/html,<script>alert(1)</script>",
      }),
    ).rejects.toThrow();

    const [validItem] = await db
      .insert(itineraryItems)
      .values({
        tripId: createdTrip.id,
        tripDayId: null,
        status: "wishlist",
        category: "attraction",
        title: "東京鐵塔",
        mapUrl: "https://maps.google.com/?q=Tokyo+Tower",
      })
      .returning();

    expect(validItem?.mapUrl).toBe("https://maps.google.com/?q=Tokyo+Tower");
  });
});
