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
  shoppingItems,
  tripExpenses,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { AppError } from "@/services/errors";
import { deleteExpense, getTripExpensesOverview } from "@/services/expenses";
import {
  convertShoppingItemToExpense,
  createShoppingItem,
  deleteShoppingItem,
  getTripShoppingList,
  updateShoppingItem,
} from "@/services/shopping";
import { createTrip, updateTripFinanceSettings } from "@/services/trips";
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

describe("M2 PR #6: Shopping & proxy-buying tracker + idempotent expense conversion (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
    vi.restoreAllMocks();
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
    const email = `shop-int-${createId()}@example.com`;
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

  it("enforces strict 401/404/403 Anti-IDOR isolation on personal & shared shopping items", async () => {
    const owner = await signUpTestUser("Owner Alice");
    const editor = await signUpTestUser("Editor Bob");
    const viewer = await signUpTestUser("Viewer Carol");
    const outsider = await signUpTestUser("Outsider Dave");

    const { trip } = await createTrip(owner.userId, {
      title: "東京購物清單測試",
      destination: "東京",
      startDate: "2026-12-09",
      endDate: "2026-12-11",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // Editor creates a personal shopping item and a shared shopping item
    const editorPersonal = await createShoppingItem(editor.userId, trip.id, {
      scope: "personal",
      title: "編輯者的私密禮物",
      currency: "JPY",
      budgetMinor: 3000,
    });
    const sharedItem = await createShoppingItem(owner.userId, trip.id, {
      scope: "shared",
      title: "團隊零食箱",
      currency: "JPY",
      budgetMinor: 2000,
    });

    // Owner cannot see editor's personal item in list or access/mutate/convert it -> 404
    const ownerList = await getTripShoppingList(owner.userId, trip.id);
    expect(ownerList.items.map((i) => i.id)).toEqual([sharedItem.id]);

    await expect(
      updateShoppingItem(owner.userId, trip.id, editorPersonal.id, {
        title: "試圖修改他人私密購物",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      deleteShoppingItem(owner.userId, trip.id, editorPersonal.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      convertShoppingItemToExpense(owner.userId, trip.id, editorPersonal.id, {}),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Viewer can create their OWN personal item, but gets 403 on shared create/update/delete/convert
    const viewerPersonal = await createShoppingItem(viewer.userId, trip.id, {
      scope: "personal",
      title: "檢視者私人紀念品",
      currency: "JPY",
      actualMinor: 1500,
    });
    expect(viewerPersonal.scope).toBe("personal");

    // Viewer can convert their own personal item (forced isPersonal: true)
    const viewerConverted = await convertShoppingItemToExpense(
      viewer.userId,
      trip.id,
      viewerPersonal.id,
      { isPersonal: false }, // personal shopping MUST force isPersonal: true
    );
    expect(viewerConverted.expense.isPersonal).toBe(true);

    // REST API route status codes: 401, 404 (outsider & owner->personal), 403 (viewer->shared)
    const { GET: getShopping, POST: postShopping } = await import(
      "@/app/api/trips/[tripId]/shopping/route"
    );
    const { PATCH: patchShopping, DELETE: deleteShopping } = await import(
      "@/app/api/trips/[tripId]/shopping/[itemId]/route"
    );
    const { POST: postConvert } = await import(
      "@/app/api/trips/[tripId]/shopping/[itemId]/convert-to-expense/route"
    );

    activeHeaders = new Headers();
    expect(
      (
        await getShopping(
          new Request(`http://localhost:3000/api/trips/${trip.id}/shopping`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(401);

    activeHeaders = outsider.headers;
    expect(
      (
        await getShopping(
          new Request(`http://localhost:3000/api/trips/${trip.id}/shopping`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = owner.headers;
    expect(
      (
        await patchShopping(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/shopping/${editorPersonal.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ title: "x" }),
            },
          ),
          { params: Promise.resolve({ tripId: trip.id, itemId: editorPersonal.id }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await deleteShopping(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/shopping/${editorPersonal.id}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId: trip.id, itemId: editorPersonal.id }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await postConvert(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/shopping/${editorPersonal.id}/convert-to-expense`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId: trip.id, itemId: editorPersonal.id }) },
        )
      ).status,
    ).toBe(404);

    activeHeaders = viewer.headers;
    expect(
      (
        await postShopping(
          new Request(`http://localhost:3000/api/trips/${trip.id}/shopping`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              scope: "shared",
              title: "檢視者嘗試建共用",
              currency: "JPY",
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await postConvert(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/shopping/${sharedItem.id}/convert-to-expense`,
            { method: "POST" },
          ),
          { params: Promise.resolve({ tripId: trip.id, itemId: sharedItem.id }) },
        )
      ).status,
    ).toBe(403);
  });

  it("enforces idempotent conversion under concurrent Promise.all (409 Conflict), one-way snapshot, and ON DELETE SET NULL lifecycle", async () => {
    const owner = await signUpTestUser("Owner Alice");
    const editor = await signUpTestUser("Editor Bob");

    const { trip } = await createTrip(owner.userId, {
      title: "冪等入帳測試",
      destination: "大阪",
      startDate: "2026-12-09",
      endDate: "2026-12-10",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: editor.userId,
      role: "editor",
    });

    await updateTripFinanceSettings(owner.userId, trip.id, {
      lockedFxRates: { JPY: 0.05 },
    });

    // Item without amount -> 400
    const emptyAmtItem = await createShoppingItem(owner.userId, trip.id, {
      scope: "shared",
      title: "未填金額藥妝",
      recipientName: "阿妹",
      currency: "JPY",
      taxFreeEligible: true,
    });
    await expect(
      convertShoppingItemToExpense(owner.userId, trip.id, emptyAmtItem.id, {}),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Concurrent Promise.all conversion -> exactly one succeeds, second gets 409 CONFLICT
    const [r1, r2] = await Promise.allSettled([
      convertShoppingItemToExpense(owner.userId, trip.id, emptyAmtItem.id, {
        amountMinor: 5000,
      }),
      convertShoppingItemToExpense(owner.userId, trip.id, emptyAmtItem.id, {
        amountMinor: 5000,
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({
      code: "CONFLICT",
    } satisfies Partial<AppError>);

    const conversion = fulfilled[0]!.value;
    expect(conversion.item.status).toBe("purchased");
    expect(conversion.item.linkedExpenseId).toBe(conversion.expense.id);
    // Proxy-buying default Rule 6.1: recipientName present -> isPersonal: true
    expect(conversion.expense.isPersonal).toBe(true);
    expect(conversion.expense.amountMinor).toBe(5000);

    // Sequential duplicate via HTTP API -> 409
    const { POST: postConvert } = await import(
      "@/app/api/trips/[tripId]/shopping/[itemId]/convert-to-expense/route"
    );
    activeHeaders = owner.headers;
    const dupHttpRes = await postConvert(
      new Request(
        `http://localhost:3000/api/trips/${trip.id}/shopping/${emptyAmtItem.id}/convert-to-expense`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amountMinor: 5000 }),
        },
      ),
      { params: Promise.resolve({ tripId: trip.id, itemId: emptyAmtItem.id }) },
    );
    expect(dupHttpRes.status).toBe(409);

    // One-way snapshot check: updating shopping actualMinor does NOT touch linked expense
    await updateShoppingItem(owner.userId, trip.id, emptyAmtItem.id, {
      actualMinor: 9999,
    });
    const [expenseAfterShopEdit] = await db
      .select()
      .from(tripExpenses)
      .where(eq(tripExpenses.id, conversion.expense.id));
    expect(expenseAfterShopEdit?.amountMinor).toBe(5000);

    // Deleting linked expense triggers ON DELETE SET NULL, allowing clean re-conversion
    await deleteExpense(owner.userId, trip.id, conversion.expense.id);
    const [itemAfterExpenseDelete] = await db
      .select()
      .from(shoppingItems)
      .where(eq(shoppingItems.id, emptyAmtItem.id));
    expect(itemAfterExpenseDelete?.linkedExpenseId).toBeNull();

    // Re-convert as explicit shared group expense (isPersonal: false)
    const reconverted = await convertShoppingItemToExpense(
      owner.userId,
      trip.id,
      emptyAmtItem.id,
      { amountMinor: 6000, isPersonal: false },
    );
    expect(reconverted.expense.isPersonal).toBe(false);
    expect(reconverted.expense.amountMinor).toBe(6000);

    const overview = await getTripExpensesOverview(editor.userId, trip.id);
    expect(overview.expenses).toHaveLength(1);
    expect(overview.currencySettlements[0]?.transfers[0]?.amountMinor).toBe(
      3000,
    );
  });
});
