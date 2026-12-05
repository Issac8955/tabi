import { describe, expect, it } from "vitest";
import {
  convertToBaseMinor,
  EXCHANGE_RATE_SCALE,
  formatExchangeRateMicros,
  formatMinorAmount,
  formatMinorNumeric,
  getCurrencyExponent,
  parseExchangeRateToMicros,
  parseMajorAmountToMinor,
} from "@/lib/money";

describe("money & multi-currency minor-unit helpers", () => {
  it("resolves ISO-like minor unit exponents (0 for JPY/KRW, 2 for HKD/TWD/USD/EUR)", () => {
    expect(getCurrencyExponent("JPY")).toBe(0);
    expect(getCurrencyExponent("jpy")).toBe(0);
    expect(getCurrencyExponent("KRW")).toBe(0);
    expect(getCurrencyExponent("HKD")).toBe(2);
    expect(getCurrencyExponent("TWD")).toBe(2);
    expect(getCurrencyExponent("USD")).toBe(2);
    expect(getCurrencyExponent("EUR")).toBe(2);
  });

  it("parses major-unit amount strings into integer minor units accurately", () => {
    expect(parseMajorAmountToMinor("1500", "JPY")).toBe(1500);
    expect(parseMajorAmountToMinor(" 1500 ", "JPY")).toBe(1500);
    expect(parseMajorAmountToMinor("128.5", "HKD")).toBe(12850);
    expect(parseMajorAmountToMinor("128.50", "HKD")).toBe(12850);
    expect(parseMajorAmountToMinor("128", "HKD")).toBe(12800);
    expect(parseMajorAmountToMinor("0.05", "USD")).toBe(5);

    // Rejects excess decimals, zero, negatives, non-numeric
    expect(parseMajorAmountToMinor("100.5", "JPY")).toBeNull();
    expect(parseMajorAmountToMinor("10.123", "HKD")).toBeNull();
    expect(parseMajorAmountToMinor("0", "HKD")).toBeNull();
    expect(parseMajorAmountToMinor("0.00", "HKD")).toBeNull();
    expect(parseMajorAmountToMinor("-5", "HKD")).toBeNull();
    expect(parseMajorAmountToMinor("abc", "HKD")).toBeNull();
    expect(parseMajorAmountToMinor("", "HKD")).toBeNull();
  });

  it("parses exchange rate strings into integer micros (10^6)", () => {
    expect(parseExchangeRateToMicros("0.0523")).toBe(52300);
    expect(parseExchangeRateToMicros("1")).toBe(EXCHANGE_RATE_SCALE);
    expect(parseExchangeRateToMicros("1.00")).toBe(EXCHANGE_RATE_SCALE);
    expect(parseExchangeRateToMicros("19.25")).toBe(19250000);
    expect(parseExchangeRateToMicros("0.000001")).toBe(1);

    expect(parseExchangeRateToMicros("0")).toBeNull();
    expect(parseExchangeRateToMicros("-1")).toBeNull();
    expect(parseExchangeRateToMicros("0.1234567")).toBeNull();
    expect(parseExchangeRateToMicros("abc")).toBeNull();
  });

  it("converts between zero-decimal and two-decimal currencies using BigInt without float drift", () => {
    // 1000 JPY * 0.0523 HKD/JPY = 52.30 HKD = 5230 HKD minor
    expect(convertToBaseMinor(1000, "JPY", "HKD", 52300)).toBe(5230);

    // 100.00 HKD (10000 minor) * 19.25 JPY/HKD = 1925 JPY = 1925 JPY minor
    expect(convertToBaseMinor(10000, "HKD", "JPY", 19250000)).toBe(1925);

    // Same currency always returns identity amountMinor
    expect(convertToBaseMinor(12345, "HKD", "HKD", 999999)).toBe(12345);

    // Half-up rounding check: 1 JPY @ 0.05235 (52350 micros) = 5.235 HKD minor -> 5 HKD minor; 1 JPY @ 0.055 -> 6 HKD minor
    expect(convertToBaseMinor(1, "JPY", "HKD", 55000)).toBe(6);
  });

  it("formats minor amounts, plain numeric values, and exchange rates", () => {
    expect(formatMinorAmount(1500, "JPY")).toBe("JPY 1,500");
    expect(formatMinorAmount(12850, "HKD")).toBe("HKD 128.50");
    expect(formatMinorAmount(-505, "HKD")).toBe("-HKD 5.05");

    expect(formatMinorNumeric(1500, "JPY")).toBe("1500");
    expect(formatMinorNumeric(12850, "HKD")).toBe("128.50");
    expect(formatMinorNumeric(5, "USD")).toBe("0.05");

    expect(formatExchangeRateMicros(52300)).toBe("0.0523");
    expect(formatExchangeRateMicros(1000000)).toBe("1");
    expect(formatExchangeRateMicros(19250000)).toBe("19.25");
  });
});
