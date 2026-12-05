import { describe, expect, it } from "vitest";
import {
  allocateBaseSplitsMinor,
  allocateEqualSplitMinor,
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
});
