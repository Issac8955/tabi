import { describe, expect, it } from "vitest";
import {
  createExpenseSchema,
  updateExpenseSchema,
  upsertExchangeRateSchema,
} from "@/lib/validations/expense";

describe("expense & exchange rate Zod validation schemas", () => {
  it("accepts valid equal expense input and normalizes uppercase currency & blank strings", () => {
    const parsed = createExpenseSchema.safeParse({
      title: "  築地海鮮丼  ",
      category: "food",
      expenseDate: "2026-05-01",
      itineraryItemId: "  ",
      paidByUserId: "user_1",
      currency: " jpy ",
      amountMinor: 4500,
      exchangeRateMicros: 52300,
      splitMode: "equal",
      splits: [{ userId: "user_1" }, { userId: "user_2" }],
      notes: "   ",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.title).toBe("築地海鮮丼");
      expect(parsed.data.currency).toBe("JPY");
      expect(parsed.data.itineraryItemId).toBeNull();
      expect(parsed.data.notes).toBeNull();
      expect(parsed.data.saveExchangeRate).toBe(true);
    }
  });

  it("accepts valid custom splits summing to amountMinor and rejects mismatches or duplicates", () => {
    expect(
      updateExpenseSchema.safeParse({
        title: "機場快線",
        category: "transit",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 20000,
        exchangeRateMicros: 1_000_000,
        splitMode: "custom",
        splits: [
          { userId: "user_1", shareMinor: 12000 },
          { userId: "user_2", shareMinor: 8000 },
        ],
      }).success,
    ).toBe(true);

    // Sum mismatch -> false
    expect(
      createExpenseSchema.safeParse({
        title: "機場快線",
        category: "transit",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 20000,
        splitMode: "custom",
        splits: [
          { userId: "user_1", shareMinor: 12000 },
          { userId: "user_2", shareMinor: 7000 },
        ],
      }).success,
    ).toBe(false);

    // Missing shareMinor in custom mode -> false
    expect(
      createExpenseSchema.safeParse({
        title: "機場快線",
        category: "transit",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 20000,
        splitMode: "custom",
        splits: [{ userId: "user_1" }],
      }).success,
    ).toBe(false);

    // Duplicate userId -> false
    expect(
      createExpenseSchema.safeParse({
        title: "晚餐",
        category: "food",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 1000,
        splitMode: "equal",
        splits: [{ userId: "user_1" }, { userId: "user_1" }],
      }).success,
    ).toBe(false);
  });

  it("rejects invalid amounts, dates, currencies, and exchange rates", () => {
    expect(
      createExpenseSchema.safeParse({
        title: "免費",
        category: "other",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 0,
        splitMode: "equal",
        splits: [{ userId: "user_1" }],
      }).success,
    ).toBe(false);

    expect(
      createExpenseSchema.safeParse({
        title: "非整數",
        category: "other",
        expenseDate: "2026-05-01",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 100.5,
        splitMode: "equal",
        splits: [{ userId: "user_1" }],
      }).success,
    ).toBe(false);

    expect(
      createExpenseSchema.safeParse({
        title: "壞日期",
        category: "other",
        expenseDate: "2026-02-30",
        paidByUserId: "user_1",
        currency: "HKD",
        amountMinor: 100,
        splitMode: "equal",
        splits: [{ userId: "user_1" }],
      }).success,
    ).toBe(false);

    expect(
      upsertExchangeRateSchema.safeParse({
        currency: "jpy",
        rateToBaseMicros: 52300,
      }).success,
    ).toBe(true);

    expect(
      upsertExchangeRateSchema.safeParse({
        currency: "JP",
        rateToBaseMicros: 52300,
      }).success,
    ).toBe(false);

    expect(
      upsertExchangeRateSchema.safeParse({
        currency: "JPY",
        rateToBaseMicros: 0,
      }).success,
    ).toBe(false);
  });
});
