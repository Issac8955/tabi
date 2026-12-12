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
  tripMembers,
  tripPublicShares,
  trips,
  user,
} from "@/db/schema";
import { hashInviteToken } from "@/lib/invite-token";
import { AppError } from "@/services/errors";
import { createExpense } from "@/services/expenses";
import {
  createItineraryItem,
  getTripItinerary,
  updateTripDay,
} from "@/services/itinerary";
import { createPackingItem } from "@/services/packing";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
  getTripPublicShareStatus,
  revokeTripPublicShare,
} from "@/services/public-share";
import { createTicket } from "@/services/tickets";
import { createTrip, updateTripEmergencyAndLinks } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("Public Share & Template Clone service invariants (integration)", () => {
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

  async function createTestUser(name: string, emailPrefix = "share-svc") {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        id: createId(),
        name,
        email: `${emailPrefix}-${createId()}@example.com`,
        emailVerified: true,
      })
      .returning();
    createdUserIds.push(created!.id);
    return created!;
  }

  it("hashes share tokens, rotates/revokes atomically, enforces minimal public disclosure, and clones cleanly", async () => {
    const owner = await createTestUser("Share Owner", "secret-owner");
    const editor = await createTestUser("Share Editor", "secret-editor");
    const viewer = await createTestUser("Share Viewer", "secret-viewer");
    const cloner = await createTestUser("Template Cloner", "cloner");

    const { trip, days } = await createTrip(owner.id, {
      title: "東京深度範本",
      destination: "東京",
      startDate: "2026-05-01",
      endDate: "2026-05-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    await updateTripDay(owner.id, trip.id, days[0]!.id, {
      title: "淺草下町散步",
      notes: "PRIVATE_DAY_NOTE_DO_NOT_LEAK",
    });

    const scheduledItem = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "淺草寺雷門",
      startTime: "09:30",
      endTime: "11:00",
      locationName: "淺草寺",
      localAddress: "東京都台東区浅草2-3-1",
      mapUrl: "https://maps.google.com/?q=Senso-ji",
      lat: 35.714765,
      lng: 139.796655,
      notes: "PRIVATE_ITEM_NOTE_DO_NOT_LEAK",
    });

    // Private/unrelated domain data that MUST NEVER appear in public DTO
    await createItineraryItem(owner.id, trip.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "SECRET_WISHLIST_ITEM",
    });

    await createExpense(owner.id, trip.id, {
      title: "SECRET_EXPENSE_TITLE",
      category: "food",
      expenseDate: "2026-05-01",
      itineraryItemId: scheduledItem.id,
      paidByUserId: owner.id,
      currency: "JPY",
      amountMinor: 3500,
      splitMode: "equal",
      splits: [{ userId: owner.id }, { userId: editor.id }],
    });

    await createTicket(owner.id, trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "SECRET_TICKET_TITLE",
      bookingReference: "SECRET_PNR_999",
    });

    await createTicket(owner.id, trip.id, {
      ticketType: "flight",
      visibility: "shared",
      title: "PUBLIC_SHARED_FLIGHT",
      bookingReference: "PUB888",
      barcodeFormat: "code128",
      structuredMeta: {
        terminal: "T2",
        gate: "B12",
        seatNumber: "18C",
      },
      notes: "PRIVATE_TICKET_NOTE_DO_NOT_LEAK",
    });

    await createPackingItem(owner.id, trip.id, {
      scope: "personal",
      category: "documents",
      title: "SECRET_PERSONAL_PASSPORT",
      quantity: 1,
    });

    await updateTripEmergencyAndLinks(owner.id, trip.id, {
      emergencyInfo: {
        insurancePolicyNumber: "POL-2026",
        localPolicePhone: "110",
      },
      quickLinks: [
        {
          id: "vjw",
          title: "Visit Japan Web",
          url: "https://vjw-lp.digital.go.jp/",
        },
      ],
    });

    // 1. Owner enables public share -> raw token hashed via SHA-256
    const createdShare = await createOrRotateTripPublicShare(owner.id, trip.id);
    expect(createdShare.sharePath).toBe(`/share/${createdShare.rawToken}`);

    const [storedRow] = await db
      .select()
      .from(tripPublicShares)
      .where(eq(tripPublicShares.tripId, trip.id));
    expect(storedRow).toBeDefined();
    expect(storedRow!.tokenHash).toBe(hashInviteToken(createdShare.rawToken));
    expect(storedRow!.tokenHash).not.toBe(createdShare.rawToken);

    const status = await getTripPublicShareStatus(owner.id, trip.id);
    expect(status.activeShare?.id).toBe(createdShare.share.id);
    expect(status.activeShare?.cloneCount).toBe(0);

    // 2. Strict minimal data disclosure verification
    const publicTrip = await getPublicSharedTripByToken(createdShare.rawToken);
    expect(publicTrip.trip).toEqual({
      title: "東京深度範本",
      destination: "東京",
      dayCount: 2,
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
      centerLat: null,
      centerLng: null,
      archivedAt: null,
      emergencyInfo: {
        insurancePolicyNumber: "POL-2026",
        localPolicePhone: "110",
      },
      quickLinks: [
        {
          id: "vjw",
          title: "Visit Japan Web",
          url: "https://vjw-lp.digital.go.jp/",
          note: null,
        },
      ],
    });
    expect(publicTrip.sharedTickets).toHaveLength(1);
    expect(publicTrip.sharedTickets[0]?.title).toBe("PUBLIC_SHARED_FLIGHT");
    expect(publicTrip.sharedTickets[0]?.barcodeFormat).toBe("code128");
    expect(publicTrip.sharedTickets[0]?.structuredMeta?.terminal).toBe("T2");
    expect(publicTrip.days).toEqual([
      { dayNumber: 1, title: "淺草下町散步" },
      { dayNumber: 2, title: null },
    ]);
    expect(publicTrip.pins).toEqual([]);
    expect(publicTrip.items).toHaveLength(1);
    expect(publicTrip.items[0]).toEqual({
      dayNumber: 1,
      spanEndDayNumber: null,
      bookingStatus: "unbooked",
      isPlanB: false,
      category: "attraction",
      title: "淺草寺雷門",
      startTime: "09:30",
      endTime: "11:00",
      locationName: "淺草寺",
      address: null,
      localName: null,
      localAddress: "東京都台東区浅草2-3-1",
      localPhone: null,
      mapUrl: "https://maps.google.com/?q=Senso-ji",
      lat: 35.714765,
      lng: 139.796655,
      transitMeta: null,
      sortOrder: 0,
    });

    const serialized = JSON.stringify(publicTrip);
    expect(serialized).not.toContain(owner.email);
    expect(serialized).not.toContain(editor.email);
    expect(serialized).not.toContain(trip.id);
    expect(serialized).not.toContain(scheduledItem.id);
    expect(serialized).not.toContain(days[0]!.id);
    expect(serialized).not.toContain("2026-05-01");
    expect(serialized).not.toContain("PRIVATE_DAY_NOTE_DO_NOT_LEAK");
    expect(serialized).not.toContain("PRIVATE_ITEM_NOTE_DO_NOT_LEAK");
    expect(serialized).not.toContain("PRIVATE_TICKET_NOTE_DO_NOT_LEAK");
    expect(serialized).not.toContain("SECRET_WISHLIST_ITEM");
    expect(serialized).not.toContain("SECRET_EXPENSE_TITLE");
    expect(serialized).not.toContain("SECRET_TICKET_TITLE");
    expect(serialized).not.toContain("SECRET_PNR_999");
    expect(serialized).not.toContain("SECRET_PERSONAL_PASSPORT");

    // 3. One-click clone with new startDate
    const cloned = await clonePublicSharedTrip(cloner.id, createdShare.rawToken, {
      startDate: "2026-11-10",
    });
    createdTripIds.push(cloned.trip.id);

    expect(cloned.trip.id).not.toBe(trip.id);
    expect(cloned.trip.title).toBe("東京深度範本（複製）");
    expect(cloned.trip.startDate).toBe("2026-11-10");
    expect(cloned.trip.endDate).toBe("2026-11-11");

    const clonedItinerary = await getTripItinerary(cloner.id, cloned.trip.id);
    expect(clonedItinerary.role).toBe("owner");
    expect(clonedItinerary.days).toHaveLength(2);
    expect(clonedItinerary.days[0]?.title).toBe("淺草下町散步");
    expect(clonedItinerary.days[0]?.notes).toBeNull();
    expect(clonedItinerary.items).toHaveLength(1);
    expect(clonedItinerary.items[0]?.title).toBe("淺草寺雷門");
    expect(clonedItinerary.items[0]?.notes).toBeNull();
    expect(clonedItinerary.items[0]?.lat).toBeCloseTo(35.714765, 6);

    const statusAfterClone = await getTripPublicShareStatus(owner.id, trip.id);
    expect(statusAfterClone.activeShare?.cloneCount).toBe(1);

    // 4. Rotate link invalidates previous token atomically
    const rotated = await createOrRotateTripPublicShare(owner.id, trip.id);
    expect(rotated.rawToken).not.toBe(createdShare.rawToken);

    await expect(
      getPublicSharedTripByToken(createdShare.rawToken),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    const publicFromRotated = await getPublicSharedTripByToken(rotated.rawToken);
    expect(publicFromRotated.trip.title).toBe("東京深度範本");

    // 5. Revoke link disables public view and cloning
    await revokeTripPublicShare(owner.id, trip.id);
    await expect(
      getPublicSharedTripByToken(rotated.rawToken),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      clonePublicSharedTrip(cloner.id, rotated.rawToken, {
        startDate: "2026-12-01",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  });

  it("enforces owner-only management RBAC (403 editor/viewer, 404 outsider)", async () => {
    const owner = await createTestUser("Owner");
    const editor = await createTestUser("Editor");
    const viewer = await createTestUser("Viewer");
    const outsider = await createTestUser("Outsider");

    const { trip } = await createTrip(owner.id, {
      title: "權限檢查旅程",
      destination: "大阪",
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    for (const nonOwner of [editor, viewer]) {
      await expect(
        getTripPublicShareStatus(nonOwner.id, trip.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

      await expect(
        createOrRotateTripPublicShare(nonOwner.id, trip.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

      await expect(
        revokeTripPublicShare(nonOwner.id, trip.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
    }

    await expect(
      getTripPublicShareStatus(outsider.id, trip.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      getPublicSharedTripByToken("bad-token-format"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  });

  it("rolls back cloned trip and cloneCount cleanly when transaction fails", async () => {
    const owner = await createTestUser("Rollback Owner");
    const cloner = await createTestUser("Rollback Cloner");

    const { trip, days } = await createTrip(owner.id, {
      title: "Rollback 分享旅程",
      destination: "京都",
      startDate: "2026-07-01",
      endDate: "2026-07-01",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "清水寺",
    });

    const share = await createOrRotateTripPublicShare(owner.id, trip.id);

    const db = getDb();
    const realTransaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementation(async (callback) => {
      return realTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated post-clone failure");
      });
    });

    await expect(
      clonePublicSharedTrip(cloner.id, share.rawToken, {
        startDate: "2026-10-01",
      }),
    ).rejects.toThrow("Simulated post-clone failure");

    const clonerTrips = await db
      .select()
      .from(tripMembers)
      .where(eq(tripMembers.userId, cloner.id));
    expect(clonerTrips).toHaveLength(0);

    const status = await getTripPublicShareStatus(owner.id, trip.id);
    expect(status.activeShare?.cloneCount).toBe(0);
  });
});
