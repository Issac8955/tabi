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
  tripPins,
  trips,
  user,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { copyTripDay } from "@/services/itinerary";
import { createTripPin } from "@/services/pins";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import { createTrip, updateTrip } from "@/services/trips";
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

describe("M2 PR #3: transit_meta, batch import atomicity, resolve-map-url & weather routes (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
    process.env.TABI_DISABLE_EXTERNAL_WEATHER = "1";
  });

  afterEach(async () => {
    activeHeaders = new Headers();
    const db = getDb();

    if (createdTripIds.length > 0) {
      await db
        .delete(tripPins)
        .where(inArray(tripPins.tripId, createdTripIds));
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
    const email = `m2pr3-${createId()}@example.com`;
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

  it("persists transitMeta, validates invalid transitMeta with 400, preserves across copyTripDay and public share clone", async () => {
    const { POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );
    const { PATCH: patchItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );

    const owner = await signUpTestUser("Owner");
    const cloner = await signUpTestUser("Cloner");

    const { trip, days } = await createTrip(owner.userId, {
      title: "北海道雪國列車",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
      centerLat: 43.0618,
      centerLng: 141.3545,
    });
    createdTripIds.push(trip.id);

    await createTripPin(owner.userId, trip.id, {
      label: "札幌大通飯店",
      category: "hotel",
      lat: 43.0604,
      lng: 141.3512,
      note: "寄放行李",
    });

    const day1 = days[0]!;
    const day2 = days[1]!;

    // Invalid transitMeta -> 400
    activeHeaders = owner.headers;
    const badTransitRes = await postItem(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          status: "scheduled",
          category: "transit",
          title: "JR 快速 Airport",
          transitMeta: {
            mode: "spaceship",
            fareAmount: -10,
          },
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(badTransitRes.status).toBe(400);

    // Valid transitMeta -> 201
    const goodRes = await postItem(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          status: "scheduled",
          category: "transit",
          title: "JR 快速 Airport 102",
          startTime: "09:15",
          transitMeta: {
            mode: "rail",
            lineName: "JR 快速 Airport",
            platformOrGate: "4號月台",
            durationMinutes: 37,
            fareAmount: 1150,
            fareCurrency: "jpy",
            contactNote: "指定席 u-seat",
          },
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(goodRes.status).toBe(201);
    const createdBody = (await goodRes.json()) as {
      ok: true;
      data: {
        item: {
          id: string;
          transitMeta: {
            mode: string;
            fareCurrency: string;
            durationMinutes: number;
          };
        };
      };
    };
    const itemId = createdBody.data.item.id;
    expect(createdBody.data.item.transitMeta).toMatchObject({
      mode: "rail",
      fareCurrency: "JPY",
      durationMinutes: 37,
    });

    // Update transitMeta -> 200
    const updatedRes = await patchItem(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          status: "scheduled",
          category: "transit",
          title: "JR 快速 Airport 104",
          transitMeta: {
            mode: "rail",
            lineName: "JR 快速 Airport 104",
            platformOrGate: "5號月台",
            durationMinutes: 39,
            fareAmount: 1990,
            fareCurrency: "JPY",
            contactNote: "4 車 6A",
          },
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, itemId }) },
    );
    expect(updatedRes.status).toBe(200);

    // copyTripDay preserves transitMeta
    const copied = await copyTripDay(owner.userId, trip.id, {
      sourceDayId: day1.id,
      targetDayId: day2.id,
    });
    expect(copied.copiedItems[0]?.transitMeta).toMatchObject({
      lineName: "JR 快速 Airport 104",
      platformOrGate: "5號月台",
    });

    // Public share exposes transitMeta & pins, and clone preserves centerLat/centerLng, transitMeta, and pins
    const { rawToken } = await createOrRotateTripPublicShare(
      owner.userId,
      trip.id,
    );
    const shared = await getPublicSharedTripByToken(rawToken);
    expect(shared.trip.centerLat).toBeCloseTo(43.0618, 4);
    expect(shared.pins).toHaveLength(1);
    expect(shared.items[0]?.transitMeta?.lineName).toBe("JR 快速 Airport 104");

    const cloned = await clonePublicSharedTrip(cloner.userId, rawToken, {
      startDate: "2027-01-10",
      title: "複製的北海道雪國",
    });
    createdTripIds.push(cloned.trip.id);
    expect(cloned.trip.centerLat).toBeCloseTo(43.0618, 4);

    const db = getDb();
    const clonedPins = await db
      .select()
      .from(tripPins)
      .where(eq(tripPins.tripId, cloned.trip.id));
    expect(clonedPins).toHaveLength(1);
    expect(clonedPins[0]?.label).toBe("札幌大通飯店");

    // updateTrip validates centerLat/centerLng
    await expect(
      updateTrip(owner.userId, trip.id, {
        title: trip.title,
        destination: trip.destination,
        startDate: trip.startDate,
        endDate: trip.endDate,
        timezone: trip.timezone,
        baseCurrency: trip.baseCurrency,
        centerLat: 43.06,
        centerLng: null,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("enforces batch import transaction atomicity, 30-item limit, and Anti-IDOR on batch, resolve-map-url & weather routes", async () => {
    const { POST: postBatch } = await import(
      "@/app/api/trips/[tripId]/items/batch/route"
    );
    const { POST: postResolve } = await import(
      "@/app/api/trips/[tripId]/import/resolve-map-url/route"
    );
    const { GET: getWeather } = await import(
      "@/app/api/trips/[tripId]/weather/route"
    );

    const owner = await signUpTestUser("Batch Owner");
    const viewer = await signUpTestUser("Batch Viewer");
    const stranger = await signUpTestUser("Batch Stranger");

    const { trip, days } = await createTrip(owner.userId, {
      title: "批次測試旅程",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const { trip: otherTrip, days: otherDays } = await createTrip(
      stranger.userId,
      {
        title: "陌生人旅程",
        destination: "Tokyo",
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        timezone: "Asia/Tokyo",
        baseCurrency: "JPY",
      },
    );
    createdTripIds.push(otherTrip.id);

    const db = getDb();
    await db
      .insert(tripMembers)
      .values({ tripId: trip.id, userId: viewer.userId, role: "viewer" });

    const day1 = days[0]!;

    // 401 unauthenticated
    activeHeaders = new Headers();
    expect(
      (
        await postBatch(
          new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: day1.id,
              items: [{ title: "Test" }],
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await getWeather(
          new Request(`http://localhost:3000/api/trips/${trip.id}/weather`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(401);

    // 403 viewer on batch & resolve-map-url; 200 on weather
    activeHeaders = viewer.headers;
    expect(
      (
        await postBatch(
          new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: day1.id,
              items: [{ title: "Test" }],
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await postResolve(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/import/resolve-map-url`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                url: "https://maps.google.com/?q=43.06,141.35",
              }),
            },
          ),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    const weatherRes = await getWeather(
      new Request(`http://localhost:3000/api/trips/${trip.id}/weather`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(weatherRes.status).toBe(200);
    const weatherBody = (await weatherRes.json()) as {
      ok: true;
      data: { days: Array<{ status: string }> };
    };
    expect(weatherBody.data.days[0]?.status).toBe("no_coordinates");

    // 404 stranger on weather & batch & cross-trip dayId
    activeHeaders = stranger.headers;
    expect(
      (
        await getWeather(
          new Request(`http://localhost:3000/api/trips/${trip.id}/weather`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = owner.headers;
    expect(
      (
        await postBatch(
          new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: otherDays[0]!.id,
              items: [{ title: "Cross-trip Day" }],
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    // Invalid item inside batch rolls back whole batch (400 and 0 rows inserted)
    const invalidBatchRes = await postBatch(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          items: [
            { title: "Valid Item", category: "attraction" },
            { title: "", category: "food" },
          ],
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(invalidBatchRes.status).toBe(400);

    // Over 30 items -> 400
    const tooManyRes = await postBatch(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          items: Array.from({ length: 31 }, (_, i) => ({
            title: `Stop ${i + 1}`,
          })),
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(tooManyRes.status).toBe(400);

    const rowsBefore = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, trip.id));
    expect(rowsBefore).toHaveLength(0);

    // Valid batch -> 201 and sequential sortOrder
    const validBatchRes = await postBatch(
      new Request(`http://localhost:3000/api/trips/${trip.id}/items/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: day1.id,
          items: [
            { title: "札幌時計台", category: "attraction", startTime: "09:00" },
            { title: "湯咖哩", category: "food", startTime: "12:30" },
          ],
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(validBatchRes.status).toBe(201);
    const validBody = (await validBatchRes.json()) as {
      ok: true;
      data: { items: Array<{ sortOrder: number; title: string }> };
    };
    expect(validBody.data.items.map((i) => i.sortOrder)).toEqual([0, 1]);

    // SSRF guard via route handler without hitting external network
    const ssrfRes = await postResolve(
      new Request(
        `http://localhost:3000/api/trips/${trip.id}/import/resolve-map-url`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: "http://127.0.0.1:8080/admin" }),
        },
      ),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(ssrfRes.status).toBe(400);
  });
});
