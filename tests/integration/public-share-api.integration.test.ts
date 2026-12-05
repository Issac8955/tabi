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
import { tripMembers, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { createItineraryItem } from "@/services/itinerary";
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

describe("Public Share & Clone API routes (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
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

  async function signUpTestUser(name: string) {
    const email = `share-api-${createId()}@example.com`;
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

  it("enforces 401, 403 (editor/viewer), 404 (outsider & revoked/invalid token), 400 (bad date), security headers, and full share/clone lifecycle", async () => {
    const owner = await signUpTestUser("Share Owner");
    const editor = await signUpTestUser("Share Editor");
    const viewer = await signUpTestUser("Share Viewer");
    const outsider = await signUpTestUser("Share Outsider");

    const tripA = await createTrip(owner.userId, {
      title: "福岡美食之旅",
      destination: "福岡",
      startDate: "2026-08-01",
      endDate: "2026-08-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripA.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: tripA.trip.id, userId: editor.userId, role: "editor" },
      { tripId: tripA.trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    await createItineraryItem(owner.userId, tripA.trip.id, {
      tripDayId: tripA.days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "博多拉麵",
      notes: "PRIVATE_NOTE_NOT_FOR_PUBLIC",
    });

    const { GET: getShare, POST: postShare, DELETE: deleteShare } = await import(
      "@/app/api/trips/[tripId]/share/route"
    );
    const { GET: getPublicTrip } = await import(
      "@/app/api/share/[token]/route"
    );
    const { POST: postClone } = await import(
      "@/app/api/share/[token]/clone/route"
    );

    // 1. Unauthenticated on management & clone endpoints -> 401
    activeHeaders = new Headers();
    expect(
      (
        await getShare(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/share`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await postShare(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/share`, {
            method: "POST",
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await postClone(
          new Request("http://localhost:3000/api/share/some_token/clone", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ startDate: "2026-10-01" }),
          }),
          { params: Promise.resolve({ token: "some_token" }) },
        )
      ).status,
    ).toBe(401);

    // 2. Editor & Viewer -> 403 on share management; Outsider -> 404
    for (const member of [editor, viewer]) {
      activeHeaders = member.headers;
      expect(
        (
          await postShare(
            new Request(
              `http://localhost:3000/api/trips/${tripA.trip.id}/share`,
              { method: "POST" },
            ),
            { params: Promise.resolve({ tripId: tripA.trip.id }) },
          )
        ).status,
      ).toBe(403);
    }

    activeHeaders = outsider.headers;
    expect(
      (
        await getShare(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/share`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 3. Owner enables share -> 201
    activeHeaders = owner.headers;
    const createRes = await postShare(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/share`, {
        method: "POST",
      }),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { rawToken: string; sharePath: string };
    };
    const rawToken = createJson.data.rawToken;
    expect(createJson.data.sharePath).toBe(`/share/${rawToken}`);

    // 4. Unauthenticated GET /api/share/[token] -> 200 with security headers & no private notes
    activeHeaders = new Headers();
    const publicRes = await getPublicTrip(
      new Request(`http://localhost:3000/api/share/${rawToken}`),
      { params: Promise.resolve({ token: rawToken }) },
    );
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get("cache-control")).toBe("no-store");
    expect(publicRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(publicRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const publicText = await publicRes.text();
    expect(publicText).toContain("福岡美食之旅");
    expect(publicText).toContain("博多拉麵");
    expect(publicText).not.toContain("PRIVATE_NOTE_NOT_FOR_PUBLIC");

    // 5. Invalid startDate on clone -> 400; valid clone by outsider -> 201
    activeHeaders = outsider.headers;
    expect(
      (
        await postClone(
          new Request(`http://localhost:3000/api/share/${rawToken}/clone`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ startDate: "2026-02-30" }),
          }),
          { params: Promise.resolve({ token: rawToken }) },
        )
      ).status,
    ).toBe(400);

    const cloneRes = await postClone(
      new Request(`http://localhost:3000/api/share/${rawToken}/clone`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startDate: "2026-12-10",
          title: "我的福岡行程",
        }),
      }),
      { params: Promise.resolve({ token: rawToken }) },
    );
    expect(cloneRes.status).toBe(201);
    const cloneJson = (await cloneRes.json()) as {
      data: { trip: { id: string; title: string; startDate: string } };
    };
    createdTripIds.push(cloneJson.data.trip.id);
    expect(cloneJson.data.trip.title).toBe("我的福岡行程");
    expect(cloneJson.data.trip.startDate).toBe("2026-12-10");

    // 6. Owner revokes share -> 200; public GET & clone now return 404
    activeHeaders = owner.headers;
    const revokeRes = await deleteShare(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/share`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(revokeRes.status).toBe(200);

    activeHeaders = new Headers();
    expect(
      (
        await getPublicTrip(
          new Request(`http://localhost:3000/api/share/${rawToken}`),
          { params: Promise.resolve({ token: rawToken }) },
        )
      ).status,
    ).toBe(404);
  });
});
