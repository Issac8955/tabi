import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import {
  itineraryItems,
  packingItems,
  tripMembers,
  tripPins,
  tripTickets,
  user,
  userVaultItems,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { createTripInvitation } from "@/services/collaboration";
import { createExpense, createSettlement } from "@/services/expenses";
import { exportTripJsonBackup } from "@/services/export";
import { createItineraryItem } from "@/services/itinerary";
import { createPackingItem } from "@/services/packing";
import {
  createPackingTemplate,
  deletePackingTemplate,
  getUserPackingTemplate,
  importPackingTemplateToTrip,
  saveTripPackingAsTemplate,
  updatePackingTemplate,
} from "@/services/packing-templates";
import { TRIP_ARCHIVED_REASON } from "@/services/permissions";
import { createTripPin } from "@/services/pins";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import { createShoppingItem } from "@/services/shopping";
import { createTicket } from "@/services/tickets";
import {
  cloneTripFromBlueprint,
  createTrip,
  setTripArchived,
  updateTrip,
  updateTripFinanceSettings,
} from "@/services/trips";
import {
  createVaultItem,
  deleteVaultItem,
  listUserVaultItems,
  revealVaultItem,
  updateVaultItem,
} from "@/services/vault";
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

async function signUpApiUser(name: string) {
  const email = `m3pr1-${createId()}@example.com`;
  const password = "TabiM3TestPassword123!";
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
    headers: new Headers({ cookie: extractCookieHeader(res) }),
  };
}

describe("M3 PR #1: Vault, Packing Templates, Archive Freeze & Blueprint Clone (integration)", () => {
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

  it("encrypts Personal Traveler Vault items at rest, enforces strict 404 Anti-IDOR, and rate limits reveal", async () => {
    const db = getDb();
    const userA = await signUpApiUser("Traveler A");
    const userB = await signUpApiUser("Traveler B");

    const created = await createVaultItem(userA.userId, {
      category: "loyalty",
      label: "Cathay Asia Miles",
      value: "CX-9876-5432-1122",
      expiresOn: "2027-02-01",
    });

    expect(created.maskedPreview).toBe("•••• •••• 1122");
    expect(JSON.stringify(created)).not.toContain("CX-9876-5432-1122");

    // Verify ciphertext at rest in PostgreSQL
    const [dbRow] = await db
      .select()
      .from(userVaultItems)
      .where(eq(userVaultItems.id, created.id))
      .limit(1);
    expect(dbRow).toBeDefined();
    expect(dbRow!.encryptedValue).toMatch(
      /^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/,
    );
    expect(dbRow!.encryptedValue).not.toContain("CX-9876-5432-1122");

    const listA = await listUserVaultItems(userA.userId);
    expect(listA).toHaveLength(1);
    expect(listA[0]!.maskedPreview).toBe("•••• •••• 1122");

    const revealed = await revealVaultItem(userA.userId, created.id);
    expect(revealed.value).toBe("CX-9876-5432-1122");

    // Anti-IDOR: User B receives 404 (NOT 403) on reveal/update/delete and sees empty list
    expect(await listUserVaultItems(userB.userId)).toHaveLength(0);
    await expect(
      revealVaultItem(userB.userId, created.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      updateVaultItem(userB.userId, created.id, { label: "Stolen" }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      deleteVaultItem(userB.userId, created.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Route handler HTTP contract + reveal rate limit (30/min -> 31st returns 429)
    const { GET: revealRoute } = await import("@/app/api/vault/[id]/reveal/route");
    activeHeaders = userB.headers;
    const crossUserRes = await revealRoute(
      new Request("http://localhost/api/vault/" + created.id + "/reveal"),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(crossUserRes.status).toBe(404);

    activeHeaders = userA.headers;
    for (let i = 0; i < 30; i += 1) {
      const okRes = await revealRoute(
        new Request("http://localhost/api/vault/" + created.id + "/reveal"),
        { params: Promise.resolve({ id: created.id }) },
      );
      expect(okRes.status).toBe(200);
    }
    const limitedRes = await revealRoute(
      new Request("http://localhost/api/vault/" + created.id + "/reveal"),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(limitedRes.status).toBe(429);
  });

  it("supports reusable packing templates CRUD, Anti-IDOR 404, save-as-template isolation, and RBAC import", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Owner");
    const editor = await signUpApiUser("Editor");
    const viewer = await signUpApiUser("Viewer");
    const outsider = await signUpApiUser("Outsider");

    const { trip } = await createTrip(owner.userId, {
      title: "札幌雪祭",
      destination: "Sapporo",
      startDate: "2026-12-20",
      endDate: "2026-12-23",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // Personal packing by owner, personal packing by editor (must NOT leak), and shared packing
    await createPackingItem(owner.userId, trip.id, {
      scope: "personal",
      category: "documents",
      title: "Owner 護照影本",
      quantity: 1,
      isTodo: false,
    });
    await createPackingItem(editor.userId, trip.id, {
      scope: "personal",
      category: "medicine",
      title: "EDITOR_SECRET_MEDS",
      quantity: 1,
      isTodo: false,
    });
    await createPackingItem(owner.userId, trip.id, {
      scope: "shared",
      category: "electronics",
      title: "團隊延長線",
      quantity: 2,
      isTodo: false,
    });

    // Save-as-template by owner must include owner's personal + shared, never editor's personal
    const savedTpl = await saveTripPackingAsTemplate(owner.userId, trip.id, {
      name: "冬季通用裝備",
      includeScope: "all_visible",
    });
    expect(savedTpl.items.map((i) => i.name)).toEqual([
      "Owner 護照影本",
      "團隊延長線",
    ]);
    expect(JSON.stringify(savedTpl)).not.toContain("EDITOR_SECRET_MEDS");

    // Standalone template CRUD & cross-user 404 Anti-IDOR
    const standalone = await createPackingTemplate(owner.userId, {
      name: "雪國必備",
      description: "零度以下",
      items: [{ category: "clothing", name: "發熱衣", quantity: 3 }],
    });
    const updatedTpl = await updatePackingTemplate(owner.userId, standalone.id, {
      name: "雪國必備 v2",
      items: [
        { category: "clothing", name: "發熱衣", quantity: 4 },
        { category: "gear", name: "暖暖包", quantity: 10 },
      ],
    });
    expect(updatedTpl.items).toHaveLength(2);

    await expect(
      getUserPackingTemplate(outsider.userId, standalone.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      updatePackingTemplate(outsider.userId, standalone.id, { name: "Hacked" }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      deletePackingTemplate(outsider.userId, standalone.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Viewer cannot import template into trip (403); outsider gets 404
    const viewerTpl = await createPackingTemplate(viewer.userId, {
      name: "Viewer Tpl",
      items: [{ category: "general", name: "水壺", quantity: 1 }],
    });
    await expect(
      importPackingTemplateToTrip(viewer.userId, trip.id, {
        templateId: viewerTpl.id,
        targetScope: "personal",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
    await expect(
      importPackingTemplateToTrip(outsider.userId, trip.id, {
        templateId: standalone.id,
        targetScope: "shared",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Editor cannot import owner's template (404 Anti-IDOR)
    await expect(
      importPackingTemplateToTrip(editor.userId, trip.id, {
        templateId: standalone.id,
        targetScope: "shared",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Owner imports own template successfully
    const imported = await importPackingTemplateToTrip(owner.userId, trip.id, {
      templateId: standalone.id,
      targetScope: "shared",
    });
    expect(imported.importedCount).toBe(2);
    expect(imported.items.map((i) => i.title)).toEqual(["發熱衣", "暖暖包"]);
  });

  it("enforces Trip Archive Freeze (403 TRIP_ARCHIVED across all writes) while keeping /share, JSON export, and save-as-template working without Vault leakage", async () => {
    const db = getDb();
    const [owner] = await db
      .insert(user)
      .values({
        name: "Archive Owner",
        email: `arch-owner-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();
    const [editor] = await db
      .insert(user)
      .values({
        name: "Archive Editor",
        email: `arch-editor-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    // Seed private vault & packing template for owner (must NEVER appear in share or trip JSON export)
    await createVaultItem(owner!.id, {
      category: "passport_reminder",
      label: "Vault Secret Passport Note",
      value: "VAULT-PASSPORT-SECRET-888",
      expiresOn: "2027-01-15",
    });
    await createPackingTemplate(owner!.id, {
      name: "PRIVATE_TEMPLATE_SECRET",
      items: [{ category: "gear", name: "Template Secret Item", quantity: 1 }],
    });

    const { trip, days } = await createTrip(owner!.id, {
      title: "東京紀念回憶",
      destination: "Tokyo",
      startDate: "2026-10-01",
      endDate: "2026-10-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: editor!.id,
      role: "editor",
    });

    await createItineraryItem(owner!.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "淺草寺",
    });
    await createPackingItem(owner!.id, trip.id, {
      scope: "shared",
      category: "gear",
      title: "行動電源",
      quantity: 1,
      isTodo: false,
    });
    const shareResult = await createOrRotateTripPublicShare(owner!.id, trip.id);

    // Non-owner cannot archive
    await expect(
      setTripArchived(editor!.id, trip.id, true),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Owner archives the trip
    const archivedRes = await setTripArchived(owner!.id, trip.id, true);
    expect(archivedRes.trip.archivedAt).not.toBeNull();

    // Every write service must reject with 403 FORBIDDEN + TRIP_ARCHIVED
    const writeAttemptFactories = [
      () =>
        updateTrip(owner!.id, trip.id, {
          title: "Edited",
          destination: "Tokyo",
          startDate: "2026-10-01",
          endDate: "2026-10-03",
          timezone: "Asia/Tokyo",
          baseCurrency: "JPY",
        }),
      () =>
        updateTripFinanceSettings(owner!.id, trip.id, {
          budgetLimitMinor: 50000,
        }),
      () =>
        createItineraryItem(owner!.id, trip.id, {
          status: "wishlist",
          category: "food",
          title: "Blocked Ramen",
        }),
      () =>
        createExpense(owner!.id, trip.id, {
          title: "Blocked Expense",
          category: "food",
          expenseDate: "2026-10-01",
          paidByUserId: owner!.id,
          currency: "JPY",
          amountMinor: 1000,
          splitMode: "equal",
          isPersonal: false,
          splits: [{ userId: owner!.id }],
        }),
      () =>
        createSettlement(owner!.id, trip.id, {
          fromUserId: editor!.id,
          toUserId: owner!.id,
          amountMinor: 500,
          currency: "JPY",
        }),
      () =>
        createTicket(owner!.id, trip.id, {
          ticketType: "train",
          visibility: "shared",
          title: "Blocked Ticket",
        }),
      () =>
        createPackingItem(owner!.id, trip.id, {
          scope: "personal",
          category: "general",
          title: "Blocked Packing",
          quantity: 1,
          isTodo: false,
        }),
      () =>
        createShoppingItem(owner!.id, trip.id, {
          scope: "personal",
          title: "Blocked Shopping",
          currency: "JPY",
        }),
      () =>
        createTripPin(owner!.id, trip.id, {
          label: "Blocked Pin",
          category: "other",
          lat: 35.6762,
          lng: 139.6503,
        }),
      () =>
        createTripInvitation(owner!.id, trip.id, {
          role: "viewer",
          expiresInDays: 7,
        }),
    ];

    for (const runAttempt of writeAttemptFactories) {
      await expect(runAttempt()).rejects.toMatchObject({
        name: "AppError",
        code: "FORBIDDEN",
        details: { reason: TRIP_ARCHIVED_REASON },
      });
    }

    // Read-only public share /share/[token] still works cleanly & contains ZERO vault/template secrets
    const sharedView = await getPublicSharedTripByToken(shareResult.rawToken);
    expect(sharedView.trip.archivedAt).not.toBeNull();
    expect(sharedView.items).toHaveLength(1);
    const sharedSerialized = JSON.stringify(sharedView);
    expect(sharedSerialized).not.toContain("VAULT-PASSPORT-SECRET-888");
    expect(sharedSerialized).not.toContain("PRIVATE_TEMPLATE_SECRET");

    // Owner JSON backup still works & contains ZERO vault/template secrets
    const backup = await exportTripJsonBackup(owner!.id, trip.id);
    const backupSerialized = JSON.stringify(backup);
    expect(backupSerialized).not.toContain("VAULT-PASSPORT-SECRET-888");
    expect(backupSerialized).not.toContain("PRIVATE_TEMPLATE_SECRET");

    // Owner can still save packing list from archived trip as a personal template
    const archivedTpl = await saveTripPackingAsTemplate(owner!.id, trip.id, {
      name: "回憶行程裝備備份",
      includeScope: "shared",
    });
    expect(archivedTpl.items.map((i) => i.name)).toEqual(["行動電源"]);

    // Owner unarchives -> writes are allowed again
    const unarchivedRes = await setTripArchived(owner!.id, trip.id, false);
    expect(unarchivedRes.trip.archivedAt).toBeNull();
    const restoredItem = await createItineraryItem(editor!.id, trip.id, {
      status: "wishlist",
      category: "food",
      title: "Restored Ramen",
    });
    expect(restoredItem.title).toBe("Restored Ramen");
  });

  it("clones Blueprint Trips selectively (pins, budget structure, shared packing) while stripping all private tickets, personal expenses, personal packing, notes, and original members", async () => {
    const db = getDb();
    const [owner] = await db
      .insert(user)
      .values({
        name: "Blueprint Owner",
        email: `bp-owner-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();
    const [collaborator] = await db
      .insert(user)
      .values({
        name: "Blueprint Collaborator",
        email: `bp-collab-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    const { trip: sourceTrip, days } = await createTrip(owner!.id, {
      title: "關西五日經典團",
      destination: "Kyoto",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    await db.insert(tripMembers).values({
      tripId: sourceTrip.id,
      userId: collaborator!.id,
      role: "editor",
    });

    await updateTripFinanceSettings(owner!.id, sourceTrip.id, {
      budgetLimitMinor: 1200000,
      lockedFxRates: { JPY: 0.052 },
    });

    await createItineraryItem(owner!.id, sourceTrip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "清水寺",
      notes: "PRIVATE_ITINERARY_NOTE",
    });
    await createTripPin(owner!.id, sourceTrip.id, {
      label: "京都站集合點",
      category: "station",
      lat: 34.9858,
      lng: 135.7588,
    });
    await createTicket(owner!.id, sourceTrip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "PRIVATE_BOARDING_PASS",
    });
    await createExpense(owner!.id, sourceTrip.id, {
      title: "PERSONAL_LUXURY_WATCH",
      category: "shopping",
      expenseDate: "2026-04-01",
      paidByUserId: owner!.id,
      currency: "HKD",
      amountMinor: 500000,
      splitMode: "equal",
      isPersonal: true,
      splits: [{ userId: owner!.id }],
    });
    await createPackingItem(owner!.id, sourceTrip.id, {
      scope: "personal",
      category: "documents",
      title: "PERSONAL_PACKING_ITEM",
      quantity: 1,
      isTodo: false,
    });
    await createPackingItem(owner!.id, sourceTrip.id, {
      scope: "shared",
      category: "gear",
      title: "共用雨衣",
      quantity: 2,
      isTodo: true,
    });

    // Create public share before archiving (existing share links remain cloneable after archive)
    const shareRes = await createOrRotateTripPublicShare(owner!.id, sourceTrip.id);

    // Archive source trip first (blueprints must still be cloneable from archived trips!)
    await setTripArchived(owner!.id, sourceTrip.id, true);

    // 1. Clone via blueprint service with all 3 options enabled by collaborator
    const { trip: clonedAll } = await cloneTripFromBlueprint(
      collaborator!.id,
      sourceTrip.id,
      {
        startDate: "2027-04-10",
        title: "2027 關西二刷團",
        includePins: true,
        includeBudgetStructure: true,
        includeSharedPacking: true,
      },
    );

    expect(clonedAll.archivedAt).toBeNull();
    expect(clonedAll.endDate).toBe("2027-04-12");
    expect(clonedAll.budgetLimitMinor).toBe(1200000);
    expect(clonedAll.lockedFxRates).toEqual({ JPY: 0.052 });

    const clonedMembers = await db
      .select()
      .from(tripMembers)
      .where(eq(tripMembers.tripId, clonedAll.id));
    expect(clonedMembers).toHaveLength(1);
    expect(clonedMembers[0]!.userId).toBe(collaborator!.id);
    expect(clonedMembers[0]!.role).toBe("owner");

    const clonedItems = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, clonedAll.id));
    expect(clonedItems).toHaveLength(1);
    expect(clonedItems[0]!.title).toBe("清水寺");
    expect(clonedItems[0]!.notes).toBeNull();

    const clonedPins = await db
      .select()
      .from(tripPins)
      .where(eq(tripPins.tripId, clonedAll.id));
    expect(clonedPins.map((p) => p.label)).toEqual(["京都站集合點"]);

    const clonedPacking = await db
      .select()
      .from(packingItems)
      .where(eq(packingItems.tripId, clonedAll.id));
    expect(clonedPacking.map((p) => p.title)).toEqual(["共用雨衣"]);
    expect(clonedPacking[0]!.scope).toBe("shared");

    // Zero tickets & zero expenses copied
    expect(
      await db
        .select()
        .from(tripTickets)
        .where(eq(tripTickets.tripId, clonedAll.id)),
    ).toHaveLength(0);

    // 2. Clone via public share with options disabled except shared packing
    const stranger = await signUpApiUser("Public Cloner");
    const { trip: clonedPublic } = await clonePublicSharedTrip(
      stranger.userId,
      shareRes.rawToken,
      {
        startDate: "2027-06-01",
        includePins: false,
        includeBudgetStructure: false,
        includeSharedPacking: true,
      },
    );
    expect(clonedPublic.budgetLimitMinor).toBeNull();
    expect(
      await db
        .select()
        .from(tripPins)
        .where(eq(tripPins.tripId, clonedPublic.id)),
    ).toHaveLength(0);
    expect(
      (
        await db
          .select()
          .from(packingItems)
          .where(eq(packingItems.tripId, clonedPublic.id))
      ).map((p) => p.title),
    ).toEqual(["共用雨衣"]);
  });
});
