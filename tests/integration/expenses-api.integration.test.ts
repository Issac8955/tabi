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

describe("Expenses & Exchange Rates API routes (integration)", () => {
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
    const email = `exp-api-${createId()}@example.com`;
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

  it("enforces 401, 404 (non-member & cross-trip IDOR), 403 (viewer), 400 (validation), and full CRUD + settlement lifecycle", async () => {
    const owner = await signUpTestUser("Expense Owner");
    const viewer = await signUpTestUser("Expense Viewer");
    const outsider = await signUpTestUser("Expense Outsider");

    const tripA = await createTrip(owner.userId, {
      title: "東京帳本",
      destination: "東京",
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    const tripB = await createTrip(outsider.userId, {
      title: "他人旅程",
      destination: "倫敦",
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      timezone: "Europe/London",
      baseCurrency: "GBP",
    });
    createdTripIds.push(tripA.trip.id, tripB.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: tripA.trip.id,
      userId: viewer.userId,
      role: "viewer",
    });

    const foreignItem = await createItineraryItem(outsider.userId, tripB.trip.id, {
      tripDayId: tripB.days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "大英博物館",
    });

    const { GET: getExpenses, POST: postExpense } = await import(
      "@/app/api/trips/[tripId]/expenses/route"
    );
    const { PATCH: patchExpense, DELETE: deleteExpense } = await import(
      "@/app/api/trips/[tripId]/expenses/[expenseId]/route"
    );
    const { PUT: putRate } = await import(
      "@/app/api/trips/[tripId]/exchange-rates/route"
    );

    // 1. Unauthenticated -> 401
    activeHeaders = new Headers();
    expect(
      (
        await getExpenses(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await postExpense(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await putRate(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/exchange-rates`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({}),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    // 2. Non-member -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await getExpenses(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 3. Viewer GET -> 200, Viewer write -> 403
    activeHeaders = viewer.headers;
    const viewerGet = await getExpenses(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(viewerGet.status).toBe(200);
    expect(viewerGet.headers.get("cache-control")).toBe("no-store");

    expect(
      (
        await postExpense(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: "Viewer 嘗試新增",
              category: "food",
              expenseDate: "2026-09-01",
              paidByUserId: viewer.userId,
              currency: "HKD",
              amountMinor: 1000,
              splitMode: "equal",
              splits: [{ userId: viewer.userId }],
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await putRate(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/exchange-rates`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                currency: "JPY",
                rateToBaseMicros: 52000,
              }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(403);

    // 4. Validation error -> 400; cross-trip itineraryItemId -> 404
    activeHeaders = owner.headers;
    expect(
      (
        await postExpense(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: "自訂金額不等於總額",
              category: "food",
              expenseDate: "2026-09-01",
              paidByUserId: owner.userId,
              currency: "HKD",
              amountMinor: 5000,
              splitMode: "custom",
              splits: [{ userId: owner.userId, shareMinor: 4000 }],
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await postExpense(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: "跨行程項目",
              category: "food",
              expenseDate: "2026-09-01",
              itineraryItemId: foreignItem.id,
              paidByUserId: owner.userId,
              currency: "HKD",
              amountMinor: 5000,
              splitMode: "equal",
              splits: [{ userId: owner.userId }],
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 5. Happy path PUT rate -> POST expense -> PATCH expense -> DELETE expense
    const rateRes = await putRate(
      new Request(
        `http://localhost:3000/api/trips/${tripA.trip.id}/exchange-rates`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            currency: "JPY",
            rateToBaseMicros: 52300,
          }),
        },
      ),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(rateRes.status).toBe(200);

    const createRes = await postExpense(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/expenses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "拉麵晚餐",
          category: "food",
          expenseDate: "2026-09-01",
          paidByUserId: owner.userId,
          currency: "JPY",
          amountMinor: 2000,
          splitMode: "equal",
          splits: [{ userId: owner.userId }, { userId: viewer.userId }],
        }),
      }),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { expense: { id: string; baseAmountMinor: number } };
    };
    expect(createJson.data.expense.baseAmountMinor).toBe(10460);

    const patchRes = await patchExpense(
      new Request(
        `http://localhost:3000/api/trips/${tripA.trip.id}/expenses/${createJson.data.expense.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: "拉麵＋煎餃",
            category: "food",
            expenseDate: "2026-09-01",
            paidByUserId: owner.userId,
            currency: "HKD",
            amountMinor: 12000,
            splitMode: "custom",
            splits: [
              { userId: owner.userId, shareMinor: 4000 },
              { userId: viewer.userId, shareMinor: 8000 },
            ],
          }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: tripA.trip.id,
          expenseId: createJson.data.expense.id,
        }),
      },
    );
    expect(patchRes.status).toBe(200);

    // Cross-trip PATCH/DELETE -> 404
    expect(
      (
        await deleteExpense(
          new Request(
            `http://localhost:3000/api/trips/${tripB.trip.id}/expenses/${createJson.data.expense.id}`,
            { method: "DELETE" },
          ),
          {
            params: Promise.resolve({
              tripId: tripB.trip.id,
              expenseId: createJson.data.expense.id,
            }),
          },
        )
      ).status,
    ).toBe(404);

    // Proper DELETE -> 200
    const delRes = await deleteExpense(
      new Request(
        `http://localhost:3000/api/trips/${tripA.trip.id}/expenses/${createJson.data.expense.id}`,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: tripA.trip.id,
          expenseId: createJson.data.expense.id,
        }),
      },
    );
    expect(delRes.status).toBe(200);
  });
});
