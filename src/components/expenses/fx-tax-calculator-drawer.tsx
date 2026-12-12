"use client";

import { useMemo, useState } from "react";
import { Calculator, Loader2, Receipt, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COMMON_CURRENCIES } from "@/lib/constants";
import { resolveEffectiveFxRate } from "@/lib/fx";
import {
  formatMinorAmount,
  formatMinorNumeric,
  formatRateNumber,
  getCurrencyExponent,
  parseMajorAmountToMinor,
} from "@/lib/money";
import {
  computeTaxFreeConversion,
  type TaxFreePreset,
} from "@/lib/tax-calculator";

export interface CalculatorExpenseTransferDraft {
  title: string;
  currency: string;
  amount: string;
  exchangeRateOverride: string;
}

interface FxTaxCalculatorDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  baseCurrency: string;
  lockedFxRates: Record<string, number>;
  liveRatesToBase: Record<string, number> | null;
  personalWeightedRates: Record<string, number>;
  canEdit: boolean;
  onTransferToExpense: (draft: CalculatorExpenseTransferDraft) => void;
  onShoppingAdded: () => void;
}

export function FxTaxCalculatorDrawer({
  open,
  onOpenChange,
  tripId,
  baseCurrency,
  lockedFxRates,
  liveRatesToBase,
  personalWeightedRates,
  canEdit,
  onTransferToExpense,
  onShoppingAdded,
}: FxTaxCalculatorDrawerProps) {
  const foreignCurrencies = useMemo(
    () => COMMON_CURRENCIES.filter((c) => c.value !== baseCurrency),
    [baseCurrency],
  );
  const [currency, setCurrency] = useState<string>(
    foreignCurrencies[0]?.value ?? "JPY",
  );
  const [amountText, setAmountText] = useState("");
  const [rateSource, setRateSource] = useState<"trip" | "personal">("trip");
  const [preset, setPreset] = useState<TaxFreePreset>("jp_10");
  const [customTaxPercent, setCustomTaxPercent] = useState("8");
  const [itemTitle, setItemTitle] = useState("");
  const [isAddingShopping, setIsAddingShopping] = useState(false);

  const personalRate = personalWeightedRates[currency] ?? null;
  const tripResolvedFx = resolveEffectiveFxRate({
    currency,
    baseCurrency,
    tripLockedRates: lockedFxRates,
    liveRatesToBase,
  });

  const activeRate =
    rateSource === "personal" && personalRate !== null
      ? personalRate
      : tripResolvedFx.rate;

  const grossMinor = parseMajorAmountToMinor(amountText, currency) ?? 0;

  const calculation = useMemo(
    () =>
      computeTaxFreeConversion({
        grossAmountMinor: grossMinor,
        currency,
        baseCurrency,
        fxRate: activeRate,
        preset,
        customTaxPercent: Number(customTaxPercent) || 0,
      }),
    [grossMinor, currency, baseCurrency, activeRate, preset, customTaxPercent],
  );

  function handleTransferToExpense() {
    if (grossMinor <= 0) {
      toast.error("請先輸入欲試算的外幣金額");
      return;
    }
    const effectiveNetMinor = calculation.netForeignMinor;
    onTransferToExpense({
      title: itemTitle.trim(),
      currency,
      amount: formatMinorNumeric(effectiveNetMinor, currency),
      exchangeRateOverride:
        rateSource === "personal" && personalRate !== null
          ? formatRateNumber(personalRate)
          : "",
    });
    onOpenChange(false);
  }

  async function handleAddToShopping() {
    if (grossMinor <= 0) {
      toast.error("請先輸入欲加入購物清單的金額");
      return;
    }
    const title = itemTitle.trim() || `${currency} 速算退稅採購`;
    setIsAddingShopping(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/shopping`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "personal",
          title,
          currency,
          budgetMinor: calculation.netForeignMinor,
          exchangeRateOverride:
            rateSource === "personal" && personalRate !== null
              ? personalRate
              : null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "加入購物清單失敗");
        return;
      }
      toast.success(`已加入購物清單「${title}」`);
      onShoppingAdded();
      onOpenChange(false);
    } catch {
      toast.error("加入購物清單時發生異常");
    } finally {
      setIsAddingShopping(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="fx-tax-calculator-dialog"
        className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-md overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calculator className="h-4 w-4" aria-hidden="true" />
            <span>匯率與退稅速算機</span>
          </DialogTitle>
          <DialogDescription>
            免切換頁面即時估算含稅／退稅實付金額，可一鍵轉入記帳或個人購物清單。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="calc-currency-select">外幣幣種</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="calc-currency-select" data-testid="calc-currency-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {foreignCurrencies.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="calc-amount-input">標價金額（{currency}）</Label>
              <Input
                id="calc-amount-input"
                data-testid="calc-amount-input"
                type="text"
                inputMode="decimal"
                placeholder={
                  getCurrencyExponent(currency) === 0 ? "11000" : "100.00"
                }
                className="font-mono tabular-nums"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="calc-title-input">品項名稱（轉入用，可選）</Label>
            <Input
              id="calc-title-input"
              data-testid="calc-title-input"
              type="text"
              maxLength={120}
              placeholder="例如：藥妝退稅／百貨免稅"
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
            />
          </div>

          {/* FX Source Switch */}
          <div className="space-y-1.5 rounded-sm border border-border bg-card p-3">
            <p className="font-mono text-[11px] font-semibold text-muted-foreground uppercase">
              套用匯率來源
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="calc-rate-trip-btn"
                variant={rateSource === "trip" ? "default" : "outline"}
                onClick={() => setRateSource("trip")}
                className="min-h-[44px] px-3 text-xs"
              >
                旅程匯率
                {tripResolvedFx.rate !== null
                  ? ` (${formatRateNumber(tripResolvedFx.rate)})`
                  : "（暫無）"}
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="calc-rate-personal-btn"
                disabled={personalRate === null}
                variant={rateSource === "personal" ? "default" : "outline"}
                onClick={() => setRateSource("personal")}
                className="min-h-[44px] px-3 text-xs"
              >
                個人加權匯率
                {personalRate !== null
                  ? ` (${formatRateNumber(personalRate)})`
                  : "（尚未建立）"}
              </Button>
            </div>
          </div>

          {/* Tax-free presets */}
          <div className="space-y-2 rounded-sm border border-border bg-card p-3">
            <p className="font-mono text-[11px] font-semibold text-muted-foreground uppercase">
              退稅／免稅試算快捷鍵
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="calc-preset-none"
                variant={preset === "none" ? "default" : "outline"}
                onClick={() => setPreset("none")}
                className="min-h-[44px] text-xs"
              >
                原價 0%
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="calc-preset-jp_10"
                variant={preset === "jp_10" ? "default" : "outline"}
                onClick={() => setPreset("jp_10")}
                className="min-h-[44px] text-xs"
              >
                日本免稅 10% (¥5,000)
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="calc-preset-kr_7"
                variant={preset === "kr_7" ? "default" : "outline"}
                onClick={() => setPreset("kr_7")}
                className="min-h-[44px] text-xs"
              >
                韓國退稅 ~7%
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="calc-preset-custom"
                variant={preset === "custom" ? "default" : "outline"}
                onClick={() => setPreset("custom")}
                className="min-h-[44px] text-xs"
              >
                自訂折扣／稅率
              </Button>
            </div>

            {preset === "custom" ? (
              <div className="flex items-center gap-2 pt-1">
                <Label htmlFor="calc-custom-pct" className="text-xs">
                  扣減百分比（0–30%）
                </Label>
                <Input
                  id="calc-custom-pct"
                  type="number"
                  min={0}
                  max={30}
                  className="h-9 w-24 font-mono text-xs tabular-nums"
                  value={customTaxPercent}
                  onChange={(e) => setCustomTaxPercent(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          {/* Calculation Readout */}
          <div className="space-y-1.5 rounded-md border border-border bg-surface p-4 font-mono tabular-nums">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>退稅後外幣實付</span>
              <strong
                data-testid="calc-result-foreign"
                className="text-sm text-foreground"
              >
                {formatMinorAmount(calculation.netForeignMinor, currency)}
              </strong>
            </div>
            {calculation.taxSavedMinor > 0 ? (
              <p className="text-[11px] text-[color:var(--stamp-lodging)]">
                已省下約 {formatMinorAmount(calculation.taxSavedMinor, currency)}
              </p>
            ) : !calculation.meetsThreshold && grossMinor > 0 ? (
              <p className="text-[11px] text-[color:var(--stamp-attraction)]">
                未達免稅門檻（{formatMinorAmount(calculation.thresholdMinor, currency)}），以原價計算
              </p>
            ) : null}

            <div className="border-t border-dashed border-border pt-2">
              <p className="text-[10px] text-muted-foreground uppercase">
                折合 {baseCurrency} 實付估算
              </p>
              <p
                data-testid="calc-result-base"
                className="text-xl font-bold text-foreground"
              >
                {calculation.convertedBaseMinor !== null
                  ? formatMinorAmount(calculation.convertedBaseMinor, baseCurrency)
                  : "暫無可用匯率"}
              </p>
            </div>
          </div>

          {canEdit ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                data-testid="calc-to-expense-btn"
                onClick={handleTransferToExpense}
                className="min-h-[44px] w-full text-xs"
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>轉入記帳</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="calc-to-shopping-btn"
                disabled={isAddingShopping}
                onClick={handleAddToShopping}
                className="min-h-[44px] w-full bg-card text-xs"
              >
                {isAddingShopping ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                )}
                <span>加入購物清單</span>
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
