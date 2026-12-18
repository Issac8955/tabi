"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Calculator,
  Link2,
  Lock,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteExpenseAction,
  deleteSettlementAction,
} from "@/actions/expenses";
import { BudgetDashboard } from "@/components/expenses/budget-dashboard";
import { CashKittyPanel } from "@/components/expenses/cash-kitty-panel";
import {
  ExpenseDialog,
  type ExpensePrefillDraft,
} from "@/components/expenses/expense-dialog";
import { FxBudgetSettingsCard } from "@/components/expenses/fx-budget-settings-card";
import { FxTaxCalculatorDrawer } from "@/components/expenses/fx-tax-calculator-drawer";
import { PersonalFxBatchesPanel } from "@/components/expenses/personal-fx-batches-panel";
import { RecordSettlementDialog } from "@/components/expenses/record-settlement-dialog";
import { SettlementPanel } from "@/components/expenses/settlement-panel";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  CATEGORY_META,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import { resolveEffectiveFxRate, type FxRateSource } from "@/lib/fx";
import {
  convertMinorByRate,
  convertToBaseMinor,
  EXCHANGE_RATE_SCALE,
  formatMinorAmount,
  formatRateNumber,
} from "@/lib/money";
import {
  computePerCurrencySettlements,
  computeTripFinanceAnalytics,
  type CurrencySettlementTransfer,
} from "@/lib/settlement";
import { cn } from "@/lib/utils";
import type {
  ExpenseDetail,
  TripExpensesOverview,
} from "@/services/expenses";
import type { UserFxBatchesOverview } from "@/services/fx-batches";

interface TripExpensesWorkspaceProps {
  overview: TripExpensesOverview;
  currentUserId: string;
  initialFxBatches?: UserFxBatchesOverview;
}

const FX_SOURCE_BADGE_LABELS: Record<FxRateSource, string> = {
  base: "",
  override: "單筆覆寫",
  locked: "旅程鎖匯",
  live: "即時參考",
  unavailable: "無可用匯率",
};

const SPLIT_MODE_BADGE_LABELS: Record<string, string> = {
  equal: "平分",
  ratio: "按比例",
  exact: "指定",
};

export function TripExpensesWorkspace({
  overview,
  currentUserId,
  initialFxBatches = { batches: [], summariesByPair: [] },
}: TripExpensesWorkspaceProps) {
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] = useState<
    "all" | ItineraryCategory
  >("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "group" | "personal">(
    "all",
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseDetail | null>(
    null,
  );
  const [prefillDraft, setPrefillDraft] = useState<ExpensePrefillDraft | null>(
    null,
  );
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [settlementDialogOpen, setSettlementDialogOpen] = useState(false);
  const [activeTransfer, setActiveTransfer] =
    useState<CurrencySettlementTransfer | null>(null);
  const [busyExpenseId, setBusyExpenseId] = useState<string | null>(null);
  const [busySettlementId, setBusySettlementId] = useState<string | null>(null);

  const [budgetLimitMinor, setBudgetLimitMinor] = useState<number | null>(
    overview.trip.budgetLimitMinor,
  );
  const [lockedFxRates, setLockedFxRates] = useState<Record<string, number>>(
    overview.lockedFxRates,
  );
  const [liveFx, setLiveFx] = useState(overview.liveFx);

  useEffect(() => {
    setBudgetLimitMinor(overview.trip.budgetLimitMinor);
  }, [overview.trip.budgetLimitMinor]);

  useEffect(() => {
    setLockedFxRates(overview.lockedFxRates);
  }, [overview.lockedFxRates]);

  useEffect(() => {
    if (!overview.liveFx.unavailable && overview.liveFx.ratesToBase !== null) {
      setLiveFx(overview.liveFx);
    }
  }, [overview.liveFx]);

  useEffect(() => {
    let cancelled = false;
    async function refreshFxProxy() {
      try {
        const res = await fetch(`/api/trips/${overview.trip.id}/fx-rates`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          data?: {
            liveDate?: string | null;
            liveRatesToBase?: Record<string, number> | null;
            liveUnavailable?: boolean;
          };
        };
        if (!cancelled && json.ok && json.data && !json.data.liveUnavailable) {
          setLiveFx({
            date: json.data.liveDate ?? null,
            ratesToBase: json.data.liveRatesToBase ?? null,
            unavailable: Boolean(json.data.liveUnavailable),
          });
        }
      } catch {
        // Silent graceful fallback
      }
    }
    void refreshFxProxy();
    return () => {
      cancelled = true;
    };
  }, [overview.trip.id, overview.expenses.length]);

  const isArchived = Boolean(overview.trip.archivedAt);
  const canEdit =
    !isArchived && (overview.role === "owner" || overview.role === "editor");

  // Re-hydrate expenses, per-currency settlements, and analytics with client-updated live FX
  const hydratedExpenses = useMemo(() => {
    return overview.expenses.map((exp) => {
      const fx = resolveEffectiveFxRate({
        currency: exp.currency,
        baseCurrency: overview.trip.baseCurrency,
        expenseOverrideRate: exp.exchangeRateOverride,
        tripLockedRates: lockedFxRates,
        liveRatesToBase: liveFx.ratesToBase,
      });

      const baseAmountMinor =
        fx.rate === null
          ? 0
          : exp.exchangeRateOverride === null &&
              fx.source === "locked" &&
              exp.exchangeRateMicros !== null &&
              Math.abs(
                exp.exchangeRateMicros / EXCHANGE_RATE_SCALE - fx.rate,
              ) < 1e-9
            ? convertToBaseMinor(
                exp.grandTotalMinor,
                exp.currency,
                overview.trip.baseCurrency,
                exp.exchangeRateMicros,
              )
            : convertMinorByRate(
                exp.grandTotalMinor,
                exp.currency,
                overview.trip.baseCurrency,
                fx.rate,
              );

      return {
        ...exp,
        effectiveFxRate: fx.rate,
        effectiveFxSource: fx.source,
        rateUnavailable: fx.rateUnavailable,
        baseAmountMinor,
      };
    });
  }, [overview.expenses, overview.trip.baseCurrency, lockedFxRates, liveFx.ratesToBase]);

  const personalWeightedRates = useMemo(() => {
    const map: Record<string, number> = {};
    for (const summary of initialFxBatches.summariesByPair) {
      if (summary.baseCurrency === overview.trip.baseCurrency) {
        map[summary.targetCurrency] = summary.weightedRate;
      } else if (map[summary.targetCurrency] === undefined) {
        map[summary.targetCurrency] = summary.weightedRate;
      }
    }
    return map;
  }, [initialFxBatches.summariesByPair, overview.trip.baseCurrency]);

  const currencySettlements = useMemo(() => {
    const extraUserNames: Record<string, string> = {};
    for (const exp of hydratedExpenses) {
      extraUserNames[exp.paidByUserId] = exp.paidByUserName;
      for (const p of exp.payers) extraUserNames[p.userId] = p.userName;
      for (const s of exp.splits) extraUserNames[s.userId] = s.userName;
    }
    for (const st of overview.settlements) {
      extraUserNames[st.fromUserId] = st.fromUserName;
      extraUserNames[st.toUserId] = st.toUserName;
    }
    for (const kitty of overview.cashKitties) {
      extraUserNames[kitty.custodianUserId] = kitty.custodianName;
      for (const c of kitty.contributions) {
        extraUserNames[c.contributorUserId] = c.contributorName;
      }
    }

    const kittyContributions = overview.cashKitties.flatMap((kitty) =>
      kitty.contributions.map((c) => ({
        currency: kitty.currency,
        custodianUserId: kitty.custodianUserId,
        contributorUserId: c.contributorUserId,
        amountMinor: c.amountMinor,
      })),
    );

    return computePerCurrencySettlements({
      members: overview.members.map((m) => ({
        userId: m.userId,
        userName: m.userName,
      })),
      baseCurrency: overview.trip.baseCurrency,
      expenses: hydratedExpenses.filter((e) => !e.isPersonal),
      kittyContributions,
      settlements: overview.settlements,
      lockedFxRates,
      liveRatesToBase: liveFx.ratesToBase,
      extraUserNames,
    });
  }, [
    hydratedExpenses,
    overview.members,
    overview.trip.baseCurrency,
    overview.cashKitties,
    overview.settlements,
    lockedFxRates,
    liveFx.ratesToBase,
  ]);

  const analytics = useMemo(
    () =>
      computeTripFinanceAnalytics({
        currentUserId,
        baseCurrency: overview.trip.baseCurrency,
        budgetLimitMinor,
        tripStartDate: overview.trip.startDate,
        tripEndDate: overview.trip.endDate,
        tripTimezone: overview.trip.timezone,
        expenses: hydratedExpenses,
        lockedFxRates,
        liveRatesToBase: liveFx.ratesToBase,
      }),
    [
      currentUserId,
      overview.trip.baseCurrency,
      budgetLimitMinor,
      overview.trip.startDate,
      overview.trip.endDate,
      overview.trip.timezone,
      hydratedExpenses,
      lockedFxRates,
      liveFx.ratesToBase,
    ],
  );

  const filteredExpenses = useMemo(() => {
    return hydratedExpenses.filter((e) => {
      if (scopeFilter === "group" && e.isPersonal) return false;
      if (scopeFilter === "personal" && !e.isPersonal) return false;
      if (categoryFilter !== "all" && e.category !== categoryFilter) {
        return false;
      }
      return true;
    });
  }, [hydratedExpenses, scopeFilter, categoryFilter]);

  function openCreateDialog() {
    setEditingExpense(null);
    setPrefillDraft(null);
    setDialogOpen(true);
  }

  function openEditDialog(expense: ExpenseDetail) {
    setEditingExpense(expense);
    setPrefillDraft(null);
    setDialogOpen(true);
  }

  async function handleDeleteExpense(expense: ExpenseDetail) {
    setBusyExpenseId(expense.id);
    try {
      const result = await deleteExpenseAction(overview.trip.id, expense.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已刪除「${expense.title}」`);
      router.refresh();
    } catch {
      toast.error("刪除支出時發生異常，請稍後再試。");
    } finally {
      setBusyExpenseId(null);
    }
  }

  async function handleDeleteSettlement(settlementId: string) {
    setBusySettlementId(settlementId);
    try {
      const result = await deleteSettlementAction(
        overview.trip.id,
        settlementId,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已刪除銷帳紀錄");
      router.refresh();
    } catch {
      toast.error("刪除銷帳紀錄時發生異常，請稍後再試。");
    } finally {
      setBusySettlementId(null);
    }
  }

  async function handleCopySettlementText() {
    const { trip } = overview;
    const lines: string[] = [
      `【Tabi 旅程分幣種結算 · ${trip.title}】`,
      `團體總支出（${trip.baseCurrency} 折合）：${formatMinorAmount(analytics.groupTotalBaseMinor, trip.baseCurrency)}`,
      "",
    ];

    if (currencySettlements.length === 0) {
      lines.push("目前尚無團體分帳紀錄。");
    } else {
      for (const group of currencySettlements) {
        lines.push(`▸ ${group.currency} 結算：`);
        if (group.transfers.length === 0) {
          lines.push("  帳目已結清，無須轉帳。");
        } else {
          group.transfers.forEach((t, idx) => {
            const refText =
              t.currency !== trip.baseCurrency && t.referenceBaseMinor !== null
                ? `（參考折合 ${formatMinorAmount(t.referenceBaseMinor, trip.baseCurrency)}）`
                : "";
            lines.push(
              `  ${idx + 1}. ${t.fromUserName} → ${t.toUserName}：${formatMinorAmount(t.amountMinor, t.currency)}${refText}`,
            );
          });
        }
      }
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success("已複製分幣種結算建議");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <>
      <div className="space-y-6">
        {/* Lightweight Pure Tailwind + SVG Budget & Spending Dashboard */}
        <BudgetDashboard analytics={analytics} />

        {/* Top Controls Bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            {/* Scope Filter */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="filter-scope-all"
                variant={scopeFilter === "all" ? "default" : "outline"}
                onClick={() => setScopeFilter("all")}
                className={cn(
                  "h-7 px-2.5 text-xs tabular-nums",
                  scopeFilter !== "all" && "bg-surface",
                )}
              >
                全部（{hydratedExpenses.length}）
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="filter-scope-group"
                variant={scopeFilter === "group" ? "default" : "outline"}
                onClick={() => setScopeFilter("group")}
                className={cn(
                  "h-7 px-2.5 text-xs tabular-nums",
                  scopeFilter !== "group" && "bg-surface",
                )}
              >
                團體公帳（{analytics.groupExpenseCount}）
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="filter-scope-personal"
                variant={scopeFilter === "personal" ? "default" : "outline"}
                onClick={() => setScopeFilter("personal")}
                className={cn(
                  "h-7 gap-1 px-2.5 text-xs tabular-nums",
                  scopeFilter !== "personal" && "bg-surface",
                )}
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>純個人（{analytics.personalExpenseCount}）</span>
              </Button>
            </div>

            {/* Category Filter */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={categoryFilter === "all" ? "secondary" : "ghost"}
                onClick={() => setCategoryFilter("all")}
                className="h-6 px-2 text-[11px] tabular-nums"
              >
                全分類
              </Button>
              {ITINERARY_CATEGORIES.map((category) => {
                const count = hydratedExpenses.filter(
                  (e) => e.category === category,
                ).length;
                if (count === 0) return null;
                return (
                  <Button
                    key={category}
                    type="button"
                    size="sm"
                    variant={categoryFilter === category ? "secondary" : "ghost"}
                    onClick={() => setCategoryFilter(category)}
                    className="h-6 px-2 text-[11px] tabular-nums"
                  >
                    {CATEGORY_META[category].label}（{count}）
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="open-fx-calculator-btn"
              onClick={() => setCalculatorOpen(true)}
              className="min-h-[44px] bg-card px-3 text-xs"
            >
              <Calculator className="h-4 w-4" aria-hidden="true" />
              <span>匯率／退稅速算</span>
            </Button>

            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={openCreateDialog}
                className="min-h-[44px] shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>新增支出</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* 2-Column Ledger Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          {/* Left: Expense Stub Cards */}
          <div className="min-w-0 space-y-3">
            {filteredExpenses.length === 0 ? (
              <Card className="border-dashed border-border bg-card p-8 text-center">
                <Receipt
                  className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-foreground">
                  {hydratedExpenses.length === 0
                    ? "尚未有任何記帳紀錄"
                    : "目前篩選條件下沒有支出紀錄"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {canEdit
                    ? "點擊「新增支出」開始記錄餐點、交通或住宿費用，系統將自動按原幣種計算最少轉帳結算。"
                    : "目前為唯讀檢視，可待擁有者或編輯者新增旅程帳務。"}
                </p>
              </Card>
            ) : (
              filteredExpenses.map((expense) => {
                const isForeign =
                  expense.currency !== overview.trip.baseCurrency;
                const isBusy = busyExpenseId === expense.id;
                const isMultiPayer = expense.payers.length > 1;

                return (
                  <article
                    key={expense.id}
                    id={`expense-${expense.id}`}
                    data-testid={`expense-card-${expense.id}`}
                    className="flex scroll-mt-24 overflow-hidden rounded-md border border-border bg-surface"
                  >
                    {/* Left Date & Split Mode Stub */}
                    <div className="flex w-[78px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
                      <div>
                        <span className="block font-mono text-[11px] font-semibold text-foreground tabular-nums">
                          {expense.expenseDate.slice(5)}
                        </span>
                        <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground tabular-nums">
                          {expense.expenseDate.slice(0, 4)}
                        </span>
                      </div>

                      <div className="space-y-0.5 border-t border-dashed border-border pt-2">
                        <span className="block font-mono text-[10px] font-semibold text-muted-foreground">
                          {expense.isPersonal
                            ? "純個人"
                            : (SPLIT_MODE_BADGE_LABELS[expense.splitMode] ??
                              expense.splitMode)}
                        </span>
                        {!expense.isPersonal ? (
                          <span className="block font-mono text-[10px] text-muted-foreground tabular-nums">
                            {expense.splits.length} 人
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Right Content */}
                    <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CategoryStamp category={expense.category} />
                            {expense.isPersonal ? (
                              <Badge
                                variant="outline"
                                style={{
                                  borderColor:
                                    "color-mix(in srgb, var(--stamp-shopping) 50%, transparent)",
                                  backgroundColor:
                                    "color-mix(in srgb, var(--stamp-shopping) 14%, transparent)",
                                  color: "var(--stamp-shopping)",
                                }}
                                className="gap-1 font-mono text-[10px]"
                              >
                                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                <span>僅自己可見</span>
                              </Badge>
                            ) : null}
                            {expense.kittyName ? (
                              <Badge
                                variant="outline"
                                style={{
                                  borderColor:
                                    "color-mix(in srgb, var(--stamp-lodging) 50%, transparent)",
                                  backgroundColor:
                                    "color-mix(in srgb, var(--stamp-lodging) 14%, transparent)",
                                  color: "var(--stamp-lodging)",
                                }}
                                className="gap-1 font-mono text-[10px]"
                              >
                                <Banknote className="h-2.5 w-2.5" aria-hidden="true" />
                                <span>公數：{expense.kittyName}</span>
                              </Badge>
                            ) : null}
                            <h3 className="break-words text-sm font-semibold text-foreground sm:text-base">
                              {expense.title}
                            </h3>
                          </div>

                          {expense.itineraryItemTitle ? (
                            <p className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                              <Link2
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                連動：{expense.itineraryItemTitle}
                              </span>
                            </p>
                          ) : null}
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="font-mono text-sm font-bold text-foreground tabular-nums sm:text-base">
                            {formatMinorAmount(
                              expense.grandTotalMinor,
                              expense.currency,
                            )}
                          </p>
                          {expense.taxOrServiceMinor > 0 ? (
                            <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              含稅／服務費{" "}
                              {formatMinorAmount(
                                expense.taxOrServiceMinor,
                                expense.currency,
                              )}
                            </p>
                          ) : null}
                          {isForeign ? (
                            <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {expense.rateUnavailable ||
                              expense.effectiveFxRate === null ? (
                                <span className="text-[color:var(--stamp-attraction)]">
                                  無可用匯率
                                </span>
                              ) : (
                                <>
                                  ≈{" "}
                                  {formatMinorAmount(
                                    expense.baseAmountMinor,
                                    overview.trip.baseCurrency,
                                  )}{" "}
                                  ({FX_SOURCE_BADGE_LABELS[expense.effectiveFxSource]} @
                                  {formatRateNumber(expense.effectiveFxRate)})
                                </>
                              )}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      {!expense.isPersonal ? (
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {isMultiPayer ? (
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3 w-3" aria-hidden="true" />
                                <span>多人墊付：</span>
                                <span className="font-mono text-[11px] text-foreground tabular-nums">
                                  {expense.payers
                                    .map(
                                      (p) =>
                                        `${p.userName} ${formatMinorAmount(p.amountMinor, expense.currency)}`,
                                    )
                                    .join(" · ")}
                                </span>
                              </span>
                            ) : (
                              <span>
                                付款人：
                                <strong className="font-medium text-foreground">
                                  {expense.payers[0]?.userName ??
                                    expense.paidByUserName}
                                </strong>
                              </span>
                            )}
                          </div>

                          <p className="font-mono text-[11px] tabular-nums">
                            分攤：
                            {expense.splits
                              .map((s) => {
                                const weightLabel =
                                  expense.splitMode === "ratio" &&
                                  s.splitWeight !== null
                                    ? `(${s.splitWeight}份)`
                                    : "";
                                return `${s.userName}${weightLabel} ${formatMinorAmount(s.shareMinor, expense.currency)}`;
                              })
                              .join(" · ")}
                          </p>
                        </div>
                      ) : null}

                      {expense.notes ? (
                        <p className="break-words rounded-sm border border-border/70 bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                          {expense.notes}
                        </p>
                      ) : null}

                      {canEdit ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => openEditDialog(expense)}
                            className="h-7 px-2 text-xs text-muted-foreground"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>編輯</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleDeleteExpense(expense)}
                            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>刪除</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Right: Per-Currency Settlement, Repayments & FX/Budget Settings */}
          <aside className="min-w-0 space-y-4">
            <SettlementPanel
              tripId={overview.trip.id}
              baseCurrency={overview.trip.baseCurrency}
              canEdit={canEdit}
              currencySettlements={currencySettlements}
              settlements={overview.settlements}
              busySettlementId={busySettlementId}
              onCopyText={handleCopySettlementText}
              onRecordRepayment={(transfer) => {
                setActiveTransfer(transfer);
                setSettlementDialogOpen(true);
              }}
              onDeleteSettlement={handleDeleteSettlement}
            />

            <FxBudgetSettingsCard
              tripId={overview.trip.id}
              baseCurrency={overview.trip.baseCurrency}
              initialBudgetLimitMinor={budgetLimitMinor}
              lockedFxRates={lockedFxRates}
              liveFx={liveFx}
              canEdit={canEdit}
              onUpdated={(patch) => {
                if (patch.budgetLimitMinor !== undefined) {
                  setBudgetLimitMinor(patch.budgetLimitMinor);
                }
                if (patch.lockedFxRates !== undefined) {
                  setLockedFxRates(patch.lockedFxRates);
                }
              }}
            />
          </aside>
        </div>
        {/* Cash Kitties Section (Shared Pool Envelopes) */}
        <CashKittyPanel
          tripId={overview.trip.id}
          baseCurrency={overview.trip.baseCurrency}
          currentUserId={currentUserId}
          members={overview.members}
          kitties={overview.cashKitties}
          canEdit={canEdit}
          onUpdated={() => router.refresh()}
          onSpendFromKitty={(kitty) => {
            setEditingExpense(null);
            setPrefillDraft({
              kittyId: kitty.id,
              currency: kitty.currency,
            });
            setDialogOpen(true);
          }}
        />

        {/* Personal FX Batches Section (Strictly Private ADR-5) */}
        <PersonalFxBatchesPanel
          tripId={overview.trip.id}
          baseCurrency={overview.trip.baseCurrency}
          defaultDate={overview.trip.startDate}
          batches={initialFxBatches.batches}
          summariesByPair={initialFxBatches.summariesByPair}
          onUpdated={() => router.refresh()}
        />
      </div>

      <ExpenseDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setPrefillDraft(null);
          }
        }}
        tripId={overview.trip.id}
        baseCurrency={overview.trip.baseCurrency}
        defaultDate={overview.trip.startDate}
        currentUserId={currentUserId}
        members={overview.members}
        itineraryItems={overview.itineraryItems}
        lockedFxRates={lockedFxRates}
        liveRatesToBase={liveFx.ratesToBase}
        cashKitties={overview.cashKitties}
        splitPresets={overview.splitPresets}
        personalWeightedRates={personalWeightedRates}
        prefillDraft={prefillDraft}
        editingExpense={editingExpense}
        onSaved={() => router.refresh()}
        onPresetsChanged={() => router.refresh()}
      />

      <FxTaxCalculatorDrawer
        open={calculatorOpen}
        onOpenChange={setCalculatorOpen}
        tripId={overview.trip.id}
        baseCurrency={overview.trip.baseCurrency}
        lockedFxRates={lockedFxRates}
        liveRatesToBase={liveFx.ratesToBase}
        personalWeightedRates={personalWeightedRates}
        canEdit={canEdit}
        onTransferToExpense={(draft) => {
          setEditingExpense(null);
          setPrefillDraft(draft);
          setDialogOpen(true);
        }}
        onShoppingAdded={() => router.refresh()}
      />

      <RecordSettlementDialog
        open={settlementDialogOpen}
        onOpenChange={setSettlementDialogOpen}
        tripId={overview.trip.id}
        transfer={activeTransfer}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
