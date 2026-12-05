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
  tripExchangeRates,
  tripExpenseSplits,
  tripExpenses,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { AppError } from "@/services/errors";
import {
  createExpense,
  deleteExpense,
  getTripExpensesOverview,
  updateExpense,
  upsertTripExchangeRate,
} from "@/services/expenses";
import { createItineraryItem } from "@/services/itinerary";
import { createTrip, updateTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("Expenses & Settlement service invariants (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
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

  async function createTestUser(name: string) {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        id: createId(),
        name,
        email: `exp-svc-${createId()}@example.com`,
        emailVerified: true,
      })
      .returning();
    createdUserIds.push(created!.id);
    return created!;
  }

  it("persists multi-currency expenses, auto-saves FX rate snapshot, updates, deletes, and computes exact settlement", async () => {
    const owner = await createTestUser("Owner");
    const editor = await createTestUser("Editor");
    const viewer = await createTestUser("Viewer");

    const { trip, days } = await createTrip(owner.id, {
      title: "東京春旅記帳",
      destination: "東京",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    const item = await createItineraryItem(owner.id, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "築地壽司大",
    });

    // 1. Foreign currency equal expense (3000 JPY @ 0.0523 -> 15690 HKD minor = HKD 156.90)
    const exp1 = await createExpense(editor.id, trip.id, {
      title: "築地早餐",
      category: "food",
      expenseDate: "2026-04-01",
      itineraryItemId: item.id,
      paidByUserId: owner.id,
      currency: "JPY",
      amountMinor: 3000,
      exchangeRateMicros: 52300,
      splitMode: "equal",
      splits: [{ userId: owner.id }, { userId: editor.id }, { userId: viewer.id }],
      saveExchangeRate: true,
      notes: "  早起排隊  ",
    });

    expect(exp1.baseAmountMinor).toBe(15690);
    expect(exp1.splits.reduce((s, r) => s + r.shareMinor, 0)).toBe(3000);
    expect(exp1.splits.reduce((s, r) => s + r.baseShareMinor, 0)).toBe(15690);

    // 2. Same-currency custom expense
    const exp2 = await createExpense(owner.id, trip.id, {
      title: "機場快線",
      category: "transit",
      expenseDate: "2026-04-01",
      paidByUserId: editor.id,
      currency: "HKD",
      amountMinor: 20000,
      splitMode: "custom",
      splits: [
        { userId: owner.id, shareMinor: 12000 },
        { userId: editor.id, shareMinor: 8000 },
      ],
    });
    expect(exp2.baseAmountMinor).toBe(20000);

    // Overview & settlement check
    const overview = await getTripExpensesOverview(viewer.id, trip.id);
    expect(overview.totalBaseMinor).toBe(35690);
    expect(overview.exchangeRates).toHaveLength(1);
    expect(overview.exchangeRates[0]?.currency).toBe("JPY");
    expect(overview.exchangeRates[0]?.rateToBaseMicros).toBe(52300);

    // Check net balances sum to 0 and transfers settle them to 0
    const netMap = new Map(
      overview.settlement.balances.map((b) => [b.userId, b.netMinor]),
    );
    expect(
      overview.settlement.balances.reduce((sum, b) => sum + b.netMinor, 0),
    ).toBe(0);

    for (const transfer of overview.settlement.transfers) {
      netMap.set(
        transfer.fromUserId,
        (netMap.get(transfer.fromUserId) ?? 0) + transfer.amountMinor,
      );
      netMap.set(
        transfer.toUserId,
        (netMap.get(transfer.toUserId) ?? 0) - transfer.amountMinor,
      );
    }
    for (const net of netMap.values()) {
      expect(net).toBe(0);
    }

    // 3. Upsert FX rate manually & update expense reusing saved FX rate
    await upsertTripExchangeRate(editor.id, trip.id, {
      currency: "JPY",
      rateToBaseMicros: 53000,
    });

    const updated = await updateExpense(owner.id, trip.id, exp1.id, {
      title: "築地早餐升級",
      category: "food",
      expenseDate: "2026-04-01",
      itineraryItemId: null,
      paidByUserId: owner.id,
      currency: "JPY",
      amountMinor: 4000,
      splitMode: "equal",
      splits: [{ userId: owner.id }, { userId: editor.id }],
    });
    expect(updated.exchangeRateMicros).toBe(53000);
    expect(updated.baseAmountMinor).toBe(21200);
    expect(updated.splits).toHaveLength(2);

    // 4. Delete expense
    await deleteExpense(editor.id, trip.id, exp2.id);
    const afterDelete = await getTripExpensesOverview(owner.id, trip.id);
    expect(afterDelete.expenses).toHaveLength(1);
    expect(afterDelete.totalBaseMinor).toBe(21200);
  });

  it("blocks changing trip.baseCurrency once expenses exist, while allowing change when empty", async () => {
    const owner = await createTestUser("Currency Owner");
    const { trip } = await createTrip(owner.id, {
      title: "換幣測試",
      destination: "大阪",
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    // No expenses yet -> changing baseCurrency succeeds
    const changed = await updateTrip(owner.id, trip.id, {
      title: "換幣測試",
      destination: "大阪",
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "TWD",
    });
    expect(changed.trip.baseCurrency).toBe("TWD");

    await createExpense(owner.id, trip.id, {
      title: "章魚燒",
      category: "food",
      expenseDate: "2026-06-01",
      paidByUserId: owner.id,
      currency: "TWD",
      amountMinor: 15000,
      splitMode: "equal",
      splits: [{ userId: owner.id }],
    });

    // Now expenses exist -> changing baseCurrency fails with VALIDATION_ERROR
    await expect(
      updateTrip(owner.id, trip.id, {
        title: "換幣測試",
        destination: "大阪",
        startDate: "2026-06-01",
        endDate: "2026-06-02",
        timezone: "Asia/Tokyo",
        baseCurrency: "JPY",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" } satisfies Partial<AppError>);
  });

  it("enforces RBAC, anti-IDOR, and member validation", async () => {
    const owner = await createTestUser("Owner");
    const viewer = await createTestUser("Viewer");
    const outsider = await createTestUser("Outsider");

    const tripA = await createTrip(owner.id, {
      title: "旅程 A",
      destination: "台北",
      startDate: "2026-07-01",
      endDate: "2026-07-02",
      timezone: "Asia/Taipei",
      baseCurrency: "TWD",
    });
    const tripB = await createTrip(outsider.id, {
      title: "旅程 B",
      destination: "首爾",
      startDate: "2026-07-01",
      endDate: "2026-07-02",
      timezone: "Asia/Seoul",
      baseCurrency: "KRW",
    });
    createdTripIds.push(tripA.trip.id, tripB.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: tripA.trip.id,
      userId: viewer.id,
      role: "viewer",
    });

    const itemInB = await createItineraryItem(outsider.id, tripB.trip.id, {
      tripDayId: tripB.days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "明洞烤肉",
    });

    const expenseInB = await createExpense(outsider.id, tripB.trip.id, {
      title: "烤肉帳單",
      category: "food",
      expenseDate: "2026-07-01",
      paidByUserId: outsider.id,
      currency: "KRW",
      amountMinor: 50000,
      splitMode: "equal",
      splits: [{ userId: outsider.id }],
    });

    // Viewer write -> FORBIDDEN
    await expect(
      createExpense(viewer.id, tripA.trip.id, {
        title: "無權限記帳",
        category: "food",
        expenseDate: "2026-07-01",
        paidByUserId: viewer.id,
        currency: "TWD",
        amountMinor: 10000,
        splitMode: "equal",
        splits: [{ userId: viewer.id }],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Non-member -> NOT_FOUND
    await expect(
      getTripExpensesOverview(outsider.id, tripA.trip.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Cross-trip itineraryItemId -> NOT_FOUND
    await expect(
      createExpense(owner.id, tripA.trip.id, {
        title: "跨行程綁定",
        category: "food",
        expenseDate: "2026-07-01",
        itineraryItemId: itemInB.id,
        paidByUserId: owner.id,
        currency: "TWD",
        amountMinor: 10000,
        splitMode: "equal",
        splits: [{ userId: owner.id }],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Cross-trip expenseId -> NOT_FOUND
    await expect(
      deleteExpense(owner.id, tripA.trip.id, expenseInB.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Outsider in paidByUserId or splits -> VALIDATION_ERROR
    await expect(
      createExpense(owner.id, tripA.trip.id, {
        title: "非成員分攤",
        category: "food",
        expenseDate: "2026-07-01",
        paidByUserId: owner.id,
        currency: "TWD",
        amountMinor: 10000,
        splitMode: "equal",
        splits: [{ userId: owner.id }, { userId: outsider.id }],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" } satisfies Partial<AppError>);
  });

  it("rolls back expense, splits, and exchange rate writes atomically when transaction fails", async () => {
    const owner = await createTestUser("Rollback Owner");
    const { trip } = await createTrip(owner.id, {
      title: "Rollback 測試",
      destination: "京都",
      startDate: "2026-08-01",
      endDate: "2026-08-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    const realTransaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementation(async (callback) => {
      return realTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated post-insert failure");
      });
    });

    await expect(
      createExpense(owner.id, trip.id, {
        title: "應被回滾的支出",
        category: "food",
        expenseDate: "2026-08-01",
        paidByUserId: owner.id,
        currency: "JPY",
        amountMinor: 2000,
        exchangeRateMicros: 52000,
        splitMode: "equal",
        splits: [{ userId: owner.id }],
        saveExchangeRate: true,
      }),
    ).rejects.toThrow("Simulated post-insert failure");

    const [expensesRows, splitRows, rateRows] = await Promise.all([
      db
        .select()
        .from(tripExpenses)
        .where(eq(tripExpenses.tripId, trip.id)),
      db
        .select()
        .from(tripExpenseSplits)
        .where(eq(tripExpenseSplits.tripId, trip.id)),
      db
        .select()
        .from(tripExchangeRates)
        .where(eq(tripExchangeRates.tripId, trip.id)),
    ]);

    expect(expensesRows).toHaveLength(0);
    expect(splitRows).toHaveLength(0);
    expect(rateRows).toHaveLength(0);
  });
});
