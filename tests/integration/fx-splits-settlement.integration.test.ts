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
  expensePayers,
  settlements,
  tripExpenseSplits,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { AppError } from "@/services/errors";
import {
  createExpense,
  createSettlement,
  deleteExpense,
  deleteSettlement,
  getExpenseById,
  getTripExpensesOverview,
  updateExpense,
} from "@/services/expenses";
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

describe("M2 PR #5: FX, multi-payer splits, personal isolation, per-currency settlements & CSV export (integration)", () => {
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
    const email = `m2pr5-${createId()}@example.com`;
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

  it("handles multi-payer + tax + ratio split atomically and rejects mismatched totals with 400", async () => {
    const owner = await signUpTestUser("Owner Alice");
    const editor = await signUpTestUser("Editor Bob");
    const viewer = await signUpTestUser("Viewer Carol");

    const { trip } = await createTrip(owner.userId, {
      title: "東京財務實測",
      destination: "東京",
      startDate: "2026-12-09",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    await updateTripFinanceSettings(owner.userId, trip.id, {
      lockedFxRates: { JPY: 0.05 },
      budgetLimitMinor: 100000, // HKD 1,000.00
    });

    // Multi-payer (Alice 4000 + Bob 1500 = 5500) + tax 500 + ratio 2:1:1
    const created = await createExpense(owner.userId, trip.id, {
      title: "燒肉大餐",
      category: "food",
      expenseDate: "2026-12-09",
      currency: "JPY",
      amountMinor: 5000,
      taxOrServiceMinor: 500,
      payers: [
        { userId: owner.userId, amountMinor: 4000 },
        { userId: editor.userId, amountMinor: 1500 },
      ],
      splitMode: "ratio",
      splits: [
        { userId: owner.userId, weight: 2 },
        { userId: editor.userId, weight: 1 },
        { userId: viewer.userId, weight: 1 },
      ],
    });

    expect(created.grandTotalMinor).toBe(5500);
    expect(created.baseAmountMinor).toBe(27500); // 5500 * 0.05 = 275 HKD
    expect(created.payers).toHaveLength(2);
    const createdSplitByUser = new Map(
      created.splits.map((s) => [s.userId, s.shareMinor]),
    );
    expect(createdSplitByUser.get(owner.userId)).toBe(2750);
    expect(createdSplitByUser.get(editor.userId)).toBe(1375);
    expect(createdSplitByUser.get(viewer.userId)).toBe(1375);

    const payerRows = await db
      .select()
      .from(expensePayers)
      .where(eq(expensePayers.expenseId, created.id));
    expect(payerRows).toHaveLength(2);

    // Update expense with single-expense override rate & new exact shares
    const updated = await updateExpense(editor.userId, trip.id, created.id, {
      title: "燒肉大餐（含酒水）",
      category: "food",
      expenseDate: "2026-12-09",
      currency: "JPY",
      amountMinor: 6000,
      taxOrServiceMinor: 600,
      exchangeRateOverride: 0.06,
      saveExchangeRate: false,
      payers: [
        { userId: owner.userId, amountMinor: 5000 },
        { userId: editor.userId, amountMinor: 1600 },
      ],
      splitMode: "exact",
      splits: [
        { userId: owner.userId, shareMinor: 3000 },
        { userId: editor.userId, shareMinor: 2000 },
        { userId: viewer.userId, shareMinor: 1600 },
      ],
    });

    expect(updated.grandTotalMinor).toBe(6600);
    expect(updated.effectiveFxSource).toBe("override");
    expect(updated.baseAmountMinor).toBe(39600); // 6600 * 0.06 = 396 HKD

    // API POST with mismatched multi-payer sum -> 400
    const { POST: postExpense } = await import(
      "@/app/api/trips/[tripId]/expenses/route"
    );
    activeHeaders = owner.headers;
    const badRes = await postExpense(
      new Request(`http://localhost:3000/api/trips/${trip.id}/expenses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "墊付總和不符",
          category: "food",
          expenseDate: "2026-12-09",
          currency: "JPY",
          amountMinor: 5000,
          taxOrServiceMinor: 500,
          payers: [{ userId: owner.userId, amountMinor: 5000 }],
          splitMode: "equal",
          splits: [{ userId: owner.userId }, { userId: editor.userId }],
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(badRes.status).toBe(400);
  });

  it("computes per-currency settlements with partial repayments and dynamic over-settlement recalculation", async () => {
    const alice = await signUpTestUser("Alice");
    const bob = await signUpTestUser("Bob");

    const { trip } = await createTrip(alice.userId, {
      title: "大阪銷帳測試",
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
      userId: bob.userId,
      role: "editor",
    });

    await updateTripFinanceSettings(alice.userId, trip.id, {
      lockedFxRates: { JPY: 0.05 },
    });

    // Alice pays 4000 JPY split equally -> Bob owes Alice 2000 JPY
    const jpyExpense = await createExpense(alice.userId, trip.id, {
      title: "章魚燒",
      category: "food",
      expenseDate: "2026-12-09",
      paidByUserId: alice.userId,
      currency: "JPY",
      amountMinor: 4000,
      splitMode: "equal",
      splits: [{ userId: alice.userId }, { userId: bob.userId }],
    });

    // Bob pays 100.00 HKD split equally -> Alice owes Bob 50.00 HKD
    await createExpense(bob.userId, trip.id, {
      title: "地鐵卡",
      category: "transit",
      expenseDate: "2026-12-09",
      paidByUserId: bob.userId,
      currency: "HKD",
      amountMinor: 10000,
      splitMode: "equal",
      splits: [{ userId: alice.userId }, { userId: bob.userId }],
    });

    // Bob partially repays 1200 JPY -> remaining JPY debt is 800 JPY
    const repayment = await createSettlement(bob.userId, trip.id, {
      fromUserId: bob.userId,
      toUserId: alice.userId,
      amountMinor: 1200,
      currency: "JPY",
      note: "現金先還部分",
    });

    const overview1 = await getTripExpensesOverview(alice.userId, trip.id);
    const jpyGroup1 = overview1.currencySettlements.find(
      (g) => g.currency === "JPY",
    )!;
    const hkdGroup1 = overview1.currencySettlements.find(
      (g) => g.currency === "HKD",
    )!;

    expect(jpyGroup1.isOverSettled).toBe(false);
    expect(jpyGroup1.transfers).toHaveLength(1);
    expect(jpyGroup1.transfers[0]).toMatchObject({
      fromUserId: bob.userId,
      toUserId: alice.userId,
      amountMinor: 800,
    });
    expect(hkdGroup1.transfers[0]).toMatchObject({
      fromUserId: alice.userId,
      toUserId: bob.userId,
      amountMinor: 5000,
    });

    // Now Alice edits the old JPY expense down to 2000 JPY (Bob share 1000 < repaid 1200) -> over-settled!
    await updateExpense(alice.userId, trip.id, jpyExpense.id, {
      title: "章魚燒（更正）",
      category: "food",
      expenseDate: "2026-12-09",
      paidByUserId: alice.userId,
      currency: "JPY",
      amountMinor: 2000,
      splitMode: "equal",
      splits: [{ userId: alice.userId }, { userId: bob.userId }],
    });

    const overview2 = await getTripExpensesOverview(alice.userId, trip.id);
    const jpyGroup2 = overview2.currencySettlements.find(
      (g) => g.currency === "JPY",
    )!;
    expect(jpyGroup2.isOverSettled).toBe(true);
    expect(jpyGroup2.transfers[0]).toMatchObject({
      fromUserId: alice.userId,
      toUserId: bob.userId,
      amountMinor: 200,
    });

    // Clean up settlement via service
    await deleteSettlement(alice.userId, trip.id, repayment.id);
    const rowsAfterDel = await db
      .select()
      .from(settlements)
      .where(eq(settlements.tripId, trip.id));
    expect(rowsAfterDel).toHaveLength(0);
  });

  it("enforces strict 404 anti-IDOR isolation on is_personal expenses even against trip owner, and excludes them from group settlement & CSV", async () => {
    const owner = await signUpTestUser("Trip Owner");
    const editor = await signUpTestUser("Trip Editor");
    const viewer = await signUpTestUser("Trip Viewer");
    const outsider = await signUpTestUser("Trip Outsider");

    const { trip } = await createTrip(owner.userId, {
      title: "個人隱私測試",
      destination: "京都",
      startDate: "2026-12-09",
      endDate: "2026-12-10",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // Editor creates a shared expense with formula-injection title & a private personal expense
    const sharedExp = await createExpense(editor.userId, trip.id, {
      title: "=SUM(1+1) 抹茶甜點",
      category: "food",
      expenseDate: "2026-12-09",
      paidByUserId: editor.userId,
      currency: "HKD",
      amountMinor: 10000,
      splitMode: "equal",
      splits: [{ userId: owner.userId }, { userId: editor.userId }],
      notes: "+123",
    });

    const personalExp = await createExpense(editor.userId, trip.id, {
      title: "編輯者私密紀念品",
      category: "shopping",
      expenseDate: "2026-12-09",
      isPersonal: true,
      currency: "HKD",
      amountMinor: 50000,
    });

    // Editor sees both; personal total reflects 50.00 shared + 500.00 personal = 550.00 HKD
    const editorOverview = await getTripExpensesOverview(editor.userId, trip.id);
    expect(editorOverview.expenses.map((e) => e.id)).toContain(personalExp.id);
    expect(editorOverview.analytics.groupTotalBaseMinor).toBe(10000);
    expect(editorOverview.analytics.mySharedPortionBaseMinor).toBe(5000);
    expect(editorOverview.analytics.myPersonalPortionBaseMinor).toBe(50000);
    expect(editorOverview.analytics.myTotalBaseMinor).toBe(55000);

    // Owner cannot see editor's is_personal expense in overview or single GET/PATCH/DELETE -> 404
    const ownerOverview = await getTripExpensesOverview(owner.userId, trip.id);
    expect(ownerOverview.expenses.map((e) => e.id)).toEqual([sharedExp.id]);
    expect(ownerOverview.analytics.groupTotalBaseMinor).toBe(10000);
    expect(ownerOverview.analytics.myPersonalPortionBaseMinor).toBe(0);

    await expect(
      getExpenseById(owner.userId, trip.id, personalExp.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    await expect(
      deleteExpense(owner.userId, trip.id, personalExp.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // API route level checks
    const {
      GET: getExpenseRoute,
      PATCH: patchExpenseRoute,
      DELETE: deleteExpenseRoute,
    } = await import("@/app/api/trips/[tripId]/expenses/[expenseId]/route");
    const { GET: exportCsvRoute } = await import(
      "@/app/api/trips/[tripId]/expenses/export.csv/route"
    );
    const { PATCH: patchTripRoute } = await import(
      "@/app/api/trips/[tripId]/route"
    );
    const { POST: postSettlementRoute } = await import(
      "@/app/api/trips/[tripId]/settlements/route"
    );
    const { GET: getFxRoute } = await import(
      "@/app/api/trips/[tripId]/fx-rates/route"
    );

    // Owner querying/modifying/deleting Editor's personal expense -> 404
    activeHeaders = owner.headers;
    expect(
      (
        await getExpenseRoute(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/expenses/${personalExp.id}`,
          ),
          { params: Promise.resolve({ tripId: trip.id, expenseId: personalExp.id }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await patchExpenseRoute(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/expenses/${personalExp.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                title: "偷窺修改",
                category: "food",
                expenseDate: "2026-12-09",
                isPersonal: true,
                currency: "HKD",
                amountMinor: 100,
              }),
            },
          ),
          { params: Promise.resolve({ tripId: trip.id, expenseId: personalExp.id }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await deleteExpenseRoute(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/expenses/${personalExp.id}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId: trip.id, expenseId: personalExp.id }) },
        )
      ).status,
    ).toBe(404);

    // CSV export excludes personal expense & escapes formula injection
    activeHeaders = editor.headers;
    const csvRes = await exportCsvRoute(
      new Request(
        `http://localhost:3000/api/trips/${trip.id}/expenses/export.csv`,
      ),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvBuffer = new Uint8Array(await csvRes.arrayBuffer());
    expect(Array.from(csvBuffer.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      csvBuffer,
    );
    expect(csvText.startsWith("\uFEFF")).toBe(true);
    expect(csvText).toContain("'=SUM(1+1) 抹茶甜點");
    expect(csvText).toContain("'+123");
    expect(csvText).not.toContain("編輯者私密紀念品");

    // Viewer finance settings PATCH & settlements POST -> 403; FX GET -> 200
    activeHeaders = viewer.headers;
    expect(
      (
        await patchTripRoute(
          new Request(`http://localhost:3000/api/trips/${trip.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ budgetLimitMinor: 999 }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await postSettlementRoute(
          new Request(`http://localhost:3000/api/trips/${trip.id}/settlements`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              fromUserId: owner.userId,
              toUserId: editor.userId,
              amountMinor: 100,
              currency: "HKD",
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    const viewerFxRes = await getFxRoute(
      new Request(`http://localhost:3000/api/trips/${trip.id}/fx-rates`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(viewerFxRes.status).toBe(200);

    // Outsider -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await getFxRoute(
          new Request(`http://localhost:3000/api/trips/${trip.id}/fx-rates`),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await exportCsvRoute(
          new Request(
            `http://localhost:3000/api/trips/${trip.id}/expenses/export.csv`,
          ),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    // Ensure trip_expense_splits row for personal expense only belongs to creator
    const personalSplits = await db
      .select()
      .from(tripExpenseSplits)
      .where(eq(tripExpenseSplits.expenseId, personalExp.id));
    expect(personalSplits).toHaveLength(1);
    expect(personalSplits[0]?.userId).toBe(editor.userId);
  });
});
