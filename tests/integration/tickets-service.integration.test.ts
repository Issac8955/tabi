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
import { tripMembers, tripTickets, trips, user } from "@/db/schema";
import { AppError } from "@/services/errors";
import {
  createItineraryItem,
  deleteItineraryItem,
} from "@/services/itinerary";
import {
  createTicket,
  deleteTicket,
  getTripTicketsOverview,
  updateTicket,
} from "@/services/tickets";
import { createTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("Tickets Vault service invariants (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const db = getDb();

    if (createdTripIds.length > 0) {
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

  async function createTestUser(name: string) {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        id: createId(),
        name,
        email: `ticket-svc-${createId()}@example.com`,
        emailVerified: true,
      })
      .returning();
    createdUserIds.push(created!.id);
    return created!;
  }

  it("supports full CRUD, itinerary linking with SET NULL on item deletion, and strict private ticket isolation", async () => {
    const owner = await createTestUser("Owner");
    const editor = await createTestUser("Editor");
    const viewer = await createTestUser("Viewer");

    const { trip, days } = await createTrip(owner.id, {
      title: "東京票證庫",
      destination: "東京",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    const item = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "flight",
      title: "去程航班 CX504",
    });

    // Shared ticket linked to itinerary item
    const sharedTicket = await createTicket(owner.id, trip.id, {
      ticketType: "flight",
      visibility: "shared",
      title: "CX504 電子登機證",
      itineraryItemId: item.id,
      provider: "Cathay Pacific",
      bookingReference: "CXPNR1",
      holderName: "Alice & Bob",
      eventDate: "2026-05-01",
      eventTime: "09:15",
      seatOrRefDetail: "14A / T1",
      voucherUrl: "https://www.cathaypacific.com/checkin",
      qrPayload: "M1TEST/SHARED CXPNR1",
      notes: "提前 2 小時到機場",
    });
    expect(sharedTicket.itineraryItemTitle).toBe("去程航班 CX504");

    // Private ticket created by editor
    const editorPrivate = await createTicket(editor.id, trip.id, {
      ticketType: "insurance",
      visibility: "private",
      title: "個人旅遊保險單",
      bookingReference: "INS-9988",
    });
    expect(editorPrivate.visibility).toBe("private");

    // Visibility checks: editor sees both, owner/viewer see only shared
    const editorView = await getTripTicketsOverview(editor.id, trip.id);
    const ownerView = await getTripTicketsOverview(owner.id, trip.id);
    const viewerView = await getTripTicketsOverview(viewer.id, trip.id);

    expect(editorView.tickets.map((t) => t.id)).toEqual(
      expect.arrayContaining([sharedTicket.id, editorPrivate.id]),
    );
    expect(ownerView.tickets.map((t) => t.id)).toEqual([sharedTicket.id]);
    expect(viewerView.tickets.map((t) => t.id)).toEqual([sharedTicket.id]);

    // Owner cannot update or delete editor's private ticket -> NOT_FOUND
    await expect(
      updateTicket(owner.id, trip.id, editorPrivate.id, {
        ticketType: "insurance",
        visibility: "private",
        title: "窺探修改",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      deleteTicket(owner.id, trip.id, editorPrivate.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Editor cannot flip owner's shared ticket to private -> FORBIDDEN
    await expect(
      updateTicket(editor.id, trip.id, sharedTicket.id, {
        ticketType: "flight",
        visibility: "private",
        title: "強行改私人",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Deleting linked itinerary item preserves ticket with itineraryItemId = null (ON DELETE SET NULL)
    await deleteItineraryItem(owner.id, trip.id, item.id);
    const afterItemDelete = await getTripTicketsOverview(owner.id, trip.id);
    const keptTicket = afterItemDelete.tickets.find(
      (t) => t.id === sharedTicket.id,
    );
    expect(keptTicket).toBeDefined();
    expect(keptTicket?.itineraryItemId).toBeNull();
    expect(keptTicket?.itineraryItemTitle).toBeNull();

    // Creator can update and delete own private ticket
    const updatedPrivate = await updateTicket(
      editor.id,
      trip.id,
      editorPrivate.id,
      {
        ticketType: "insurance",
        visibility: "shared",
        title: "已公開旅保",
        bookingReference: "INS-9988",
      },
    );
    expect(updatedPrivate.visibility).toBe("shared");

    await deleteTicket(editor.id, trip.id, editorPrivate.id);
    const afterDelete = await getTripTicketsOverview(editor.id, trip.id);
    expect(afterDelete.tickets.map((t) => t.id)).toEqual([sharedTicket.id]);
  });

  it("enforces RBAC & anti-IDOR across trips and roles", async () => {
    const owner = await createTestUser("Owner");
    const viewer = await createTestUser("Viewer");
    const outsider = await createTestUser("Outsider");

    const tripA = await createTrip(owner.id, {
      title: "旅程 A",
      destination: "大阪",
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    const tripB = await createTrip(outsider.id, {
      title: "旅程 B",
      destination: "首爾",
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      timezone: "Asia/Seoul",
      baseCurrency: "KRW",
    });
    createdTripIds.push(tripA.trip.id, tripB.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: tripA.trip.id,
      userId: viewer.id,
      role: "viewer",
    });

    const foreignItem = await createItineraryItem(outsider.id, tripB.trip.id, {
      tripDayId: tripB.days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "景福宮",
    });

    const foreignTicket = await createTicket(outsider.id, tripB.trip.id, {
      ticketType: "attraction",
      visibility: "shared",
      title: "景福宮門票",
    });

    // Viewer write -> FORBIDDEN
    await expect(
      createTicket(viewer.id, tripA.trip.id, {
        ticketType: "other",
        visibility: "shared",
        title: "Viewer 嘗試新增",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Non-member -> NOT_FOUND
    await expect(
      getTripTicketsOverview(outsider.id, tripA.trip.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Cross-trip itineraryItemId -> NOT_FOUND
    await expect(
      createTicket(owner.id, tripA.trip.id, {
        ticketType: "attraction",
        visibility: "shared",
        title: "跨行程連動",
        itineraryItemId: foreignItem.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Cross-trip ticketId -> NOT_FOUND
    await expect(
      deleteTicket(owner.id, tripA.trip.id, foreignTicket.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  });

  it("rolls back ticket creation cleanly when transaction fails", async () => {
    const owner = await createTestUser("Rollback Owner");
    const { trip } = await createTrip(owner.id, {
      title: "Ticket Rollback",
      destination: "台北",
      startDate: "2026-07-01",
      endDate: "2026-07-02",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    const realTransaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementation(async (callback) => {
      return realTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated post-insert failure");
      });
    });

    await expect(
      createTicket(owner.id, trip.id, {
        ticketType: "train",
        visibility: "shared",
        title: "應回滾高鐵票",
      }),
    ).rejects.toThrow("Simulated post-insert failure");

    const rows = await db
      .select()
      .from(tripTickets)
      .where(eq(tripTickets.tripId, trip.id));
    expect(rows).toHaveLength(0);
  });
});
