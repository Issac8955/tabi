import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, Calendar, Download, Receipt } from "lucide-react";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { PrintToolbarButton } from "@/components/itinerary/print-toolbar-button";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { formatMinorAmount } from "@/lib/money";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripExpensesOverview } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface TripExpensesPrintPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripExpensesPrintPage({
  params,
}: TripExpensesPrintPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/expenses/print`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let overview;
  try {
    overview = await getTripExpensesOverview(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  // Strictly exclude all isPersonal expenses from printable group settlement sheet
  const groupExpenses = overview.expenses.filter((e) => !e.isPersonal);
  const { trip, currencySettlements, settlements, totalBaseMinor } = overview;

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:px-0 print:py-0">
      {/* Screen-Only Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button asChild variant="outline" size="sm" className="bg-surface">
          <Link href={`/trips/${trip.id}/expenses`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回分帳與結算</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeSwitcher compact />
          <Button asChild variant="outline" size="sm" className="bg-surface">
            <a href={`/api/trips/${trip.id}/expenses/export.csv`}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>下載團體結算 CSV</span>
            </a>
          </Button>
          <PrintToolbarButton />
        </div>
      </div>

      {/* Scanner-Safe / Print-Safe White Boarding Pass Settlement Sheet */}
      <div
        data-testid="expenses-print-sheet"
        className="scanner-safe space-y-6 rounded-md border border-border p-5 print:border-0 print:p-0"
      >
        <Card className="overflow-hidden border-border bg-card print:border-foreground/30">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                TABI · GROUP SETTLEMENT SHEET
              </span>
            </div>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {groupExpenses.length} 筆團體公帳 · 已隱藏個人私密帳目
            </span>
          </div>

          <div className="flex flex-col gap-3 bg-surface p-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="font-mono text-xs text-muted-foreground">
                {trip.destination}
              </p>
              <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  {trip.startDate} → {trip.endDate}
                </span>
                <span>基準貨幣：{trip.baseCurrency}</span>
              </div>
            </div>

            <div className="shrink-0 rounded-sm border border-border bg-card px-3.5 py-2 text-left sm:text-right">
              <p className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                GROUP TOTAL ({trip.baseCurrency})
              </p>
              <p className="font-mono text-lg font-bold text-foreground tabular-nums">
                {formatMinorAmount(totalBaseMinor, trip.baseCurrency)}
              </p>
            </div>
          </div>
        </Card>

        {/* Per-Currency Settlement Section */}
        <section className="space-y-3">
          <h2 className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            分幣種最少轉帳結算清單
          </h2>

          {currencySettlements.length === 0 ? (
            <div className="rounded-md border border-border bg-surface p-4 text-xs text-muted-foreground">
              目前無任何團體分帳紀錄。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {currencySettlements.map((group) => (
                <div
                  key={group.currency}
                  className="print-avoid-break space-y-2 rounded-md border border-border bg-surface p-4"
                >
                  <div className="flex items-center justify-between border-b border-dashed border-border pb-2 font-mono text-xs">
                    <span className="font-bold text-foreground">
                      {group.currency}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      公帳 {formatMinorAmount(group.totalMinor, group.currency)}
                    </span>
                  </div>

                  {group.transfers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">已結清</p>
                  ) : (
                    <div className="space-y-1.5">
                      {group.transfers.map((t) => (
                        <div
                          key={`${group.currency}-${t.fromUserId}-${t.toUserId}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="flex items-center gap-1 font-medium text-foreground">
                            <span>{t.fromUserName}</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            <span>{t.toUserName}</span>
                          </span>
                          <span className="font-mono font-bold text-foreground tabular-nums">
                            {formatMinorAmount(t.amountMinor, t.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recorded Settlements */}
        {settlements.length > 0 ? (
          <section className="print-avoid-break space-y-2">
            <h2 className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              已銷帳紀錄（{settlements.length}）
            </h2>
            <div className="divide-y divide-border rounded-md border border-border bg-surface">
              {settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 px-4 py-2 text-xs"
                >
                  <span>
                    {s.fromUserName} → {s.toUserName}
                    {s.note ? `（${s.note}）` : ""}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatMinorAmount(s.amountMinor, s.currency)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Group Expenses Ledger Table */}
        <section className="space-y-2">
          <h2 className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            團體公帳明細（{groupExpenses.length}）
          </h2>

          {groupExpenses.length === 0 ? (
            <p className="rounded-md border border-border bg-surface p-4 text-xs text-muted-foreground">
              尚無團體公帳明細。
            </p>
          ) : (
            <div className="divide-y divide-dashed divide-border rounded-md border border-border bg-surface">
              {groupExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="print-avoid-break flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {exp.expenseDate}
                      </span>
                      <CategoryStamp category={exp.category} />
                      <span className="font-semibold text-foreground">
                        {exp.title}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      墊付：
                      {exp.payers
                        .map(
                          (p) =>
                            `${p.userName} ${formatMinorAmount(p.amountMinor, exp.currency)}`,
                        )
                        .join(" · ")}{" "}
                      | 分攤：
                      {exp.splits
                        .map(
                          (s) =>
                            `${s.userName} ${formatMinorAmount(s.shareMinor, exp.currency)}`,
                        )
                        .join(" · ")}
                    </p>
                  </div>

                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="font-bold text-foreground">
                      {formatMinorAmount(exp.grandTotalMinor, exp.currency)}
                    </p>
                    {exp.currency !== trip.baseCurrency &&
                    !exp.rateUnavailable ? (
                      <p className="text-[10px] text-muted-foreground">
                        ≈{" "}
                        {formatMinorAmount(
                          exp.baseAmountMinor,
                          trip.baseCurrency,
                        )}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
