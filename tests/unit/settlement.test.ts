import { describe, expect, it } from "vitest";
import {
  allocateBaseSplitsMinor,
  allocateEqualSplitMinor,
  allocateExpenseSplitsMinor,
  allocateRatioSplitMinor,
  computePerCurrencySettlements,
  computeTripFinanceAnalytics,
  computeTripSettlement,
} from "@/lib/settlement";

describe("expense split apportionment & minimum-transfer settlement", () => {
  it("allocates equal splits with deterministic remainder distribution summing to exact total", () => {
    expect(allocateEqualSplitMinor(100, 3)).toEqual([34, 33, 33]);
    expect(allocateEqualSplitMinor(1000, 4)).toEqual([250, 250, 250, 250]);
    expect(allocateEqualSplitMinor(5, 2)).toEqual([3, 2]);
  });

  it("apportions base currency shares proportionally via Hamilton largest remainder without drift", () => {
    // Total 3000 JPY divided equally [1000, 1000, 1000], base amount = 157 HKD minor
    const baseShares = allocateBaseSplitsMinor([1000, 1000, 1000], 157);
    expect(baseShares).toEqual([53, 52, 52]);
    expect(baseShares.reduce((a, b) => a + b, 0)).toBe(157);

    // Unequal shares [700, 200, 100] with odd base amount 999
    const customBase = allocateBaseSplitsMinor([700, 200, 100], 999);
    expect(customBase.reduce((a, b) => a + b, 0)).toBe(999);
    expect(customBase).toEqual([699, 200, 100]);
  });

  it("returns empty transfers when all balances are settled", () => {
    const settlement = computeTripSettlement({
      members: [
        { userId: "u1", userName: "Alice" },
        { userId: "u2", userName: "Bob" },
      ],
      expenses: [
        {
          paidByUserId: "u1",
          baseAmountMinor: 1000,
          splits: [
            { userId: "u1", baseShareMinor: 500 },
            { userId: "u2", baseShareMinor: 500 },
          ],
        },
        {
          paidByUserId: "u2",
          baseAmountMinor: 1000,
          splits: [
            { userId: "u1", baseShareMinor: 500 },
            { userId: "u2", baseShareMinor: 500 },
          ],
        },
      ],
    });

    expect(settlement.transfers).toEqual([]);
    expect(settlement.balances.every((b) => b.netMinor === 0)).toBe(true);
  });

  it("minimizes transfer count using exact-pair matching and clears every net balance", () => {
    // Net balances: u1: +5000, u2: +3000, u3: -5000, u4: -3000
    // Greedy alone could still pair 5000->5000, 3000->3000 (2 transfers); verify exact 2 transfers
    const settlement = computeTripSettlement({
      members: [
        { userId: "u1", userName: "Alice" },
        { userId: "u2", userName: "Bob" },
        { userId: "u3", userName: "Charlie" },
        { userId: "u4", userName: "Diana" },
      ],
      expenses: [
        {
          paidByUserId: "u1",
          baseAmountMinor: 8000,
          splits: [
            { userId: "u1", baseShareMinor: 3000 },
            { userId: "u3", baseShareMinor: 5000 },
          ],
        },
        {
          paidByUserId: "u2",
          baseAmountMinor: 3000,
          splits: [{ userId: "u4", baseShareMinor: 3000 }],
        },
      ],
    });

    expect(settlement.transfers).toHaveLength(2);
    expect(settlement.transfers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromUserId: "u3",
          toUserId: "u1",
          amountMinor: 5000,
        }),
        expect.objectContaining({
          fromUserId: "u4",
          toUserId: "u2",
          amountMinor: 3000,
        }),
      ]),
    );
  });

  it("supports uneven 3-person trips and historical non-member participants", () => {
    const settlement = computeTripSettlement({
      members: [
        { userId: "u1", userName: "Alice" },
        { userId: "u2", userName: "Bob" },
      ],
      extraUserNames: { u3: "Ex-Member" },
      expenses: [
        {
          paidByUserId: "u1",
          baseAmountMinor: 9001,
          splits: [
            { userId: "u1", baseShareMinor: 3001 },
            { userId: "u2", baseShareMinor: 3000 },
            { userId: "u3", baseShareMinor: 3000 },
          ],
        },
      ],
    });

    const netByUser = new Map(
      settlement.balances.map((b) => [b.userId, b.netMinor]),
    );
    expect(netByUser.get("u1")).toBe(6000);
    expect(netByUser.get("u2")).toBe(-3000);
    expect(netByUser.get("u3")).toBe(-3000);

    // Sum of net balances must be zero
    expect(
      settlement.balances.reduce((sum, b) => sum + b.netMinor, 0),
    ).toBe(0);

    // Applying all transfers must zero out every balance
    for (const transfer of settlement.transfers) {
      netByUser.set(
        transfer.fromUserId,
        (netByUser.get(transfer.fromUserId) ?? 0) + transfer.amountMinor,
      );
      netByUser.set(
        transfer.toUserId,
        (netByUser.get(transfer.toUserId) ?? 0) - transfer.amountMinor,
      );
    }

    for (const value of netByUser.values()) {
      expect(value).toBe(0);
    }
  });

  it("allocates ratio splits + tax deterministically for JPY (0-decimal) and HKD (2-decimal)", () => {
    // 1000 JPY + 100 tax = 1100 JPY across 2:1:1 => 550, 275, 275
    expect(
      allocateExpenseSplitsMinor({
        amountMinor: 1000,
        taxOrServiceMinor: 100,
        splitMode: "ratio",
        splits: [
          { userId: "u1", weight: 2 },
          { userId: "u2", weight: 1 },
          { userId: "u3", weight: 1 },
        ],
      }),
    ).toEqual([550, 275, 275]);

    // 1000 JPY + 1 tax = 1001 JPY across 1:1:1 -> remainder 2 goes to first two entries
    const oddRatio = allocateRatioSplitMinor(1001, [1, 1, 1]);
    expect(oddRatio).toEqual([334, 334, 333]);
    expect(oddRatio.reduce((a, b) => a + b, 0)).toBe(1001);

    // HKD 10.00 (1000 minor) + 1.00 tax (100 minor) across 2:1 -> 734, 366
    const hkdRatio = allocateExpenseSplitsMinor({
      amountMinor: 1000,
      taxOrServiceMinor: 100,
      splitMode: "ratio",
      splits: [
        { userId: "u1", weight: 2 },
        { userId: "u2", weight: 1 },
      ],
    });
    expect(hkdRatio).toEqual([734, 366]);
    expect(hkdRatio.reduce((a, b) => a + b, 0)).toBe(1100);
  });

  it("computes per-currency settlements deducting repayments, handles over-settlement reversal, and excludes isPersonal", () => {
    const members = [
      { userId: "u1", userName: "Alice" },
      { userId: "u2", userName: "Bob" },
    ];
    const expenses = [
      {
        currency: "JPY",
        amountMinor: 5000,
        taxOrServiceMinor: 500,
        isPersonal: false,
        payers: [
          { userId: "u1", amountMinor: 4000 },
          { userId: "u2", amountMinor: 1500 },
        ],
        splits: [
          { userId: "u1", shareMinor: 2750 },
          { userId: "u2", shareMinor: 2750 },
        ],
      },
      {
        currency: "HKD",
        amountMinor: 20000,
        taxOrServiceMinor: 0,
        isPersonal: false,
        payers: [{ userId: "u2", amountMinor: 20000 }],
        splits: [
          { userId: "u1", shareMinor: 10000 },
          { userId: "u2", shareMinor: 10000 },
        ],
      },
      {
        currency: "JPY",
        amountMinor: 9999,
        taxOrServiceMinor: 0,
        isPersonal: true,
        payers: [{ userId: "u1", amountMinor: 9999 }],
        splits: [{ userId: "u1", shareMinor: 9999 }],
      },
    ];

    // Bob owed Alice 1250 JPY; Bob repaid 800 JPY -> remaining 450 JPY.
    const groups = computePerCurrencySettlements({
      members,
      baseCurrency: "HKD",
      expenses,
      settlements: [
        {
          fromUserId: "u2",
          toUserId: "u1",
          amountMinor: 800,
          currency: "JPY",
        },
      ],
      lockedFxRates: { JPY: 0.05 },
    });

    expect(groups.map((g) => g.currency)).toEqual(["HKD", "JPY"]);

    const hkd = groups.find((g) => g.currency === "HKD")!;
    expect(hkd.totalMinor).toBe(20000);
    expect(hkd.isOverSettled).toBe(false);
    expect(hkd.transfers).toHaveLength(1);
    expect(hkd.transfers[0]).toMatchObject({
      fromUserId: "u1",
      toUserId: "u2",
      amountMinor: 10000,
    });

    const jpy = groups.find((g) => g.currency === "JPY")!;
    expect(jpy.totalMinor).toBe(5500); // personal 9999 excluded
    expect(jpy.isOverSettled).toBe(false);
    expect(jpy.transfers).toHaveLength(1);
    expect(jpy.transfers[0]).toMatchObject({
      fromUserId: "u2",
      toUserId: "u1",
      amountMinor: 450,
      referenceBaseMinor: 2250, // 450 * 0.05 = 22.50 HKD
    });

    // Now simulate over-settlement: Bob already paid 1500 JPY when net owed was 1250 -> Alice owes Bob 250 JPY
    const overGroups = computePerCurrencySettlements({
      members,
      baseCurrency: "HKD",
      expenses: [expenses[0]!],
      settlements: [
        {
          fromUserId: "u2",
          toUserId: "u1",
          amountMinor: 1500,
          currency: "JPY",
        },
      ],
      lockedFxRates: { JPY: 0.05 },
    });
    expect(overGroups[0]?.isOverSettled).toBe(true);
    expect(overGroups[0]?.transfers[0]).toMatchObject({
      fromUserId: "u1",
      toUserId: "u2",
      amountMinor: 250,
    });
  });

  it("computes group vs personal analytics using 3-tier FX without leaking other users' personal expenses", () => {
    const analytics = computeTripFinanceAnalytics({
      currentUserId: "u1",
      baseCurrency: "HKD",
      budgetLimitMinor: 100000, // HKD 1,000.00
      lockedFxRates: { JPY: 0.05 },
      liveRatesToBase: { USD: 7.8 },
      expenses: [
        {
          currency: "JPY",
          category: "food",
          expenseDate: "2026-12-09",
          amountMinor: 4000,
          taxOrServiceMinor: 0,
          isPersonal: false,
          createdByUserId: "u2",
          exchangeRateOverride: 0.06, // override beats locked 0.05 -> 240.00 HKD (24000)
          splits: [
            { userId: "u1", shareMinor: 2000 },
            { userId: "u2", shareMinor: 2000 },
          ],
        },
        {
          currency: "USD",
          category: "shopping",
          expenseDate: "2026-12-09",
          amountMinor: 1000, // 10.00 USD * 7.8 = 78.00 HKD (7800)
          taxOrServiceMinor: 0,
          isPersonal: true,
          createdByUserId: "u1",
          splits: [{ userId: "u1", shareMinor: 1000 }],
        },
        {
          currency: "CHF", // unavailable rate -> graceful warning, no throw
          category: "other",
          expenseDate: "2026-12-10",
          amountMinor: 5000,
          isPersonal: false,
          createdByUserId: "u1",
          splits: [{ userId: "u1", shareMinor: 5000 }],
        },
      ],
    });

    expect(analytics.groupTotalBaseMinor).toBe(24000);
    expect(analytics.mySharedPortionBaseMinor).toBe(12000);
    expect(analytics.myPersonalPortionBaseMinor).toBe(7800);
    expect(analytics.myTotalBaseMinor).toBe(19800);
    expect(analytics.budgetUsagePercent).toBe(24);
    expect(analytics.isOverBudget).toBe(false);
    expect(analytics.unconvertedCurrencies).toEqual(["CHF"]);
  });
});
