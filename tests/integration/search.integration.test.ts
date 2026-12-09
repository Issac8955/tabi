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
import { itineraryItems, tripMembers, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { AppError } from "@/services/errors";
import { createExpense } from "@/services/expenses";
import { createItineraryItem } from "@/services/itinerary";
import { createPackingItem } from "@/services/packing";
import { createTripPin } from "@/services/pins";
import { searchTripContent } from "@/services/search";
import { createShoppingItem } from "@/services/shopping";
import { createTicket } from "@/services/tickets";
import { createTrip, updateTripEmergencyAndLinks } from "@/services/trips";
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

describe("PR #8 In-trip global search & Anti-IDOR isolation (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
    await truncateAllTables();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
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

  async function signUpTestUser(name: string) {
    const email = `pr8-${createId()}@example.com`;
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

  it("searches across all 7 trip modules accurately and strictly isolates private/personal items between owner and member", async () => {
    const ownerB = await signUpTestUser("Owner B");
    const editorA = await signUpTestUser("Editor A");
    const outsider = await signUpTestUser("Outsider");

    const { trip, days } = await createTrip(ownerB.userId, {
      title: "關西全域搜尋實測",
      destination: "Kyoto",
      startDate: "2026-11-01",
      endDate: "2026-11-04",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db
      .insert(tripMembers)
      .values({ tripId: trip.id, userId: editorA.userId, role: "editor" });

    // Shared records across all 7 modules
    await createItineraryItem(ownerB.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "transit",
      title: "關西機場接駁",
      localName: "JR關空特急",
      localAddress: "Kansai Airport Station",
      transitMeta: {
        mode: "rail",
        lineName: "HARUKA_30",
        platformOrGate: "Track 4",
        durationMinutes: 75,
        fareAmount: 2200,
        fareCurrency: "JPY",
        contactNote: null,
      },
    });
    await createTicket(ownerB.userId, trip.id, {
      ticketType: "train",
      visibility: "shared",
      title: "共享嵐山小火車券",
      bookingReference: "SHAREDPNR99",
    });
    await createPackingItem(ownerB.userId, trip.id, {
      scope: "shared",
      category: "gear",
      title: "SHARED_POWER_STRIP",
      quantity: 1,
    });
    await createShoppingItem(ownerB.userId, trip.id, {
      scope: "shared",
      title: "SHARED_MATCHA_BOX",
      targetStore: "Uji Main Shop",
      currency: "JPY",
    });
    await createExpense(ownerB.userId, trip.id, {
      title: "SHARED_SUKIYAKI_DINNER",
      category: "food",
      expenseDate: "2026-11-01",
      paidByUserId: ownerB.userId,
      currency: "JPY",
      amountMinor: 8000,
      splitMode: "equal",
      isPersonal: false,
      splits: [{ userId: ownerB.userId }, { userId: editorA.userId }],
    });
    await createTripPin(ownerB.userId, trip.id, {
      label: "PIN_KYOTO_HOTEL",
      category: "hotel",
      lat: 35.0116,
      lng: 135.7681,
      note: "Check-in Lobby",
    });
    await updateTripEmergencyAndLinks(ownerB.userId, trip.id, {
      emergencyInfo: {
        insurancePolicyNumber: "POL-SEARCH-777",
      },
      quickLinks: [],
    });

    // Private / personal records created by Editor A (MUST NEVER appear in Owner B search!)
    await createTicket(editorA.userId, trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "USERA_PRIV_TICKET_ONLY",
      bookingReference: "PRIVCODE88",
    });
    await createPackingItem(editorA.userId, trip.id, {
      scope: "personal",
      category: "documents",
      title: "USERA_PRIV_PACKING_ONLY",
      quantity: 1,
    });
    await createShoppingItem(editorA.userId, trip.id, {
      scope: "personal",
      title: "USERA_PRIV_SHOPPING_ONLY",
      currency: "JPY",
    });
    await createExpense(editorA.userId, trip.id, {
      title: "USERA_PRIV_EXPENSE_ONLY",
      category: "shopping",
      expenseDate: "2026-11-01",
      paidByUserId: editorA.userId,
      currency: "JPY",
      amountMinor: 1500,
      splitMode: "equal",
      isPersonal: true,
      splits: [{ userId: editorA.userId }],
    });

    // 1. Cross-module accuracy for shared entries
    const transitHit = await searchTripContent(
      editorA.userId,
      trip.id,
      "haruka_30",
    );
    expect(transitHit.results.map((r) => r.entityType)).toContain("itinerary");

    const ticketHit = await searchTripContent(
      editorA.userId,
      trip.id,
      "sharedpnr99",
    );
    expect(ticketHit.results[0]?.target.tab).toBe("tickets");

    expect(
      (await searchTripContent(editorA.userId, trip.id, "SHARED_POWER_STRIP"))
        .results[0]?.entityType,
    ).toBe("packing");
    expect(
      (await searchTripContent(editorA.userId, trip.id, "Uji Main Shop"))
        .results[0]?.entityType,
    ).toBe("shopping");
    expect(
      (
        await searchTripContent(
          editorA.userId,
          trip.id,
          "SHARED_SUKIYAKI_DINNER",
        )
      ).results[0]?.entityType,
    ).toBe("expense");
    expect(
      (await searchTripContent(editorA.userId, trip.id, "PIN_KYOTO_HOTEL"))
        .results[0]?.entityType,
    ).toBe("pin");
    expect(
      (await searchTripContent(editorA.userId, trip.id, "POL-SEARCH-777"))
        .results[0]?.entityType,
    ).toBe("emergency");

    // 2. Anti-IDOR Isolation: Owner B searching Editor A's private records gets ZERO results
    for (const secretKeyword of [
      "USERA_PRIV_TICKET_ONLY",
      "PRIVCODE88",
      "USERA_PRIV_PACKING_ONLY",
      "USERA_PRIV_SHOPPING_ONLY",
      "USERA_PRIV_EXPENSE_ONLY",
    ]) {
      const ownerSearch = await searchTripContent(
        ownerB.userId,
        trip.id,
        secretKeyword,
      );
      expect(ownerSearch.results).toEqual([]);
    }

    // Editor A searching their OWN private keywords matches all 4
    const creatorCombined = await searchTripContent(
      editorA.userId,
      trip.id,
      "USERA_PRIV_",
    );
    expect(creatorCombined.results).toHaveLength(4);
    expect(creatorCombined.results.every((r) => r.isPrivate)).toBe(true);

    // 3. HTTP Route Anti-IDOR: 401 unauth, 404 outsider, 400 invalid query, 200 valid
    const { GET: getSearch } = await import(
      "@/app/api/trips/[tripId]/search/route"
    );

    activeHeaders = new Headers();
    expect(
      (
        await getSearch(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/search?q=HARUKA`,
          ),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(401);

    activeHeaders = outsider.headers;
    expect(
      (
        await getSearch(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/search?q=HARUKA`,
          ),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = ownerB.headers;
    expect(
      (
        await getSearch(
          new Request(`http://localhost:3000/api/trips/${trip.id}/search?q=`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(400);

    const okRes = await getSearch(
      new Request(`http://localhost:3000/api/trips/${trip.id}/search?q=HARUKA`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: { results: Array<{ title: string }> };
    };
    expect(okJson.data.results[0]?.title).toBe("關西機場接駁");

    // Verify service direct non-member throws NOT_FOUND
    await expect(
      searchTripContent(outsider.userId, trip.id, "HARUKA"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  });
});
