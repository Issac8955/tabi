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

describe("Trips API routes (/api/trips & /api/trips/[tripId]) (integration)", () => {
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
    const email = `api-${createId()}@example.com`;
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
    const cookie = extractCookieHeader(signUpRes);
    return {
      userId: body.user.id,
      headers: new Headers({ cookie }),
    };
  }

  it("returns 401 on all trip endpoints when unauthenticated", async () => {
    const { GET: listTrips, POST: createTripRoute } = await import(
      "@/app/api/trips/route"
    );
    const {
      GET: getTripRoute,
      PATCH: patchTripRoute,
      DELETE: deleteTripRoute,
    } = await import("@/app/api/trips/[tripId]/route");

    activeHeaders = new Headers();

    expect((await listTrips()).status).toBe(401);
    expect(
      (
        await createTripRoute(
          new Request("http://localhost:3000/api/trips", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
        )
      ).status,
    ).toBe(401);

    const ctx = { params: Promise.resolve({ tripId: createId() }) };
    expect(
      (
        await getTripRoute(
          new Request("http://localhost:3000/api/trips/missing"),
          ctx,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await patchTripRoute(
          new Request("http://localhost:3000/api/trips/missing", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
          ctx,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await deleteTripRoute(
          new Request("http://localhost:3000/api/trips/missing", {
            method: "DELETE",
          }),
          ctx,
        )
      ).status,
    ).toBe(401);
  });

  it("validates payloads (400), enforces anti-IDOR (404) and RBAC (403), and completes full CRUD lifecycle", async () => {
    const { GET: listTrips, POST: createTripRoute } = await import(
      "@/app/api/trips/route"
    );
    const {
      GET: getTripRoute,
      PATCH: patchTripRoute,
      DELETE: deleteTripRoute,
    } = await import("@/app/api/trips/[tripId]/route");

    const owner = await signUpTestUser("擁有者");
    const editor = await signUpTestUser("編輯者");
    const viewer = await signUpTestUser("檢視者");
    const outsider = await signUpTestUser("局外人");

    // 1. Invalid JSON and invalid date range return 400
    activeHeaders = owner.headers;

    const badJsonRes = await createTripRoute(
      new Request("http://localhost:3000/api/trips", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad json",
      }),
    );
    expect(badJsonRes.status).toBe(400);

    const badDatesRes = await createTripRoute(
      new Request("http://localhost:3000/api/trips", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "無效日期",
          destination: "東京",
          startDate: "2026-08-10",
          endDate: "2026-08-05",
          timezone: "Asia/Tokyo",
        }),
      }),
    );
    expect(badDatesRes.status).toBe(400);

    // 2. Owner creates a trip -> 201
    const createRes = await createTripRoute(
      new Request("http://localhost:3000/api/trips", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "首爾四日咖啡遊",
          destination: "首爾",
          startDate: "2026-10-10",
          endDate: "2026-10-13",
          timezone: "Asia/Seoul",
          baseCurrency: "KRW",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as {
      ok: true;
      data: { trip: { id: string; title: string }; days: Array<{ id: string; dayNumber: number }> };
    };
    const tripId = createBody.data.trip.id;
    createdTripIds.push(tripId);
    expect(createBody.data.days.map((d) => d.dayNumber)).toEqual([1, 2, 3, 4]);

    // Seed editor & viewer memberships directly in DB
    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId, userId: editor.userId, role: "editor" },
      { tripId, userId: viewer.userId, role: "viewer" },
    ]);

    // 3. List trips returns trip for owner, not for outsider
    activeHeaders = owner.headers;
    const ownerListBody = (await (await listTrips()).json()) as {
      ok: true;
      data: { trips: Array<{ id: string }> };
    };
    expect(ownerListBody.data.trips.some((t) => t.id === tripId)).toBe(true);

    activeHeaders = outsider.headers;
    const outsiderListBody = (await (await listTrips()).json()) as {
      ok: true;
      data: { trips: Array<{ id: string }> };
    };
    expect(outsiderListBody.data.trips).toHaveLength(0);

    // 4. Outsider gets 404 on GET/PATCH/DELETE (anti-IDOR)
    const tripCtx = { params: Promise.resolve({ tripId }) };
    expect(
      (
        await getTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`),
          tripCtx,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await patchTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: "越權",
              destination: "首爾",
              startDate: "2026-10-10",
              endDate: "2026-10-12",
              timezone: "Asia/Seoul",
            }),
          }),
          tripCtx,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await deleteTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`, {
            method: "DELETE",
          }),
          tripCtx,
        )
      ).status,
    ).toBe(404);

    // 5. Viewer gets 200 on GET, 403 on PATCH and DELETE
    activeHeaders = viewer.headers;
    expect(
      (
        await getTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`),
          tripCtx,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await patchTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: "檢視者不可改",
              destination: "首爾",
              startDate: "2026-10-10",
              endDate: "2026-10-12",
              timezone: "Asia/Seoul",
            }),
          }),
          tripCtx,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`, {
            method: "DELETE",
          }),
          tripCtx,
        )
      ).status,
    ).toBe(403);

    // 6. Editor can PATCH (200), cannot DELETE (403)
    activeHeaders = editor.headers;
    const editorPatchRes = await patchTripRoute(
      new Request(`http://localhost:3000/api/trips/${tripId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "首爾兩日精選",
          destination: "首爾",
          startDate: "2026-10-10",
          endDate: "2026-10-11",
          timezone: "Asia/Seoul",
          baseCurrency: "KRW",
        }),
      }),
      tripCtx,
    );
    expect(editorPatchRes.status).toBe(200);
    const editorPatchBody = (await editorPatchRes.json()) as {
      ok: true;
      data: { trip: { title: string }; days: Array<{ dayNumber: number }> };
    };
    expect(editorPatchBody.data.trip.title).toBe("首爾兩日精選");
    expect(editorPatchBody.data.days.map((d) => d.dayNumber)).toEqual([1, 2]);

    expect(
      (
        await deleteTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`, {
            method: "DELETE",
          }),
          tripCtx,
        )
      ).status,
    ).toBe(403);

    // 7. Owner deletes trip (200), subsequent GET returns 404
    activeHeaders = owner.headers;
    const ownerDeleteRes = await deleteTripRoute(
      new Request(`http://localhost:3000/api/trips/${tripId}`, {
        method: "DELETE",
      }),
      tripCtx,
    );
    expect(ownerDeleteRes.status).toBe(200);

    expect(
      (
        await getTripRoute(
          new Request(`http://localhost:3000/api/trips/${tripId}`),
          tripCtx,
        )
      ).status,
    ).toBe(404);
  });
});
