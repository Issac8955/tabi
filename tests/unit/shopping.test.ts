import { describe, expect, it } from "vitest";
import {
  buildShoppingExpenseTitleAndNote,
  computeShoppingCurrencySummaries,
  inferDefaultShoppingCurrency,
  resolveShoppingConversionAmountMinor,
  resolveShoppingExpenseIsPersonal,
} from "@/lib/shopping";
import {
  convertShoppingItemToExpenseSchema,
  createShoppingItemSchema,
  updateShoppingItemSchema,
} from "@/lib/validations/shopping";

describe("shopping & proxy-buying domain helpers and Zod validation (unit)", () => {
  it("enforces locked Rule 6.1 default ownership for proxy-buying and personal shopping", () => {
    // Personal shopping item MUST always be converted as is_personal = true
    expect(
      resolveShoppingExpenseIsPersonal({
        scope: "personal",
        recipientName: null,
        requestedIsPersonal: false,
      }),
    ).toBe(true);

    // Shared item with recipientName defaults to is_personal = true
    expect(
      resolveShoppingExpenseIsPersonal({
        scope: "shared",
        recipientName: "阿妹",
      }),
    ).toBe(true);

    // Shared item with recipientName can explicitly opt into shared group expense
    expect(
      resolveShoppingExpenseIsPersonal({
        scope: "shared",
        recipientName: "阿妹",
        requestedIsPersonal: false,
      }),
    ).toBe(false);

    // Shared item without recipientName defaults to shared group expense (false)
    expect(
      resolveShoppingExpenseIsPersonal({
        scope: "shared",
        recipientName: "   ",
      }),
    ).toBe(false);
  });

  it("resolves conversion amount with fallback priority: override > actual > budget > null", () => {
    expect(
      resolveShoppingConversionAmountMinor({
        overrideAmountMinor: 4200,
        actualMinor: 4800,
        budgetMinor: 5000,
      }),
    ).toBe(4200);

    expect(
      resolveShoppingConversionAmountMinor({
        actualMinor: 4800,
        budgetMinor: 5000,
      }),
    ).toBe(4800);

    expect(
      resolveShoppingConversionAmountMinor({
        actualMinor: null,
        budgetMinor: 5000,
      }),
    ).toBe(5000);

    expect(
      resolveShoppingConversionAmountMinor({
        actualMinor: 0,
        budgetMinor: null,
      }),
    ).toBeNull();
  });

  it("builds expense title & notes, infers default currency, and summarizes currency totals", () => {
    expect(
      buildShoppingExpenseTitleAndNote({
        title: "合利他命 EX",
        quantity: 2,
        targetStore: "松本清",
        recipientName: "阿妹",
        taxFreeEligible: true,
        note: "270錠",
      }),
    ).toEqual({
      title: "合利他命 EX ×2",
      notes: "代購對象：阿妹 · 店舖：松本清 · 退稅適用 (Tax-Free) · 270錠",
    });

    expect(inferDefaultShoppingCurrency("Asia/Tokyo", "HKD")).toBe("JPY");
    expect(inferDefaultShoppingCurrency("Australia/Sydney", "HKD")).toBe("HKD");

    expect(
      computeShoppingCurrencySummaries([
        {
          currency: "jpy",
          budgetMinor: 5000,
          actualMinor: 4800,
          status: "purchased",
          taxFreeEligible: true,
        },
        {
          currency: "JPY",
          budgetMinor: 3000,
          actualMinor: null,
          status: "planned",
          taxFreeEligible: false,
        },
        {
          currency: "JPY",
          budgetMinor: 9999,
          actualMinor: 9999,
          status: "skipped",
          taxFreeEligible: false,
        },
      ]),
    ).toEqual([
      {
        currency: "JPY",
        budgetTotalMinor: 8000,
        actualTotalMinor: 4800,
        itemCount: 2,
        purchasedCount: 1,
        taxFreeCount: 1,
      },
    ]);
  });

  it("validates shopping CRUD & conversion Zod schemas", () => {
    const valid = createShoppingItemSchema.safeParse({
      scope: "shared",
      title: "  自駕遊零食飲品  ",
      targetStore: "  7-Eleven  ",
      recipientName: "  ",
      currency: " jpy ",
      budgetMinor: 2000,
      actualMinor: null,
      quantity: 3,
      taxFreeEligible: false,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.title).toBe("自駕遊零食飲品");
      expect(valid.data.currency).toBe("JPY");
      expect(valid.data.recipientName).toBeNull();
    }

    expect(updateShoppingItemSchema.safeParse({}).success).toBe(false);
    const partialUpdate = updateShoppingItemSchema.parse({
      status: "purchased",
    });
    expect(partialUpdate.status).toBe("purchased");
    expect(partialUpdate.targetStore).toBeUndefined();
    expect(partialUpdate.actualMinor).toBeUndefined();
    expect(partialUpdate.note).toBeUndefined();
    expect(
      createShoppingItemSchema.safeParse({
        title: "無效數量",
        currency: "JPY",
        quantity: 0,
      }).success,
    ).toBe(false);

    expect(
      convertShoppingItemToExpenseSchema.safeParse({
        amountMinor: 0,
      }).success,
    ).toBe(false);
  });
});
