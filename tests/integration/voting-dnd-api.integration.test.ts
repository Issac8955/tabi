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

describe("Voting & Drag-and-Drop API routes (integration)", () => {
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
    const email = `vote-dnd-api-${createId()}@example.com`;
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

  it("returns 401 when unauthenticated", async () => {
    const { POST: votePost } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/vote/route"
    );
    const { POST: reorderPost } = await import(
      "@/app/api/trips/[tripId]/items/reorder/route"
    );

    activeHeaders = new Headers();
    const tripId = createId();
    const itemId = createId();

    expect(
      (
        await votePost(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/items/${itemId}/vote`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId, itemId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await reorderPost(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                itemId,
                targetTripDayId: null,
                targetIndex: 0,
              }),
            },
          ),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);
  });

  it("enforces RBAC, anti-IDOR, Zod validation, voting, and cross-day DnD move via HTTP", async () => {
    const { POST: votePost } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/vote/route"
    );
    const { POST: reorderPost } = await import(
      "@/app/api/trips/[tripId]/items/reorder/route"
    );

    const owner = await signUpTestUser("主辦人");
    const editor = await signUpTestUser("編輯者");
    const viewer = await signUpTestUser("檢視者");
    const outsider = await signUpTestUser("局外人");

    const { trip: tripA, days: daysA } = await createTrip(owner.userId, {
      title: "東京投票拖拉",
      destination: "東京",
      startDate: "2026-06-01",
      endDate: "2026-06-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripA.id);

    const { trip: tripB, days: daysB } = await createTrip(owner.userId, {
      title: "京都別團",
      destination: "京都",
      startDate: "2026-07-01",
      endDate: "2026-07-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripB.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: tripA.id, userId: editor.userId, role: "editor" },
      { tripId: tripA.id, userId: viewer.userId, role: "viewer" },
    ]);

    const wish = await createItineraryItem(owner.userId, tripA.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "涉谷燒肉",
    });

    const scheduled = await createItineraryItem(owner.userId, tripA.id, {
      tripDayId: daysA[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "明治神宮",
    });

    const tripBWish = await createItineraryItem(owner.userId, tripB.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "京都抹茶",
    });

    // 1. Viewer can vote on wishlist item -> 200
    activeHeaders = viewer.headers;
    const viewerVoteRes = await votePost(
      new Request(
        `http://localhost:3000/api/trips/${tripA.id}/items/${wish.id}/vote`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: tripA.id, itemId: wish.id }) },
    );
    expect(viewerVoteRes.status).toBe(200);
    const viewerVoteBody = (await viewerVoteRes.json()) as {
      ok: true;
      data: { voted: boolean; voteCount: number };
    };
    expect(viewerVoteBody.data).toEqual({
      itemId: wish.id,
      voted: true,
      voteCount: 1,
    });

    // 2. Viewer cannot DnD move -> 403
    expect(
      (
        await reorderPost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                itemId: scheduled.id,
                targetTripDayId: daysA[1]!.id,
                targetIndex: 0,
              }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(403);

    // 3. Outsider / cross-trip -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await votePost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/${wish.id}/vote`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId: tripA.id, itemId: wish.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = owner.headers;
    expect(
      (
        await votePost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/${tripBWish.id}/vote`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId: tripA.id, itemId: tripBWish.id }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await reorderPost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                itemId: scheduled.id,
                targetTripDayId: daysB[0]!.id,
                targetIndex: 0,
              }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(404);

    // 4. Validation 400: voting on scheduled item & negative targetIndex
    expect(
      (
        await votePost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/${scheduled.id}/vote`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId: tripA.id, itemId: scheduled.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await reorderPost(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                itemId: scheduled.id,
                targetTripDayId: daysA[0]!.id,
                targetIndex: -1,
              }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    // 5. Editor cross-day DnD move -> 200
    activeHeaders = editor.headers;
    const moveRes = await reorderPost(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/items/reorder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          itemId: scheduled.id,
          targetTripDayId: daysA[1]!.id,
          targetIndex: 0,
        }),
      }),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(moveRes.status).toBe(200);
    const moveBody = (await moveRes.json()) as {
      ok: true;
      data: { items: Array<{ id: string; tripDayId: string | null }> };
    };
    expect(
      moveBody.data.items.find((i) => i.id === scheduled.id)?.tripDayId,
    ).toBe(daysA[1]!.id);
  });
});
