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

describe("Itinerary & Trip Days API routes (integration)", () => {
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
    const email = `itin-api-${createId()}@example.com`;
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

  it("returns 401 on all itinerary & day endpoints when unauthenticated", async () => {
    const { GET: getItems, POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );
    const { PATCH: patchItem, DELETE: deleteItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );
    const { POST: reorderItem } = await import(
      "@/app/api/trips/[tripId]/items/reorder/route"
    );
    const { PATCH: patchDay } = await import(
      "@/app/api/trips/[tripId]/days/[dayId]/route"
    );

    activeHeaders = new Headers();
    const tripId = createId();
    const itemId = createId();
    const dayId = createId();

    expect(
      (
        await getItems(new Request(`http://localhost:3000/api/trips/${tripId}/items`), {
          params: Promise.resolve({ tripId }),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await postItem(
          new Request(`http://localhost:3000/api/trips/${tripId}/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await patchItem(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/items/${itemId}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({}),
            },
          ),
          { params: Promise.resolve({ tripId, itemId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await deleteItem(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/items/${itemId}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId, itemId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await reorderItem(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({}),
            },
          ),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await patchDay(
          new Request(`http://localhost:3000/api/trips/${tripId}/days/${dayId}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ tripId, dayId }) },
        )
      ).status,
    ).toBe(401);
  });

  it("enforces Zod validation (400), cross-trip/non-member IDOR (404), RBAC (403), and full CRUD/reorder lifecycle", async () => {
    const { GET: getItems, POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );
    const { PATCH: patchItem, DELETE: deleteItem } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );
    const { POST: reorderItem } = await import(
      "@/app/api/trips/[tripId]/items/reorder/route"
    );
    const { PATCH: patchDay } = await import(
      "@/app/api/trips/[tripId]/days/[dayId]/route"
    );

    const owner = await signUpTestUser("擁有者");
    const editor = await signUpTestUser("編輯者");
    const viewer = await signUpTestUser("檢視者");
    const outsider = await signUpTestUser("局外人");

    const { trip: tripA, days: daysA } = await createTrip(owner.userId, {
      title: "東京春之旅",
      destination: "東京",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripA.id);

    const { trip: tripB, days: daysB } = await createTrip(owner.userId, {
      title: "京都之旅",
      destination: "京都",
      startDate: "2026-05-01",
      endDate: "2026-05-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripB.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: tripA.id, userId: editor.userId, role: "editor" },
      { tripId: tripA.id, userId: viewer.userId, role: "viewer" },
    ]);

    // 1. Validation 400 checks (bad JSON, javascript: mapUrl, invalid endTime < startTime)
    activeHeaders = owner.headers;
    expect(
      (
        await postItem(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{broken",
          }),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await postItem(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: daysA[0]!.id,
              status: "scheduled",
              category: "food",
              title: "惡意連結",
              mapUrl: "javascript:alert(1)",
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await postItem(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: daysA[0]!.id,
              status: "scheduled",
              category: "food",
              title: "時間顛倒",
              startTime: "15:00",
              endTime: "12:00",
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    // 2. Owner creates 2 scheduled items on tripA -> 201
    const res1 = await postItem(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: daysA[0]!.id,
          status: "scheduled",
          category: "flight",
          title: "抵達成田機場",
          startTime: "10:00",
          endTime: "11:00",
          localAddress: "千葉県成田市三里塚",
        }),
      }),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      ok: true;
      data: { item: { id: string } };
    };
    const item1Id = body1.data.item.id;

    const res2 = await postItem(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripDayId: daysA[0]!.id,
          status: "scheduled",
          category: "lodging",
          title: "淺草飯店 Check-in",
          startTime: "15:00",
        }),
      }),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(res2.status).toBe(201);
    const body2 = (await res2.json()) as {
      ok: true;
      data: { item: { id: string } };
    };
    const item2Id = body2.data.item.id;

    // 3. Cross-trip IDOR: using daysB[0].id inside tripA -> 404
    expect(
      (
        await patchDay(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/days/${daysB[0]!.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ title: "跨旅程偷改" }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id, dayId: daysB[0]!.id }) },
        )
      ).status,
    ).toBe(404);

    // 4. Outsider -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await getItems(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(404);

    // 5. Viewer -> 200 on GET, 403 on POST/PATCH/DELETE/reorder
    activeHeaders = viewer.headers;
    expect(
      (
        await getItems(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await postItem(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: null,
              status: "wishlist",
              category: "food",
              title: "Viewer 不可新增",
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await reorderItem(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/items/reorder`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ itemId: item2Id, direction: "up" }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(403);

    // 6. Editor can update day, reorder, move to wishlist, and delete item
    activeHeaders = editor.headers;
    const dayPatchRes = await patchDay(
      new Request(
        `http://localhost:3000/api/trips/${tripA.id}/days/${daysA[0]!.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "抵達東京與淺草" }),
        },
      ),
      { params: Promise.resolve({ tripId: tripA.id, dayId: daysA[0]!.id }) },
    );
    expect(dayPatchRes.status).toBe(200);

    const reorderRes = await reorderItem(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/items/reorder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: item2Id, direction: "up" }),
      }),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(reorderRes.status).toBe(200);

    const patchRes = await patchItem(
      new Request(
        `http://localhost:3000/api/trips/${tripA.id}/items/${item1Id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            tripDayId: null,
            status: "wishlist",
            category: "flight",
            title: "改為靈感清單項目",
          }),
        },
      ),
      { params: Promise.resolve({ tripId: tripA.id, itemId: item1Id }) },
    );
    expect(patchRes.status).toBe(200);

    const deleteRes = await deleteItem(
      new Request(
        `http://localhost:3000/api/trips/${tripA.id}/items/${item2Id}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ tripId: tripA.id, itemId: item2Id }) },
    );
    expect(deleteRes.status).toBe(200);
  });
});
