import { describe, expect, it } from "vitest";
import { buildGroupExpensesCsv, sanitizeCsvCell } from "@/lib/csv";

describe("CSV export & formula injection protection (unit)", () => {
  it("neutralizes spreadsheet formula injection prefixes (=, +, -, @, tab, CR)", () => {
    expect(sanitizeCsvCell("=SUM(A1:A10)")).toBe("'=SUM(A1:A10)");
    expect(sanitizeCsvCell("+12345")).toBe("'+12345");
    expect(sanitizeCsvCell("-12345")).toBe("'-12345");
    expect(sanitizeCsvCell("@cmd|' /C calc'!A0")).toBe("'@cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("  =1+1")).toBe("'  =1+1");
    expect(sanitizeCsvCell("\t=evil")).toBe("'\t=evil");
    expect(sanitizeCsvCell("\r=evil")).toBe('"\'\r=evil"');
    expect(sanitizeCsvCell("正常項目, 含逗號")).toBe('"正常項目, 含逗號"');
    expect(sanitizeCsvCell('雙引號 "測試"')).toBe('"雙引號 ""測試"""');
  });

  it("prepends UTF-8 BOM, excludes isPersonal expenses, and preserves formatted totals", () => {
    const csv = buildGroupExpensesCsv({
      baseCurrency: "HKD",
      expenses: [
        {
          id: "exp_group",
          expenseDate: "2026-12-09",
          title: "=SUM(1+1) 拉麵",
          category: "food",
          currency: "JPY",
          amountMinor: 3000,
          taxOrServiceMinor: 300,
          grandTotalMinor: 3300,
          isPersonal: false,
          splitMode: "ratio",
          effectiveFxRate: 0.05,
          effectiveFxSource: "locked",
          rateUnavailable: false,
          baseAmountMinor: 16500,
          payers: [{ userName: "Alice", amountMinor: 3300 }],
          splits: [
            { userName: "Alice", shareMinor: 2200 },
            { userName: "Bob", shareMinor: 1100 },
          ],
          notes: "+note",
        },
        {
          id: "exp_personal",
          expenseDate: "2026-12-09",
          title: "私密伴手禮不應匯出",
          category: "shopping",
          currency: "JPY",
          amountMinor: 5000,
          taxOrServiceMinor: 0,
          grandTotalMinor: 5000,
          isPersonal: true,
          splitMode: "equal",
          effectiveFxRate: 0.05,
          effectiveFxSource: "locked",
          rateUnavailable: false,
          baseAmountMinor: 25000,
          payers: [{ userName: "Alice", amountMinor: 5000 }],
          splits: [{ userName: "Alice", shareMinor: 5000 }],
          notes: null,
        },
      ],
    });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=SUM(1+1) 拉麵");
    expect(csv).toContain("'+note");
    expect(csv).toContain("3300");
    expect(csv).toContain("165.00");
    expect(csv).not.toContain("私密伴手禮不應匯出");
    expect(csv).not.toContain("exp_personal");
  });
});
