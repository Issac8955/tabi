"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Globe, Loader2, RefreshCw, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { updateTripFinanceSettingsAction } from "@/actions/expenses";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { COMMON_CURRENCIES } from "@/lib/constants";
import {
  formatMinorNumeric,
  formatRateNumber,
  parseNonNegativeMajorAmountToMinor,
} from "@/lib/money";

export interface TripFinanceSettingsPatch {
  budgetLimitMinor?: number | null;
  lockedFxRates?: Record<string, number>;
}

interface FxBudgetSettingsCardProps {
  tripId: string;
  baseCurrency: string;
  initialBudgetLimitMinor: number | null;
  lockedFxRates: Record<string, number>;
  liveFx: {
    date: string | null;
    ratesToBase: Record<string, number> | null;
    unavailable: boolean;
  };
  canEdit: boolean;
  onUpdated?: (patch: TripFinanceSettingsPatch) => void;
}

export function FxBudgetSettingsCard({
  tripId,
  baseCurrency,
  initialBudgetLimitMinor,
  lockedFxRates,
  liveFx,
  canEdit,
  onUpdated,
}: FxBudgetSettingsCardProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const effectiveCanEdit = canEdit && isOnline;
  const foreignCurrencies = useMemo(
    () => COMMON_CURRENCIES.filter((c) => c.value !== baseCurrency),
    [baseCurrency],
  );

  const [budgetInput, setBudgetInput] = useState<string>(() =>
    initialBudgetLimitMinor !== null
      ? formatMinorNumeric(initialBudgetLimitMinor, baseCurrency)
      : "",
  );
  const [rateCurrency, setRateCurrency] = useState<string>(
    foreignCurrencies[0]?.value ?? "JPY",
  );
  const [rateInput, setRateInput] = useState<string>(() => {
    const existing = lockedFxRates[foreignCurrencies[0]?.value ?? "JPY"];
    return existing ? formatRateNumber(existing) : "";
  });
  const [isSavingBudget, setIsSavingBudget] = useState(false);
  const [isSavingRates, setIsSavingRates] = useState(false);

  const lockedEntries = Object.entries(lockedFxRates).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  const liveEntries = useMemo(() => {
    if (!liveFx.ratesToBase) return [];
    const commonCodes = new Set<string>(COMMON_CURRENCIES.map((c) => c.value));
    return Object.entries(liveFx.ratesToBase)
      .filter(([code]) => commonCodes.has(code) && code !== baseCurrency)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 6);
  }, [liveFx.ratesToBase, baseCurrency]);

  async function handleSaveBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;

    const trimmed = budgetInput.trim();
    let nextBudgetMinor: number | null = null;
    if (trimmed.length > 0) {
      const parsed = parseNonNegativeMajorAmountToMinor(trimmed, baseCurrency);
      if (parsed === null) {
        toast.error("請輸入有效的非負整數或小數預算上限");
        return;
      }
      nextBudgetMinor = parsed;
    }

    setIsSavingBudget(true);
    try {
      const res = await updateTripFinanceSettingsAction(tripId, {
        budgetLimitMinor: nextBudgetMinor,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        nextBudgetMinor === null
          ? "已清除旅程預算上限"
          : `已更新預算上限 (${baseCurrency})`,
      );
      if (onUpdated) {
        onUpdated({ budgetLimitMinor: res.data.trip.budgetLimitMinor });
      } else {
        router.refresh();
      }
    } catch {
      toast.error("更新預算上限時發生異常，請稍後再試。");
    } finally {
      setIsSavingBudget(false);
    }
  }

  async function persistLockedRates(nextRates: Record<string, number>) {
    setIsSavingRates(true);
    try {
      const res = await updateTripFinanceSettingsAction(tripId, {
        lockedFxRates: Object.keys(nextRates).length > 0 ? nextRates : null,
      });
      if (!res.ok) {
        toast.error(res.message);
        return false;
      }
      if (onUpdated) {
        onUpdated({ lockedFxRates: res.data.trip.lockedFxRates ?? {} });
      } else {
        router.refresh();
      }
      return true;
    } catch {
      toast.error("更新旅程鎖定匯率時發生異常，請稍後再試。");
      return false;
    } finally {
      setIsSavingRates(false);
    }
  }

  async function handleSaveLockedRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;

    const rateNum = Number(rateInput.trim());
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      toast.error("所有匯率必須為大於 0 的數字");
      return;
    }

    const ok = await persistLockedRates({
      ...lockedFxRates,
      [rateCurrency]: rateNum,
    });
    if (ok) {
      toast.success(
        `已鎖定 1 ${rateCurrency} = ${formatRateNumber(rateNum)} ${baseCurrency}`,
      );
    }
  }

  async function handleLockLiveRate(currency: string, rate: number) {
    if (!canEdit) return;
    const ok = await persistLockedRates({
      ...lockedFxRates,
      [currency]: rate,
    });
    if (ok) {
      if (currency === rateCurrency) {
        setRateInput(formatRateNumber(rate));
      }
      toast.success(
        `已將即時匯率鎖定：1 ${currency} = ${formatRateNumber(rate)} ${baseCurrency}`,
      );
    }
  }

  async function handleDeleteLockedRate(currency: string) {
    if (!canEdit) return;
    const next = { ...lockedFxRates };
    delete next[currency];
    const ok = await persistLockedRates(next);
    if (ok) {
      toast.success(`已移除 ${currency} 旅程鎖匯`);
    }
  }

  return (
    <div className="space-y-4">
      {/* Trip Budget Limit */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>BUDGET LIMIT</span>
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {baseCurrency}
          </span>
        </div>

        <form onSubmit={handleSaveBudget} className="space-y-2.5 bg-surface p-4">
          <Label htmlFor="trip-budget-limit" className="text-xs">
            團體預算上限（留空表示不設上限）
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id="trip-budget-limit"
              data-testid="trip-budget-limit-input"
              type="text"
              inputMode="decimal"
              placeholder="例如：15000"
              disabled={!effectiveCanEdit || isSavingBudget}
              className="h-8 flex-1 font-mono text-xs tabular-nums"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
            />
            {canEdit ? (
              <Button
                type="submit"
                size="sm"
                variant="outline"
                data-testid="save-budget-limit-btn"
                disabled={isSavingBudget || !isOnline}
                className="h-8 shrink-0 bg-card px-2.5 text-xs"
              >
                {isSavingBudget ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : null}
                <span>儲存預算</span>
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {/* 3-Tier FX Settings & Frankfurter Live Reference */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>FX RATES · {baseCurrency}</span>
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            鎖匯 → 即時參考
          </span>
        </div>

        <div className="space-y-3 bg-surface p-4">
          {lockedEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              尚未設定旅程鎖定匯率；未鎖定幣種將自動參考 Frankfurter 即時匯率。
            </p>
          ) : (
            <div className="space-y-1.5">
              {lockedEntries.map(([currency, rate]) => (
                <div
                  key={currency}
                  className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-2.5 py-1.5 font-mono text-xs tabular-nums"
                >
                  <span className="font-semibold text-foreground">
                    1 {currency}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">
                      = {formatRateNumber(rate)} {baseCurrency}
                    </span>
                    {canEdit ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSavingRates || !isOnline}
                        aria-label={`移除 ${currency} 鎖匯`}
                        onClick={() => handleDeleteLockedRate(currency)}
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canEdit && foreignCurrencies.length > 0 ? (
            <form
              onSubmit={handleSaveLockedRate}
              className="space-y-2 border-t border-dashed border-border pt-3"
            >
              <p className="text-[11px] font-medium text-muted-foreground">
                鎖定旅程參考匯率（1 外幣 = ? {baseCurrency}）
              </p>
              <div className="flex items-center gap-2">
                <Select
                  disabled={isSavingRates || !isOnline}
                  value={rateCurrency}
                  onValueChange={(next) => {
                    setRateCurrency(next);
                    const existing = lockedFxRates[next];
                    setRateInput(existing ? formatRateNumber(existing) : "");
                  }}
                >
                  <SelectTrigger className="h-8 w-24 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {foreignCurrencies.map((c) => (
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
                  disabled={isSavingRates || !isOnline}
                  className="h-8 flex-1 font-mono text-xs tabular-nums"
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                />

                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={
                    isSavingRates || !isOnline || rateInput.trim().length === 0
                  }
                  className="h-8 shrink-0 bg-card px-2.5 text-xs"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>鎖定</span>
                </Button>
              </div>
            </form>
          ) : null}

          {/* Frankfurter Live Reference */}
          <div className="space-y-1.5 border-t border-dashed border-border pt-3">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
              <span>FRANKFURTER LIVE</span>
              <span>
                {!isOnline
                  ? "離線模式"
                  : (liveFx.date ?? "離線／暫不可用")}
              </span>
            </div>
            {!isOnline ? (
              <p
                data-testid="fx-offline-notice"
                className="text-[11px] text-muted-foreground"
              >
                {liveEntries.length > 0
                  ? "離線模式（顯示最後快取參考匯率，仍可檢視旅程鎖匯）"
                  : "離線模式（暫無即時參考匯率數據，仍可檢視旅程鎖匯）"}
              </p>
            ) : null}
            {liveEntries.length === 0 ? (
              isOnline ? (
                <p className="text-[11px] text-muted-foreground">
                  目前無法取得 Frankfurter 即時匯率，仍可使用旅程鎖匯或單筆覆寫正常記帳。
                </p>
              ) : null
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {liveEntries.map(([code, rate]) => (
                  <button
                    key={code}
                    type="button"
                    disabled={!effectiveCanEdit || isSavingRates}
                    onClick={() => handleLockLiveRate(code, rate)}
                    title={effectiveCanEdit ? "點擊鎖定為旅程匯率" : undefined}
                    className="rounded-sm border border-border bg-card px-2 py-1 font-mono text-[11px] text-foreground tabular-nums hover:bg-accent disabled:cursor-default"
                  >
                    1 {code}={formatRateNumber(rate)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
