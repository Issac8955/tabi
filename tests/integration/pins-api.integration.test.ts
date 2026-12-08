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
import { tripMembers, tripPins, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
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

describe("Trip Pins CRUD & Anti-IDOR API routes (integration)", () => {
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
        .delete(tripPins)
        .where(inArray(tripPins.tripId, createdTripIds));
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
    const email = `pins-api-${createId()}@example.com`;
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

  it("enforces 401 unauthenticated, 404 non-member/cross-trip, 403 viewer, 400 validation, and full CRUD for owner & editor", async () => {
    const { GET: getPins, POST: postPin } = await import(
      "@/app/api/trips/[tripId]/pins/route"
    );
    const { PATCH: patchPin, DELETE: deletePin } = await import(
      "@/app/api/trips/[tripId]/pins/[pinId]/route"
    );

    const owner = await signUpTestUser("Owner");
    const editor = await signUpTestUser("Editor");
    const viewer = await signUpTestUser("Viewer");
    const stranger = await signUpTestUser("Stranger");

    const { trip } = await createTrip(owner.userId, {
      title: "札幌冬雪",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const { trip: otherTrip } = await createTrip(stranger.userId, {
      title: "他人旅程",
      destination: "Osaka",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(otherTrip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // 401 unauthenticated
    activeHeaders = new Headers();
    expect(
      (
        await getPins(new Request(`http://localhost:3000/api/trips/${trip.id}/pins`), {
          params: Promise.resolve({ tripId: trip.id }),
        })
      ).status,
    ).toBe(401);

    // 400 validation error
    activeHeaders = owner.headers;
    const badRes = await postPin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: "",
          category: "hotel",
          lat: 200,
          lng: 141.35,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(badRes.status).toBe(400);

    // Owner creates pin
    const createRes = await postPin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: "札幌大通飯店",
          category: "hotel",
          lat: 43.0604,
          lng: 141.3512,
          note: "3 號出口旁",
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      ok: true;
      data: { pin: { id: string; label: string; category: string } };
    };
    const pinId = createdJson.data.pin.id;
    expect(createdJson.data.pin.label).toBe("札幌大通飯店");

    // Viewer can read (200) but cannot mutate (403)
    activeHeaders = viewer.headers;
    const viewerList = await getPins(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(viewerList.status).toBe(200);

    const viewerPost = await postPin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: "Unauth Pin",
          category: "station",
          lat: 43.06,
          lng: 141.35,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(viewerPost.status).toBe(403);

    const viewerPatch = await patchPin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins/${pinId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: "Hacked",
          category: "hotel",
          lat: 43.06,
          lng: 141.35,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, pinId }) },
    );
    expect(viewerPatch.status).toBe(403);

    const viewerDelete = await deletePin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins/${pinId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ tripId: trip.id, pinId }) },
    );
    expect(viewerDelete.status).toBe(403);

    // Non-member receives 404 (Anti-IDOR), and cross-trip pinId returns 404
    activeHeaders = stranger.headers;
    const strangerGet = await getPins(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(strangerGet.status).toBe(404);

    const crossTripPatch = await patchPin(
      new Request(
        `http://localhost:3000/api/trips/${otherTrip.id}/pins/${pinId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            label: "Cross Trip",
            category: "hotel",
            lat: 34.69,
            lng: 135.5,
          }),
        },
      ),
      { params: Promise.resolve({ tripId: otherTrip.id, pinId }) },
    );
    expect(crossTripPatch.status).toBe(404);

    // Editor updates and deletes pin cleanly
    activeHeaders = editor.headers;
    const editorPatch = await patchPin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins/${pinId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: "札幌車站東口",
          category: "station",
          lat: 43.0686,
          lng: 141.3508,
          note: "JR 售票處",
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, pinId }) },
    );
    expect(editorPatch.status).toBe(200);
    const patchedJson = (await editorPatch.json()) as {
      ok: true;
      data: { pin: { label: string; category: string } };
    };
    expect(patchedJson.data.pin).toMatchObject({
      label: "札幌車站東口",
      category: "station",
    });

    const editorDelete = await deletePin(
      new Request(`http://localhost:3000/api/trips/${trip.id}/pins/${pinId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ tripId: trip.id, pinId }) },
    );
    expect(editorDelete.status).toBe(200);
  });
});
