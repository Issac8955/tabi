import { describe, expect, it } from "vitest";
import { computeWeightedAverageFxByPair } from "@/lib/fx-batches";
import {
  computePerCurrencySettlements,
  computeTripFinanceAnalytics,
} from "@/lib/settlement";
import { computeTaxFreeConversion } from "@/lib/tax-calculator";

describe("M3 PR #3: Cash Kitty accounting, weighted FX batches, tax calculator & analytics", () => {
  describe("Cash Kitty settlement accounting equivalence (3 mandatory scenarios)", () => {
    const members = [
      { userId: "u_a", userName: "Alice" },
      { userId: "u_b", userName: "Bob" },
      { userId: "u_c", userName: "Charlie" },
    ];

    it("Scenario 1: equal contributions with leftover balance refunds non-custodian cleanly", () => {
      // Alice (custodian) + Bob each put JPY 10,000 -> pool = JPY 20,000
      // Kitty spends JPY 12,000 split equally A & B (6,000 each) -> balance = JPY 8,000
      // Expected settlement: Alice refunds Bob JPY 4,000; sum(net) === 0
      const groups = computePerCurrencySettlements({
        members: members.slice(0, 2),
        baseCurrency: "HKD",
        kittyContributions: [
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_a",
            amountMinor: 10_000,
          },
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_b",
            amountMinor: 10_000,
          },
        ],
        expenses: [
          {
            currency: "JPY",
            amountMinor: 12_000,
            payers: [{ userId: "u_a", amountMinor: 12_000 }],
            splits: [
              { userId: "u_a", shareMinor: 6_000 },
              { userId: "u_b", shareMinor: 6_000 },
            ],
          },
        ],
        settlements: [],
      });

      const jpy = groups.find((g) => g.currency === "JPY")!;
      expect(jpy).toBeDefined();
      const sumNet = jpy.balances.reduce((acc, b) => acc + b.netMinor, 0);
      expect(sumNet).toBe(0);

      expect(jpy.transfers).toHaveLength(1);
      expect(jpy.transfers[0]).toMatchObject({
        fromUserId: "u_a",
        toUserId: "u_b",
        amountMinor: 4_000,
        currency: "JPY",
      });
    });

    it("Scenario 2: kitty overdraft reimburses custodian cleanly", () => {
      // Alice (custodian) + Bob each put JPY 10,000 -> pool = JPY 20,000
      // Kitty spends JPY 24,000 split equally A & B (12,000 each) -> overdraft -JPY 4,000
      // Expected settlement: Bob reimburses Alice JPY 2,000; sum(net) === 0
      const groups = computePerCurrencySettlements({
        members: members.slice(0, 2),
        baseCurrency: "HKD",
        kittyContributions: [
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_a",
            amountMinor: 10_000,
          },
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_b",
            amountMinor: 10_000,
          },
        ],
        expenses: [
          {
            currency: "JPY",
            amountMinor: 24_000,
            payers: [{ userId: "u_a", amountMinor: 24_000 }],
            splits: [
              { userId: "u_a", shareMinor: 12_000 },
              { userId: "u_b", shareMinor: 12_000 },
            ],
          },
        ],
        settlements: [],
      });

      const jpy = groups.find((g) => g.currency === "JPY")!;
      expect(jpy).toBeDefined();
      const sumNet = jpy.balances.reduce((acc, b) => acc + b.netMinor, 0);
      expect(sumNet).toBe(0);

      expect(jpy.transfers).toHaveLength(1);
      expect(jpy.transfers[0]).toMatchObject({
        fromUserId: "u_b",
        toUserId: "u_a",
        amountMinor: 2_000,
        currency: "JPY",
      });
    });

    it("Scenario 3: partial member consumption refunds contributing members accurately with zero-sum invariant", () => {
      // Alice (custodian), Bob, Charlie each contribute JPY 10,000 -> pool = JPY 30,000
      // Only Bob & Charlie consume JPY 10,000 (5,000 each; Alice share = 0)
      // Remaining balances: Alice holds pool; net B = +5,000, C = +5,000, A = -10,000
      // Expected settlement: Alice refunds Bob JPY 5,000 and Charlie JPY 5,000; sum(net) === 0
      const groups = computePerCurrencySettlements({
        members,
        baseCurrency: "HKD",
        kittyContributions: [
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_a",
            amountMinor: 10_000,
          },
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_b",
            amountMinor: 10_000,
          },
          {
            currency: "JPY",
            custodianUserId: "u_a",
            contributorUserId: "u_c",
            amountMinor: 10_000,
          },
        ],
        expenses: [
          {
            currency: "JPY",
            amountMinor: 10_000,
            payers: [{ userId: "u_a", amountMinor: 10_000 }],
            splits: [
              { userId: "u_b", shareMinor: 5_000 },
              { userId: "u_c", shareMinor: 5_000 },
            ],
          },
        ],
        settlements: [],
      });

      const jpy = groups.find((g) => g.currency === "JPY")!;
      expect(jpy).toBeDefined();
      const sumNet = jpy.balances.reduce((acc, b) => acc + b.netMinor, 0);
      expect(sumNet).toBe(0);

      expect(jpy.transfers).toHaveLength(2);
      expect(
        jpy.transfers.find((t) => t.toUserId === "u_b")?.amountMinor,
      ).toBe(5_000);
      expect(
        jpy.transfers.find((t) => t.toUserId === "u_c")?.amountMinor,
      ).toBe(5_000);
      expect(
        jpy.transfers.every((t) => t.fromUserId === "u_a"),
      ).toBe(true);
    });
  });

  describe("computeWeightedAverageFxByPair (BigInt precision)", () => {
    it("computes exact weighted average across zero-decimal and two-decimal pairs without float drift", () => {
      // HKD 500.00 (50000) -> JPY 10,000 (0.050)
      // HKD 520.00 (52000) -> JPY 10,000 (0.052)
      // Weighted total: HKD 1020.00 / JPY 20,000 = 0.051 exactly
      const summaries = computeWeightedAverageFxByPair([
        {
          baseCurrency: "HKD",
          targetCurrency: "JPY",
          baseAmountMinor: 50_000,
          targetAmountMinor: 10_000,
        },
        {
          baseCurrency: "HKD",
          targetCurrency: "JPY",
          baseAmountMinor: 52_000,
          targetAmountMinor: 10_000,
        },
      ]);

      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({
        baseCurrency: "HKD",
        targetCurrency: "JPY",
        batchCount: 2,
        totalBaseAmountMinor: 102_000,
        totalTargetAmountMinor: 20_000,
        weightedRate: 0.051,
        weightedRateMicros: 51_000,
      });
    });
  });

  describe("computeTaxFreeConversion", () => {
    it("applies JP 10% exemption when >= JPY 5,000 and warns below threshold", () => {
      const eligible = computeTaxFreeConversion({
        grossAmountMinor: 11_000,
        currency: "JPY",
        baseCurrency: "HKD",
        fxRate: 0.05,
        preset: "jp_10",
      });
      expect(eligible.meetsThreshold).toBe(true);
      expect(eligible.netForeignMinor).toBe(10_000);
      expect(eligible.taxSavedMinor).toBe(1_000);
      expect(eligible.convertedBaseMinor).toBe(50_000); // HKD 500.00

      const below = computeTaxFreeConversion({
        grossAmountMinor: 3_300,
        currency: "JPY",
        baseCurrency: "HKD",
        fxRate: 0.05,
        preset: "jp_10",
      });
      expect(below.meetsThreshold).toBe(false);
      expect(below.netForeignMinor).toBe(3_300);
      expect(below.taxSavedMinor).toBe(0);
    });

    it("supports KR 7% refund and custom discount rates", () => {
      const kr = computeTaxFreeConversion({
        grossAmountMinor: 100_000,
        currency: "KRW",
        baseCurrency: "HKD",
        fxRate: 0.0055,
        preset: "kr_7",
      });
      expect(kr.meetsThreshold).toBe(true);
      expect(kr.netForeignMinor).toBe(93_000);

      const custom = computeTaxFreeConversion({
        grossAmountMinor: 10_000,
        currency: "JPY",
        baseCurrency: "HKD",
        fxRate: 0.05,
        preset: "custom",
        customTaxPercent: 20,
      });
      expect(custom.netForeignMinor).toBe(8_000);
      expect(custom.convertedBaseMinor).toBe(40_000); // HKD 400.00
    });
  });

  describe("computeTripFinanceAnalytics (strict is_personal exclusion)", () => {
    it("excludes isPersonal expenses from groupByCategory, groupByDate, burn rate, and kitty ratio", () => {
      const analytics = computeTripFinanceAnalytics({
        currentUserId: "u_a",
        baseCurrency: "HKD",
        budgetLimitMinor: 200_000, // HKD 2,000.00
        tripStartDate: "2026-10-01",
        tripEndDate: "2026-10-04", // 4 days
        tripTimezone: "UTC",
        now: new Date("2026-10-02T12:00:00Z"), // Day 2 of 4 -> 3 remaining days including today
        expenses: [
          {
            currency: "HKD",
            category: "food",
            expenseDate: "2026-10-01",
            amountMinor: 40_000, // HKD 400 from kitty
            isPersonal: false,
            kittyId: "kitty_1",
            createdByUserId: "u_a",
            splits: [
              { userId: "u_a", shareMinor: 20_000 },
              { userId: "u_b", shareMinor: 20_000 },
            ],
          },
          {
            currency: "HKD",
            category: "shopping",
            expenseDate: "2026-10-02",
            amountMinor: 500_000, // HKD 5,000 personal shopping -> must NOT pollute group stats
            isPersonal: true,
            kittyId: null,
            createdByUserId: "u_a",
            splits: [{ userId: "u_a", shareMinor: 500_000 }],
          },
        ],
      });

      expect(analytics.groupTotalBaseMinor).toBe(40_000);
      expect(analytics.kittyGroupBaseMinor).toBe(40_000);
      expect(analytics.regularGroupBaseMinor).toBe(0);
      expect(analytics.kittySharePercent).toBe(100);
      expect(analytics.myPersonalPortionBaseMinor).toBe(500_000);
      expect(analytics.mySharedPortionBaseMinor).toBe(20_000);
      expect(analytics.myTotalBaseMinor).toBe(520_000);

      // Group category & daily charts contain ONLY the HKD 400.00 food expense (zero shopping!)
      expect(analytics.groupByCategory).toEqual([
        {
          category: "food",
          groupBaseMinor: 40_000,
          count: 1,
          groupPercent: 100,
        },
      ]);
      expect(analytics.groupByDate).toEqual([
        {
          date: "2026-10-01",
          groupBaseMinor: 40_000,
          count: 1,
        },
      ]);

      // Burn rate uses remaining group budget (200,000 - 40,000 = 160,000) / remaining days (3)
      expect(analytics.totalTripDays).toBe(4);
      expect(analytics.elapsedTripDays).toBe(2);
      expect(analytics.remainingTripDays).toBe(3);
      expect(analytics.dailyAverageSpentMinor).toBe(20_000);
      expect(analytics.remainingDailyBudgetMinor).toBe(53_333);
    });
  });
});
