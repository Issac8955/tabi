"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Copy,
  Link2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteExpenseAction,
  upsertExchangeRateAction,
} from "@/actions/expenses";
import { ExpenseDialog } from "@/components/expenses/expense-dialog";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CATEGORY_META,
  COMMON_CURRENCIES,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import {
  formatExchangeRateMicros,
  formatMinorAmount,
  parseExchangeRateToMicros,
} from "@/lib/money";
import { cn } from "@/lib/utils";
import type {
  ExpenseDetail,
  TripExpensesOverview,
} from "@/services/expenses";

interface TripExpensesWorkspaceProps {
  overview: TripExpensesOverview;
  currentUserId: string;
}

export function TripExpensesWorkspace({
  overview,
  currentUserId,
}: TripExpensesWorkspaceProps) {
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] = useState<
    "all" | ItineraryCategory
  >("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseDetail | null>(
    null,
  );
  const [busyExpenseId, setBusyExpenseId] = useState<string | null>(null);

  const foreignCurrencyOptions = useMemo(
    () => COMMON_CURRENCIES.filter((c) => c.value !== overview.trip.baseCurrency),
    [overview.trip.baseCurrency],
  );
  const [rateCurrency, setRateCurrency] = useState<string>(
    foreignCurrencyOptions[0]?.value ?? "JPY",
  );
  const [rateInput, setRateInput] = useState<string>(() => {
    const existing = overview.exchangeRates.find(
      (r) => r.currency === (foreignCurrencyOptions[0]?.value ?? "JPY"),
    );
    return existing ? formatExchangeRateMicros(existing.rateToBaseMicros) : "";
  });
  const [isSavingRate, setIsSavingRate] = useState(false);

  const canEdit = overview.role === "owner" || overview.role === "editor";

  const filteredExpenses = useMemo(() => {
    if (categoryFilter === "all") {
      return overview.expenses;
    }
    return overview.expenses.filter((e) => e.category === categoryFilter);
  }, [overview.expenses, categoryFilter]);

  function openCreateDialog() {
    setEditingExpense(null);
    setDialogOpen(true);
  }

  function openEditDialog(expense: ExpenseDetail) {
    setEditingExpense(expense);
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

  async function handleSaveRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const micros = parseExchangeRateToMicros(rateInput);
    if (micros === null) {
      toast.error("請輸入有效的正數匯率（最多 6 位小數）");
      return;
    }

    setIsSavingRate(true);
    try {
      const result = await upsertExchangeRateAction(overview.trip.id, {
        currency: rateCurrency,
        rateToBaseMicros: micros,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(
        `已更新 1 ${rateCurrency} = ${formatExchangeRateMicros(micros)} ${overview.trip.baseCurrency}`,
      );
      router.refresh();
    } catch {
      toast.error("更新匯率時發生異常，請稍後再試。");
    } finally {
      setIsSavingRate(false);
    }
  }

  async function handleCopySettlementText() {
    const { trip, settlement, totalBaseMinor } = overview;
    const lines: string[] = [
      `【Tabi 旅程結算 · ${trip.title}】`,
      `總支出（${trip.baseCurrency}）：${formatMinorAmount(totalBaseMinor, trip.baseCurrency)}`,
      "",
    ];

    if (settlement.transfers.length === 0) {
      lines.push("目前所有旅伴帳目已結清，無須轉帳。");
    } else {
      lines.push("最少轉帳建議：");
      settlement.transfers.forEach((t, idx) => {
        lines.push(
          `${idx + 1}. ${t.fromUserName} → ${t.toUserName}：${formatMinorAmount(t.amountMinor, trip.baseCurrency)}`,
        );
      });
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success("已複製結算建議文字");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <>
      <div className="space-y-4">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={categoryFilter === "all" ? "default" : "outline"}
              onClick={() => setCategoryFilter("all")}
              className={cn(
                "h-7 px-2.5 text-xs tabular-nums",
                categoryFilter !== "all" && "bg-surface",
              )}
            >
              全部（{overview.expenses.length}）
            </Button>
            {ITINERARY_CATEGORIES.map((category) => {
              const count = overview.expenses.filter(
                (e) => e.category === category,
              ).length;
              if (count === 0) {
                return null;
              }
              return (
                <Button
                  key={category}
                  type="button"
                  size="sm"
                  variant={categoryFilter === category ? "default" : "outline"}
                  onClick={() => setCategoryFilter(category)}
                  className={cn(
                    "h-7 px-2.5 text-xs tabular-nums",
                    categoryFilter !== category && "bg-surface",
                  )}
                >
                  {CATEGORY_META[category].label}（{count}）
                </Button>
              );
            })}
          </div>

          {canEdit ? (
            <Button type="button" size="sm" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>新增支出</span>
            </Button>
          ) : null}
        </div>

        {/* 2-Column Ledger Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          {/* Left: Expense Stub Cards */}
          <div className="min-w-0 space-y-3">
            {filteredExpenses.length === 0 ? (
              <Card className="border-dashed border-border bg-card p-8 text-center">
                <Receipt
                  className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-foreground">
                  {overview.expenses.length === 0
                    ? "尚未有任何記帳紀錄"
                    : "此分類目前沒有支出紀錄"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {canEdit
                    ? "點擊右上角「新增支出」開始記錄餐點、交通或住宿費用，系統將自動計算最少轉帳結算。"
                    : "目前為唯讀檢視，可待擁有者或編輯者新增旅程帳務。"}
                </p>
              </Card>
            ) : (
              filteredExpenses.map((expense) => {
                const isForeign =
                  expense.currency !== overview.trip.baseCurrency;
                const isBusy = busyExpenseId === expense.id;

                return (
                  <article
                    key={expense.id}
                    className="flex overflow-hidden rounded-md border border-border bg-surface"
                  >
                    {/* Left Date & Currency Stub */}
                    <div className="flex w-[84px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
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
                          {expense.splitMode === "equal" ? "均分" : "自訂"}
                        </span>
                        <span className="block font-mono text-[10px] text-muted-foreground tabular-nums">
                          {expense.splits.length} 人
                        </span>
                      </div>
                    </div>

                    {/* Right Content */}
                    <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <CategoryStamp category={expense.category} />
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
                              expense.amountMinor,
                              expense.currency,
                            )}
                          </p>
                          {isForeign ? (
                            <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              ≈{" "}
                              {formatMinorAmount(
                                expense.baseAmountMinor,
                                overview.trip.baseCurrency,
                              )}
                              （@{formatExchangeRateMicros(expense.exchangeRateMicros)}）
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          付款人：
                          <strong className="font-medium text-foreground">
                            {expense.paidByUserName}
                          </strong>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums">
                          分攤：
                          {expense.splits
                            .map(
                              (s) =>
                                `${s.userName} ${formatMinorAmount(s.shareMinor, expense.currency)}`,
                            )
                            .join(" · ")}
                        </span>
                      </div>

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

          {/* Right: Settlement Plan, Member Balances & Exchange Rates */}
          <aside className="min-w-0 space-y-4">
            {/* Minimum-Transfer Settlement */}
            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
                  SETTLEMENT PLAN · {overview.trip.baseCurrency}
                </span>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopySettlementText}
                  className="h-7 gap-1 bg-surface px-2 text-xs"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>複製結算</span>
                </Button>
              </div>

              <div className="space-y-2.5 bg-surface p-4">
                {overview.settlement.transfers.length === 0 ? (
                  <p className="py-2 text-center text-xs text-muted-foreground">
                    全部帳目已結清，目前無須轉帳。
                  </p>
                ) : (
                  <>
                    <p className="text-[11px] text-muted-foreground">
                      依最少轉帳次數計算（共 {overview.settlement.transfers.length}{" "}
                      筆）：
                    </p>
                    <div className="space-y-2">
                      {overview.settlement.transfers.map((transfer) => (
                        <div
                          key={`${transfer.fromUserId}-${transfer.toUserId}`}
                          className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-1.5 text-xs">
                            <span className="truncate font-semibold text-foreground">
                              {transfer.fromUserName}
                            </span>
                            <ArrowRight
                              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="truncate font-semibold text-foreground">
                              {transfer.toUserName}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold text-foreground tabular-nums">
                            {formatMinorAmount(
                              transfer.amountMinor,
                              overview.trip.baseCurrency,
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </Card>

            {/* Member Balances */}
            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
                <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                  MEMBER BALANCES
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {overview.trip.baseCurrency}
                </span>
              </div>

              <div className="divide-y divide-border bg-surface">
                {overview.settlement.balances.map((balance) => (
                  <div
                    key={balance.userId}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {balance.userName}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        已付{" "}
                        {formatMinorAmount(
                          balance.paidMinor,
                          overview.trip.baseCurrency,
                        )}{" "}
                        · 應付{" "}
                        {formatMinorAmount(
                          balance.shareMinor,
                          overview.trip.baseCurrency,
                        )}
                      </p>
                    </div>

                    <span
                      className={cn(
                        "shrink-0 font-mono text-xs font-bold tabular-nums",
                        balance.netMinor > 0
                          ? "text-[color:var(--stamp-lodging)]"
                          : balance.netMinor < 0
                            ? "text-[color:var(--stamp-food)]"
                            : "text-muted-foreground",
                      )}
                    >
                      {balance.netMinor > 0 ? "+" : ""}
                      {formatMinorAmount(
                        balance.netMinor,
                        overview.trip.baseCurrency,
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Exchange Rate Snapshots */}
            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
                <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                  EXCHANGE RATES
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  基準 {overview.trip.baseCurrency}
                </span>
              </div>

              <div className="space-y-3 bg-surface p-4">
                {overview.exchangeRates.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    尚未儲存外幣匯率快照。新增外幣支出時可自動保存常用匯率。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {overview.exchangeRates.map((rate) => (
                      <div
                        key={rate.id}
                        className="flex items-center justify-between rounded-sm border border-border bg-card px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      >
                        <span className="font-semibold text-foreground">
                          1 {rate.currency}
                        </span>
                        <span className="text-muted-foreground">
                          = {formatExchangeRateMicros(rate.rateToBaseMicros)}{" "}
                          {overview.trip.baseCurrency}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && foreignCurrencyOptions.length > 0 ? (
                  <form
                    onSubmit={handleSaveRate}
                    className="space-y-2 border-t border-dashed border-border pt-3"
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">
                      設定或更新預設匯率（1 外幣 = ? {overview.trip.baseCurrency}）
                    </p>
                    <div className="flex items-center gap-2">
                      <Select
                        disabled={isSavingRate}
                        value={rateCurrency}
                        onValueChange={(next) => {
                          setRateCurrency(next);
                          const existing = overview.exchangeRates.find(
                            (r) => r.currency === next,
                          );
                          setRateInput(
                            existing
                              ? formatExchangeRateMicros(existing.rateToBaseMicros)
                              : "",
                          );
                        }}
                      >
                        <SelectTrigger className="h-8 w-28 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {foreignCurrencyOptions.map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              {c.value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder="0.0523"
                        disabled={isSavingRate}
                        className="h-8 flex-1 font-mono text-xs tabular-nums"
                        value={rateInput}
                        onChange={(e) => setRateInput(e.target.value)}
                      />

                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        disabled={isSavingRate || rateInput.trim().length === 0}
                        className="h-8 shrink-0 bg-card px-2.5 text-xs"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>儲存</span>
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>
            </Card>
          </aside>
        </div>
      </div>

      <ExpenseDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tripId={overview.trip.id}
        baseCurrency={overview.trip.baseCurrency}
        defaultDate={overview.trip.startDate}
        currentUserId={currentUserId}
        members={overview.members}
        itineraryItems={overview.itineraryItems}
        exchangeRates={overview.exchangeRates}
        editingExpense={editingExpense}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
