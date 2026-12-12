"use client";

import {
  AlertCircle,
  Banknote,
  BarChart3,
  Flame,
  Lock,
  Wallet,
} from "lucide-react";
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
    groupByCategory,
    groupByDate,
    totalTripDays,
    elapsedTripDays,
    remainingTripDays,
    dailyPlannedBudgetMinor,
    remainingDailyBudgetMinor,
    dailyAverageSpentMinor,
    kittyGroupBaseMinor,
    regularGroupBaseMinor,
    kittySharePercent,
  } = analytics;

  const progressWidth =
    budgetUsagePercent !== null ? Math.min(100, Math.max(0, budgetUsagePercent)) : 0;

  const visibleDaily = groupByDate.slice(-10);
  const maxDailyMinor = Math.max(
    dailyPlannedBudgetMinor ?? 0,
    ...visibleDaily.map((p) => p.groupBaseMinor),
    0,
  );

  const donutRadius = 36;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutSegments = (() => {
    if (groupTotalBaseMinor <= 0) return [];
    let offset = 0;
    return groupByCategory.map((cat) => {
      const fraction = cat.groupBaseMinor / groupTotalBaseMinor;
      const arcLength = fraction * donutCircumference;
      const segment = {
        category: cat.category,
        color: CATEGORY_META[cat.category].cssVar,
        arcLength,
        offset,
      };
      offset += arcLength;
      return segment;
    });
  })();

  const budgetLineY =
    dailyPlannedBudgetMinor !== null &&
    dailyPlannedBudgetMinor > 0 &&
    maxDailyMinor > 0
      ? Math.max(8, 88 - Math.round((dailyPlannedBudgetMinor / maxDailyMinor) * 76))
      : null;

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

      {/* Daily Burn Rate + Cash Kitty vs Regular Ratio */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card
          data-testid="daily-burn-rate-card"
          className="overflow-hidden border-border bg-card"
        >
          <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>團隊每日燃燒率 · BURN RATE</span>
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              剩餘 {remainingTripDays} / {totalTripDays} 天
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 bg-surface p-4 font-mono tabular-nums">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">剩餘日均可用預算</p>
              <p
                data-testid="remaining-daily-budget"
                className={cn(
                  "mt-0.5 truncate text-base font-bold",
                  remainingDailyBudgetMinor !== null && remainingDailyBudgetMinor < 0
                    ? "text-[color:var(--stamp-food)]"
                    : "text-foreground",
                )}
              >
                {remainingDailyBudgetMinor !== null
                  ? formatMinorAmount(remainingDailyBudgetMinor, baseCurrency)
                  : "未設預算上限"}
              </p>
            </div>

            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">
                實際日均（已過 {Math.max(1, elapsedTripDays)} 天）
              </p>
              <p
                data-testid="daily-average-spent"
                className="mt-0.5 truncate text-base font-bold text-foreground"
              >
                {formatMinorAmount(dailyAverageSpentMinor, baseCurrency)}
              </p>
            </div>
          </div>
        </Card>

        <Card
          data-testid="kitty-vs-regular-bar"
          className="overflow-hidden border-border bg-card"
        >
          <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
              <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
              <span>團隊資金來源佔比</span>
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              公數 {kittySharePercent}%
            </span>
          </div>

          <div className="space-y-2.5 bg-surface p-4 font-mono text-[11px] tabular-nums">
            <div className="h-2.5 w-full overflow-hidden rounded-sm border border-border bg-secondary">
              <div
                className="h-full transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, kittySharePercent))}%`,
                  backgroundColor: "var(--stamp-lodging)",
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
              <span>
                公數扣數：
                <strong className="text-foreground">
                  {formatMinorAmount(kittyGroupBaseMinor, baseCurrency)}
                </strong>
              </span>
              <span>
                一般墊支：
                <strong className="text-foreground">
                  {formatMinorAmount(regularGroupBaseMinor, baseCurrency)}
                </strong>
              </span>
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

      {/* Team-Only Category Donut + Bars & Daily Trend SVG Chart (Strictly excludes is_personal) */}
      {groupByCategory.length > 0 || visibleDaily.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Group Category Donut + Bars */}
          <Card
            data-testid="group-category-analytics"
            className="overflow-hidden border-border bg-card"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
                團隊分類佔比（不含個人帳）
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {baseCurrency}
              </span>
            </div>

            <div className="flex flex-col gap-4 bg-surface p-4 sm:flex-row sm:items-center">
              {donutSegments.length > 0 ? (
                <svg
                  viewBox="0 0 100 100"
                  className="mx-auto h-24 w-24 shrink-0 -rotate-90"
                  role="img"
                  aria-label="團隊分類支出圓環圖"
                >
                  <circle
                    cx="50"
                    cy="50"
                    r={donutRadius}
                    fill="transparent"
                    stroke="var(--secondary)"
                    strokeWidth="14"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.category}
                      cx="50"
                      cy="50"
                      r={donutRadius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${seg.arcLength} ${donutCircumference - seg.arcLength}`}
                      strokeDashoffset={-seg.offset}
                    />
                  ))}
                </svg>
              ) : null}

              <div className="min-w-0 flex-1 space-y-2.5">
                {groupByCategory.map((cat) => {
                  const meta = CATEGORY_META[cat.category];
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
                          {formatMinorAmount(cat.groupBaseMinor, baseCurrency)} ·{" "}
                          {cat.groupPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-secondary">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.min(100, Math.max(0, cat.groupPercent))}%`,
                            backgroundColor: meta.cssVar,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>

          {/* Daily Team Spending Lightweight Inline SVG Chart with Planned Daily Budget Dashed Line */}
          <Card
            data-testid="group-daily-analytics"
            className="overflow-hidden border-border bg-card"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-foreground uppercase">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>團隊每日支出趨勢</span>
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                近 {visibleDaily.length} 日
              </span>
            </div>
            <div className="bg-surface p-4">
              {visibleDaily.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  尚無已換算的團隊每日支出數據
                </p>
              ) : (
                <div className="space-y-2">
                  <svg
                    viewBox="0 0 320 112"
                    className="h-28 w-full overflow-visible"
                    role="img"
                    aria-label="團隊每日支出長條圖"
                  >
                    <line
                      x1="0"
                      y1="88"
                      x2="320"
                      y2="88"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    {budgetLineY !== null ? (
                      <line
                        x1="0"
                        y1={budgetLineY}
                        x2="320"
                        y2={budgetLineY}
                        stroke="var(--stamp-attraction)"
                        strokeDasharray="4 3"
                        strokeWidth="1.2"
                      />
                    ) : null}
                    {visibleDaily.map((point, idx) => {
                      const slotWidth = 320 / visibleDaily.length;
                      const barWidth = Math.min(24, Math.max(10, slotWidth * 0.52));
                      const barX = idx * slotWidth + (slotWidth - barWidth) / 2;
                      const maxBarHeight = 76;
                      const groupH =
                        maxDailyMinor > 0
                          ? Math.max(
                              point.groupBaseMinor > 0 ? 4 : 0,
                              Math.round(
                                (point.groupBaseMinor / maxDailyMinor) * maxBarHeight,
                              ),
                            )
                          : 0;
                      const groupY = 88 - groupH;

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
                      團隊每日支出（不含個人）
                    </span>
                    {dailyPlannedBudgetMinor !== null ? (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="inline-block w-3 border-t border-dashed"
                          style={{ borderColor: "var(--stamp-attraction)" }}
                        />
                        日均規劃 {formatMinorAmount(dailyPlannedBudgetMinor, baseCurrency)}
                      </span>
                    ) : null}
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
