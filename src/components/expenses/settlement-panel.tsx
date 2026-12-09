"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatMinorAmount } from "@/lib/money";
import type {
  CurrencySettlementGroup,
  CurrencySettlementTransfer,
} from "@/lib/settlement";
import { cn } from "@/lib/utils";
import type { SettlementDetail } from "@/services/expenses";

interface SettlementPanelProps {
  tripId: string;
  baseCurrency: string;
  canEdit: boolean;
  currencySettlements: CurrencySettlementGroup[];
  settlements: SettlementDetail[];
  busySettlementId: string | null;
  onCopyText: () => void;
  onRecordRepayment: (transfer: CurrencySettlementTransfer) => void;
  onDeleteSettlement: (settlementId: string) => void;
}

export function SettlementPanel({
  tripId,
  baseCurrency,
  canEdit,
  currencySettlements,
  settlements,
  busySettlementId,
  onCopyText,
  onRecordRepayment,
  onDeleteSettlement,
}: SettlementPanelProps) {
  return (
    <div className="space-y-4">
      {/* Per-Currency Settlement Plans */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
          <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
            SETTLEMENT PLAN · {baseCurrency}
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCopyText}
              className="h-7 gap-1 bg-surface px-2 text-xs"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>複製</span>
            </Button>

            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-surface px-2 text-xs"
            >
              <a
                href={`/api/trips/${tripId}/expenses/export.csv`}
                data-testid="export-csv-link"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>下載團體結算 CSV</span>
              </a>
            </Button>

            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-surface px-2 text-xs"
            >
              <Link
                href={`/trips/${tripId}/expenses/print`}
                data-testid="print-settlement-link"
              >
                <Printer className="h-3 w-3" aria-hidden="true" />
                <span>列印結算總表</span>
              </Link>
            </Button>
          </div>
        </div>

        <div className="space-y-4 bg-surface p-4">
          {currencySettlements.length === 0 ? (
            <p className="py-2 text-center text-xs text-muted-foreground">
              尚無團體分帳紀錄，無須結算。
            </p>
          ) : (
            currencySettlements.map((group) => (
              <div
                key={group.currency}
                data-testid={`settlement-currency-${group.currency}`}
                className="space-y-2.5 rounded-md border border-border bg-card p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-border pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {group.currency} 結算區
                    </span>
                    {group.isOverSettled ? (
                      <Badge
                        data-testid={`over-settled-badge-${group.currency}`}
                        variant="outline"
                        style={{
                          borderColor:
                            "color-mix(in srgb, var(--stamp-attraction) 50%, transparent)",
                          backgroundColor:
                            "color-mix(in srgb, var(--stamp-attraction) 14%, transparent)",
                          color: "var(--stamp-attraction)",
                        }}
                        className="gap-1 font-mono text-[10px]"
                      >
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        <span>超額還款／需反向退回</span>
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                    <span>
                      公帳 {formatMinorAmount(group.totalMinor, group.currency)}
                    </span>
                    {group.currency !== baseCurrency &&
                    group.referenceBaseMinor !== null ? (
                      <span className="ml-1.5">
                        (≈{" "}
                        {formatMinorAmount(
                          group.referenceBaseMinor,
                          baseCurrency,
                        )}
                        )
                      </span>
                    ) : null}
                  </div>
                </div>

                {group.transfers.length === 0 ? (
                  <p className="inline-flex items-center gap-1.5 text-xs text-[color:var(--stamp-lodging)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{group.currency} 帳目已全數結清</span>
                  </p>
                ) : (
                  <div className="space-y-2">
                    {group.transfers.map((transfer) => (
                      <div
                        key={`${group.currency}-${transfer.fromUserId}-${transfer.toUserId}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-surface px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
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

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right font-mono tabular-nums">
                            <p className="text-xs font-bold text-foreground">
                              {formatMinorAmount(
                                transfer.amountMinor,
                                transfer.currency,
                              )}
                            </p>
                            {transfer.currency !== baseCurrency ? (
                              <p className="text-[10px] text-muted-foreground">
                                {transfer.referenceBaseMinor !== null
                                  ? `≈ ${formatMinorAmount(transfer.referenceBaseMinor, baseCurrency)}`
                                  : "參考匯率缺"}
                              </p>
                            ) : null}
                          </div>

                          {canEdit ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onRecordRepayment(transfer)}
                              className="h-7 bg-card px-2 text-[11px]"
                            >
                              標記已還款
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Per-currency Member Net Balances */}
                <div className="space-y-1 border-t border-dashed border-border pt-2">
                  {group.balances
                    .filter(
                      (b) =>
                        b.paidMinor !== 0 ||
                        b.shareMinor !== 0 ||
                        b.settledOutMinor !== 0 ||
                        b.settledInMinor !== 0,
                    )
                    .map((b) => (
                      <div
                        key={`${group.currency}-bal-${b.userId}`}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate text-muted-foreground">
                          {b.userName}
                          <span className="ml-1.5 font-mono tabular-nums">
                            (付 {formatMinorAmount(b.paidMinor, group.currency)} ·
                            應 {formatMinorAmount(b.shareMinor, group.currency)}
                            {b.settledOutMinor > 0 || b.settledInMinor > 0
                              ? ` · 已銷 ${formatMinorAmount(b.settledOutMinor - b.settledInMinor, group.currency)}`
                              : ""}
                            )
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-mono font-semibold tabular-nums",
                            b.netMinor > 0
                              ? "text-[color:var(--stamp-lodging)]"
                              : b.netMinor < 0
                                ? "text-[color:var(--stamp-food)]"
                                : "text-muted-foreground",
                          )}
                        >
                          {b.netMinor > 0 ? "+" : ""}
                          {formatMinorAmount(b.netMinor, group.currency)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Recorded Settlements History */}
      <Card
        data-testid="settlements-history"
        className="overflow-hidden border-border bg-card"
      >
        <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
          <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            已銷帳紀錄
          </span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            共 {settlements.length} 筆
          </span>
        </div>

        <div className="divide-y divide-border bg-surface">
          {settlements.length === 0 ? (
            <p className="px-4 py-3 text-xs text-muted-foreground">
              尚無還款銷帳紀錄。可從上方待結算建議點擊「標記已還款」。
            </p>
          ) : (
            settlements.map((item) => {
              const isBusy = busySettlementId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <span className="truncate">{item.fromUserName}</span>
                      <ArrowRight
                        className="h-3 w-3 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.toUserName}</span>
                    </div>
                    <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {new Date(item.settledAt).toISOString().slice(0, 10)}
                      {item.note ? ` · ${item.note}` : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-foreground tabular-nums">
                      {formatMinorAmount(item.amountMinor, item.currency)}
                    </span>
                    {canEdit ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        aria-label="刪除銷帳紀錄"
                        onClick={() => onDeleteSettlement(item.id)}
                        className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
