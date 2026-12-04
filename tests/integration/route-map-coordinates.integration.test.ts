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
import {
  createItineraryItem,
  getTripItinerary,
  moveAndReorderItineraryItem,
  reorderItineraryItem,
  updateItineraryItem,
} from "@/services/itinerary";
import { createTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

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

describe("Route Map coordinates persistence, validation, and RBAC (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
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
    const email = `route-map-${createId()}@example.com`;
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

  it("persists, updates, clears, and returns lat/lng coordinates via service & API", async () => {
    const owner = await signUpTestUser("Map Owner");
    const created = await createTrip(owner.userId, {
      title: "東京散步地圖",
      destination: "東京",
      startDate: "2026-05-01",
      endDate: "2026-05-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(created.trip.id);
    const day1 = created.days[0]!;
    const day2 = created.days[1]!;

    const item1 = await createItineraryItem(owner.userId, created.trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "attraction",
      title: "淺草寺",
      lat: 35.714765,
      lng: 139.796655,
    });
    expect(item1.lat).toBeCloseTo(35.714765, 6);
    expect(item1.lng).toBeCloseTo(139.796655, 6);

    const { GET: getItems, POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );
    const { PATCH: patchItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );

    activeHeaders = owner.headers;
    const postRes = await postItem(
      new Request(`http://localhost:3000/api/trips/${created.trip.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          status: "scheduled",
          category: "food",
          title: "東京晴空塔",
          lat: 35.710063,
          lng: 139.8107,
        }),
      }),
      { params: Promise.resolve({ tripId: created.trip.id }) },
    );
    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as {
      data: { item: { id: string; lat: number | null; lng: number | null } };
    };
    const postedItem = postJson.data.item;
    expect(postedItem.lat).toBeCloseTo(35.710063, 6);
    expect(postedItem.lng).toBeCloseTo(139.8107, 6);

    // Reorder and move across days must preserve lat/lng
    await reorderItineraryItem(owner.userId, created.trip.id, {
      itemId: postedItem.id,
      direction: "up",
    });
    await moveAndReorderItineraryItem(owner.userId, created.trip.id, {
      itemId: postedItem.id,
      targetTripDayId: day2.id,
      targetIndex: 0,
    });

    const getRes = await getItems(
      new Request(`http://localhost:3000/api/trips/${created.trip.id}/items`),
      { params: Promise.resolve({ tripId: created.trip.id }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      data: {
        items: Array<{
          id: string;
          tripDayId: string | null;
          lat: number | null;
          lng: number | null;
        }>;
      };
    };
    const movedItem = getJson.data.items.find((i) => i.id === postedItem.id);
    expect(movedItem?.tripDayId).toBe(day2.id);
    expect(movedItem?.lat).toBeCloseTo(35.710063, 6);
    expect(movedItem?.lng).toBeCloseTo(139.8107, 6);

    // Clear coordinates via PATCH
    const clearRes = await patchItem(
      new Request(
        `http://localhost:3000/api/trips/${created.trip.id}/items/${item1.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            tripDayId: day1.id,
            status: "scheduled",
            category: "attraction",
            title: "淺草寺",
            lat: null,
            lng: null,
          }),
        },
      ),
      {
        params: Promise.resolve({ tripId: created.trip.id, itemId: item1.id }),
      },
    );
    expect(clearRes.status).toBe(200);

    const itinerary = await getTripItinerary(owner.userId, created.trip.id);
    const clearedItem = itinerary.items.find((i) => i.id === item1.id);
    expect(clearedItem?.lat).toBeNull();
    expect(clearedItem?.lng).toBeNull();
  });

  it("rejects unpaired or out-of-range coordinates with VALIDATION_ERROR / 400", async () => {
    const owner = await signUpTestUser("Validation Owner");
    const created = await createTrip(owner.userId, {
      title: "驗證測試旅程",
      destination: "大阪",
      startDate: "2026-06-01",
      endDate: "2026-06-01",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(created.trip.id);
    const day1 = created.days[0]!;

    await expect(
      createItineraryItem(owner.userId, created.trip.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "food",
        title: "缺經度",
        lat: 34.6937,
        lng: null,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" } satisfies Partial<AppError>);

    const validItem = await createItineraryItem(owner.userId, created.trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "food",
      title: "道頓堀",
      lat: 34.6687,
      lng: 135.5013,
    });

    await expect(
      updateItineraryItem(owner.userId, created.trip.id, validItem.id, {
        tripDayId: day1.id,
        status: "scheduled",
        category: "food",
        title: "道頓堀",
        lat: null,
        lng: 135.5013,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" } satisfies Partial<AppError>);

    const { POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );
    const { PATCH: patchItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );

    activeHeaders = owner.headers;
    const postHalfRes = await postItem(
      new Request(`http://localhost:3000/api/trips/${created.trip.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          status: "scheduled",
          category: "food",
          title: "缺緯度",
          lat: null,
          lng: 135.5,
        }),
      }),
      { params: Promise.resolve({ tripId: created.trip.id }) },
    );
    expect(postHalfRes.status).toBe(400);

    const patchHalfRes = await patchItem(
      new Request(
        `http://localhost:3000/api/trips/${created.trip.id}/items/${validItem.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            tripDayId: day1.id,
            status: "scheduled",
            category: "food",
            title: "道頓堀",
            lat: 34.6687,
            lng: null,
          }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.trip.id,
          itemId: validItem.id,
        }),
      },
    );
    expect(patchHalfRes.status).toBe(400);
  });

  it("enforces RBAC & anti-IDOR when updating coordinates", async () => {
    const owner = await signUpTestUser("Coord Owner");
    const viewer = await signUpTestUser("Coord Viewer");
    const outsider = await signUpTestUser("Coord Outsider");

    const tripA = await createTrip(owner.userId, {
      title: "旅程 A",
      destination: "京都",
      startDate: "2026-07-01",
      endDate: "2026-07-01",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    const tripB = await createTrip(owner.userId, {
      title: "旅程 B",
      destination: "奈良",
      startDate: "2026-07-02",
      endDate: "2026-07-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripA.trip.id, tripB.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: tripA.trip.id,
      userId: viewer.userId,
      role: "viewer",
    });

    const itemInB = await createItineraryItem(owner.userId, tripB.trip.id, {
      tripDayId: tripB.days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "東大寺",
      lat: 34.689,
      lng: 135.8398,
    });

    const { PATCH: patchItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );

    const payload = JSON.stringify({
      tripDayId: tripA.days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "竄改座標",
      lat: 35.0,
      lng: 135.0,
    });

    // Unauthenticated -> 401
    activeHeaders = new Headers();
    expect(
      (
        await patchItem(
          new Request(
            `http://localhost:3000/api/trips/${tripB.trip.id}/items/${itemInB.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: payload,
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripB.trip.id,
              itemId: itemInB.id,
            }),
          },
        )
      ).status,
    ).toBe(401);

    // Viewer -> 403
    activeHeaders = viewer.headers;
    expect(
      (
        await patchItem(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/items/${createId()}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: payload,
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripA.trip.id,
              itemId: createId(),
            }),
          },
        )
      ).status,
    ).toBe(403);

    // Outsider -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await patchItem(
          new Request(
            `http://localhost:3000/api/trips/${tripB.trip.id}/items/${itemInB.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: payload,
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripB.trip.id,
              itemId: itemInB.id,
            }),
          },
        )
      ).status,
    ).toBe(404);

    // Cross-trip itemId -> 404
    activeHeaders = owner.headers;
    expect(
      (
        await patchItem(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/items/${itemInB.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: payload,
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripA.trip.id,
              itemId: itemInB.id,
            }),
          },
        )
      ).status,
    ).toBe(404);
  });
});
