import { CATEGORY_META, type ItineraryCategory } from "@/lib/constants";
import type { FxRateSource } from "@/lib/fx";
import { formatMinorNumeric, formatRateNumber } from "@/lib/money";

const FORMULA_INJECTION_PATTERN = /^[\t\r\n ]*[=+\-@]|^[\t\r]/;

/**
 * Escapes CSV cells against Spreadsheet Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * and applies RFC 4180 double-quoting when needed.
 */
export function sanitizeCsvCell(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return "";
  }

  let str = String(value);
  if (str.length > 0 && FORMULA_INJECTION_PATTERN.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }

  return str;
}

const FX_SOURCE_LABELS: Record<FxRateSource, string> = {
  base: "基準幣種",
  override: "單筆覆寫",
  locked: "旅程鎖匯",
  live: "即時參考",
  unavailable: "無可用匯率",
};

const SPLIT_MODE_LABELS: Record<string, string> = {
  equal: "平分",
  ratio: "按比例份數",
  exact: "指定金額",
};

export interface CsvExportExpenseInput {
  id: string;
  expenseDate: string;
  title: string;
  category: ItineraryCategory;
  currency: string;
  amountMinor: number;
  taxOrServiceMinor: number;
  grandTotalMinor: number;
  isPersonal: boolean;
  splitMode: string;
  effectiveFxRate: number | null;
  effectiveFxSource: FxRateSource;
  rateUnavailable: boolean;
  baseAmountMinor: number;
  payers: Array<{ userName: string; amountMinor: number }>;
  splits: Array<{ userName: string; shareMinor: number }>;
  notes: string | null;
}

export function buildGroupExpensesCsv(params: {
  baseCurrency: string;
  expenses: CsvExportExpenseInput[];
}): string {
  const headers = [
    "日期",
    "項目名稱",
    "分類",
    "原幣種",
    "未稅小計",
    "稅金／服務費",
    "總金額",
    "匯率來源",
    "折合匯率",
    `折合基準 (${params.baseCurrency})`,
    "分攤方式",
    "墊付明細",
    "分攤明細",
    "備註",
  ];

  // Strictly exclude all isPersonal expenses from group CSV export
  const groupExpenses = params.expenses.filter((e) => !e.isPersonal);

  const rows = groupExpenses.map((exp) => {
    const payersSummary = exp.payers
      .map(
        (p) =>
          `${p.userName}:${formatMinorNumeric(p.amountMinor, exp.currency)}`,
      )
      .join(" | ");
    const splitsSummary = exp.splits
      .map(
        (s) =>
          `${s.userName}:${formatMinorNumeric(s.shareMinor, exp.currency)}`,
      )
      .join(" | ");

    return [
      exp.expenseDate,
      exp.title,
      CATEGORY_META[exp.category]?.label ?? exp.category,
      exp.currency,
      formatMinorNumeric(exp.amountMinor, exp.currency),
      formatMinorNumeric(exp.taxOrServiceMinor, exp.currency),
      formatMinorNumeric(exp.grandTotalMinor, exp.currency),
      FX_SOURCE_LABELS[exp.effectiveFxSource] ?? exp.effectiveFxSource,
      exp.effectiveFxRate !== null
        ? formatRateNumber(exp.effectiveFxRate)
        : "N/A",
      exp.rateUnavailable
        ? "N/A"
        : formatMinorNumeric(exp.baseAmountMinor, params.baseCurrency),
      SPLIT_MODE_LABELS[exp.splitMode] ?? exp.splitMode,
      payersSummary,
      splitsSummary,
      exp.notes ?? "",
    ]
      .map(sanitizeCsvCell)
      .join(",");
  });

  const csvBody = [headers.map(sanitizeCsvCell).join(","), ...rows].join(
    "\r\n",
  );
  return `\uFEFF${csvBody}`;
}
