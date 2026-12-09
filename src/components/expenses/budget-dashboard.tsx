"use client";

import { AlertCircle, BarChart3, Lock, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { CATEGORY_META } from "@/lib/constants";
import { formatMinorAmount } from "@/lib/money";
import type { TripFinanceAnalytics } from "@/lib/settlement";
import { cn } from "@/lib/utils";

interface BudgetDashboardProps {
  analytics: TripFinanceAnalytics;
}

export function BudgetDashboard({ analytics }: BudgetDashboardProps) {
  const {
    baseCurrency,
    budgetLimitMinor,
    groupTotalBaseMinor,
    mySharedPortionBaseMinor,
    myPersonalPortionBaseMinor,
    myTotalBaseMinor,
    budgetRemainingMinor,
    budgetUsagePercent,
    isOverBudget,
    groupExpenseCount,
    personalExpenseCount,
    unconvertedCurrencies,
    byCategory,
    byDate,
  } = analytics;

  const progressWidth =
    budgetUsagePercent !== null ? Math.min(100, Math.max(0, budgetUsagePercent)) : 0;

  const maxDailyMinor = byDate.reduce(
    (max, point) => Math.max(max, point.totalBaseMinor),
    0,
  );
  const visibleDaily = byDate.slice(-10);

  return (
    <section
      data-testid="budget-dashboard"
      aria-label="預算與消費儀表板"
      className="space-y-4"
    >
      {/* Top KPI Cards: Group Budget vs Personal Total */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Group Budget Card */}
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>團體總開支 · {baseCurrency}</span>
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {groupExpenseCount} 筆公帳
            </span>
          </div>

          <div className="space-y-2.5 bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p
                data-testid="group-total-amount"
                className="font-mono text-xl font-bold text-foreground tabular-nums"
              >
                {formatMinorAmount(groupTotalBaseMinor, baseCurrency)}
              </p>
              {budgetLimitMinor !== null ? (
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  預算上限 {formatMinorAmount(budgetLimitMinor, baseCurrency)}
                </span>
              ) : (
                <span className="font-mono text-[11px] text-muted-foreground">
                  尚未設定預算上限
                </span>
              )}
            </div>

            {budgetLimitMinor !== null ? (
              <div className="space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-sm border border-border bg-secondary">
                  <div
                    className={cn(
                      "h-full transition-all",
                      isOverBudget
                        ? "bg-[color:var(--stamp-food)]"
                        : "bg-[color:var(--stamp-lodging)]",
                    )}
                    style={{ width: `${progressWidth}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <span
                    className={cn(
                      isOverBudget
                        ? "font-semibold text-[color:var(--stamp-food)]"
                        : "text-muted-foreground",
                    )}
                  >
                    已使用 {budgetUsagePercent ?? 0}%
                  </span>
                  {budgetRemainingMinor !== null ? (
                    <span
                      className={cn(
                        budgetRemainingMinor < 0
                          ? "font-semibold text-[color:var(--stamp-food)]"
                          : "text-muted-foreground",
                      )}
                    >
                      {budgetRemainingMinor >= 0
                        ? `尚餘 ${formatMinorAmount(budgetRemainingMinor, baseCurrency)}`
                        : `超支 ${formatMinorAmount(Math.abs(budgetRemainingMinor), baseCurrency)}`}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </Card>

        {/* My Personal + Shared Portion Card */}
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>我的個人總開支 · {baseCurrency}</span>
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {personalExpenseCount} 筆純個人
            </span>
          </div>

          <div className="space-y-2.5 bg-surface p-4">
            <p
              data-testid="my-total-amount"
              className="font-mono text-xl font-bold text-foreground tabular-nums"
            >
              {formatMinorAmount(myTotalBaseMinor, baseCurrency)}
            </p>

            <div className="grid grid-cols-2 gap-2 border-t border-dashed border-border pt-2 font-mono text-[11px] tabular-nums">
              <div className="min-w-0">
                <p className="text-muted-foreground">團體分攤份額</p>
                <p
                  data-testid="my-shared-portion"
                  className="truncate font-semibold text-foreground"
                >
                  {formatMinorAmount(mySharedPortionBaseMinor, baseCurrency)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-muted-foreground">純個人帳目</p>
                <p
                  data-testid="my-personal-portion"
                  className="truncate font-semibold text-foreground"
                >
                  {formatMinorAmount(myPersonalPortionBaseMinor, baseCurrency)}
                </p>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Graceful notice if any foreign currency had no rate available */}
      {unconvertedCurrencies.length > 0 ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs text-muted-foreground"
        >
          <AlertCircle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--stamp-attraction)]"
            aria-hidden="true"
          />
          <span>
            幣種{" "}
            <strong className="font-mono text-foreground">
              {unconvertedCurrencies.join(", ")}
            </strong>{" "}
            暫無覆寫／鎖定或即時參考匯率，尚未計入上方 {baseCurrency} 折合總額。
          </span>
        </div>
      ) : null}

      {/* Category Breakdown + Daily Spending SVG Chart */}
      {byCategory.length > 0 || visibleDaily.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Category Breakdown */}
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
                分類支出佔比（含個人）
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {baseCurrency}
              </span>
            </div>
            <div className="space-y-2.5 bg-surface p-4">
              {byCategory.map((cat) => {
                const meta = CATEGORY_META[cat.category];
                const grandAllBase = groupTotalBaseMinor + myPersonalPortionBaseMinor;
                const pct =
                  grandAllBase > 0
                    ? Math.round((cat.totalBaseMinor / grandAllBase) * 1000) / 10
                    : 0;
                return (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground">
                        {meta.label}
                        <span className="ml-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                          ({cat.count})
                        </span>
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                        {formatMinorAmount(cat.totalBaseMinor, baseCurrency)} ·{" "}
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-secondary">
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, pct))}%`,
                          backgroundColor: meta.cssVar,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Daily Spending Lightweight Inline SVG Chart */}
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>每日花費走勢</span>
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                近 {visibleDaily.length} 日
              </span>
            </div>
            <div className="bg-surface p-4">
              {visibleDaily.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  尚無已換算的每日花費數據
                </p>
              ) : (
                <div className="space-y-2">
                  <svg
                    viewBox="0 0 320 112"
                    className="h-28 w-full overflow-visible"
                    role="img"
                    aria-label="每日支出長條圖"
                  >
                    <line
                      x1="0"
                      y1="88"
                      x2="320"
                      y2="88"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    {visibleDaily.map((point, idx) => {
                      const slotWidth = 320 / visibleDaily.length;
                      const barWidth = Math.min(24, Math.max(10, slotWidth * 0.52));
                      const barX = idx * slotWidth + (slotWidth - barWidth) / 2;
                      const maxBarHeight = 76;
                      const totalH =
                        maxDailyMinor > 0
                          ? Math.max(
                              point.totalBaseMinor > 0 ? 4 : 0,
                              Math.round(
                                (point.totalBaseMinor / maxDailyMinor) * maxBarHeight,
                              ),
                            )
                          : 0;
                      const personalH =
                        point.totalBaseMinor > 0
                          ? Math.round(
                              (point.personalBaseMinor / point.totalBaseMinor) *
                                totalH,
                            )
                          : 0;
                      const groupH = totalH - personalH;
                      const groupY = 88 - totalH;
                      const personalY = 88 - personalH;

                      return (
                        <g key={point.date}>
                          {groupH > 0 ? (
                            <rect
                              x={barX}
                              y={groupY}
                              width={barWidth}
                              height={groupH}
                              rx="2"
                              fill="var(--stamp-flight)"
                            />
                          ) : null}
                          {personalH > 0 ? (
                            <rect
                              x={barX}
                              y={personalY}
                              width={barWidth}
                              height={personalH}
                              rx="2"
                              fill="var(--stamp-shopping)"
                            />
                          ) : null}
                          <text
                            x={barX + barWidth / 2}
                            y="104"
                            textAnchor="middle"
                            fill="var(--muted-foreground)"
                            fontSize="8.5"
                            fontFamily="var(--font-mono)"
                          >
                            {point.date.slice(5)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <div className="flex flex-wrap items-center justify-end gap-3 font-mono text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="inline-block h-2 w-2 rounded-xs"
                        style={{ backgroundColor: "var(--stamp-flight)" }}
                      />
                      團體支出
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="inline-block h-2 w-2 rounded-xs"
                        style={{ backgroundColor: "var(--stamp-shopping)" }}
                      />
                      純個人
                    </span>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      ) : null}
    </section>
  );
}
