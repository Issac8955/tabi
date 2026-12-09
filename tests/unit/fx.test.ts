import { describe, expect, it, vi } from "vitest";
import {
  invertFrankfurterRates,
  resolveEffectiveFxRate,
  sanitizeLockedFxRates,
} from "@/lib/fx";
import {
  createInMemoryFxCache,
  fetchFrankfurterRates,
} from "@/services/fx";

describe("3-tier FX engine & Frankfurter proxy (unit)", () => {
  it("resolves FX rates strictly in priority: base > override > locked > live > unavailable", () => {
    const tripLockedRates = { JPY: 0.052, USD: 7.8 };
    const liveRatesToBase = { JPY: 0.05, EUR: 8.5 };

    // 1. Same as baseCurrency -> 1
    expect(
      resolveEffectiveFxRate({
        currency: "HKD",
        baseCurrency: "HKD",
        expenseOverrideRate: 0.99,
        tripLockedRates,
        liveRatesToBase,
      }),
    ).toEqual({
      rate: 1,
      rateMicros: 1_000_000,
      source: "base",
      rateUnavailable: false,
    });

    // 2. Expense override beats locked & live
    expect(
      resolveEffectiveFxRate({
        currency: "JPY",
        baseCurrency: "HKD",
        expenseOverrideRate: 0.055,
        tripLockedRates,
        liveRatesToBase,
      }),
    ).toEqual({
      rate: 0.055,
      rateMicros: 55_000,
      source: "override",
      rateUnavailable: false,
    });

    // 3. Trip locked beats live
    expect(
      resolveEffectiveFxRate({
        currency: "JPY",
        baseCurrency: "HKD",
        expenseOverrideRate: null,
        tripLockedRates,
        liveRatesToBase,
      }),
    ).toEqual({
      rate: 0.052,
      rateMicros: 52_000,
      source: "locked",
      rateUnavailable: false,
    });

    // 4. Live fallback when no override & no locked
    expect(
      resolveEffectiveFxRate({
        currency: "EUR",
        baseCurrency: "HKD",
        expenseOverrideRate: null,
        tripLockedRates,
        liveRatesToBase,
      }),
    ).toEqual({
      rate: 8.5,
      rateMicros: 8_500_000,
      source: "live",
      rateUnavailable: false,
    });

    // 5. Unavailable fallback -> rateUnavailable: true without throwing
    expect(
      resolveEffectiveFxRate({
        currency: "CHF",
        baseCurrency: "HKD",
        expenseOverrideRate: null,
        tripLockedRates,
        liveRatesToBase,
      }),
    ).toEqual({
      rate: null,
      rateMicros: null,
      source: "unavailable",
      rateUnavailable: true,
    });
  });

  it("inverts Frankfurter base->foreign rates into foreign->base and sanitizes locked rates", () => {
    // 1 HKD = 20 JPY => 1 JPY = 0.05 HKD
    const inverted = invertFrankfurterRates("HKD", {
      JPY: 20,
      USD: 0.128,
      HKD: 1,
      BAD: -5,
      ZERO: 0,
    });
    expect(inverted.JPY).toBeCloseTo(0.05, 8);
    expect(inverted.USD).toBeCloseTo(7.8125, 4);
    expect(inverted.HKD).toBeUndefined();
    expect(inverted.BAD).toBeUndefined();
    expect(inverted.ZERO).toBeUndefined();

    expect(
      sanitizeLockedFxRates(
        { jpy: 0.052, HKD: 1, bad: -1, "12": 1.5 },
        "HKD",
      ),
    ).toEqual({ JPY: 0.052 });
    expect(sanitizeLockedFxRates({ HKD: 1 }, "HKD")).toBeNull();
  });

  it("caches Frankfurter API responses and silently falls back to null on HTTP error or timeout", async () => {
    const cache = createInMemoryFxCache(10);
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          base: "HKD",
          date: "2026-12-09",
          rates: { JPY: 20, USD: 0.125 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const first = await fetchFrankfurterRates("hkd", {
      fetchFn: mockFetch,
      cache,
    });
    expect(first).not.toBeNull();
    expect(first?.base).toBe("HKD");
    expect(first?.ratesToBase.JPY).toBeCloseTo(0.05, 8);
    expect(first?.ratesToBase.USD).toBeCloseTo(8, 8);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]?.[0]).toBe(
      "https://api.frankfurter.dev/v1/latest?base=HKD",
    );

    // Second call hits 4h memory cache
    const second = await fetchFrankfurterRates("HKD", {
      fetchFn: mockFetch,
      cache,
    });
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Non-200 HTTP response silently returns null
    const freshCache = createInMemoryFxCache(10);
    const errFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Upstream down", { status: 503 }));
    expect(
      await fetchFrankfurterRates("HKD", {
        fetchFn: errFetch,
        cache: freshCache,
      }),
    ).toBeNull();

    // Timeout / abort silently returns null
    const abortFetch = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    expect(
      await fetchFrankfurterRates("HKD", {
        fetchFn: abortFetch,
        cache: freshCache,
        timeoutMs: 15,
      }),
    ).toBeNull();
  });
});
