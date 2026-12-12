"use client";

import { useState, type FormEvent } from "react";
import { Coins, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createFxBatchAction,
  deleteFxBatchAction,
} from "@/actions/expenses";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import type { FxBatchPairSummary } from "@/lib/fx-batches";
import {
  formatMinorAmount,
  formatRateNumber,
  getCurrencyExponent,
  parseMajorAmountToMinor,
} from "@/lib/money";
import type { UserFxBatchDetail } from "@/services/fx-batches";

interface PersonalFxBatchesPanelProps {
  tripId: string;
  baseCurrency: string;
  defaultDate: string;
  batches: UserFxBatchDetail[];
  summariesByPair: FxBatchPairSummary[];
  onUpdated: () => void;
}

export function PersonalFxBatchesPanel({
  tripId,
  baseCurrency,
  defaultDate,
  batches,
  summariesByPair,
  onUpdated,
}: PersonalFxBatchesPanelProps) {
  const foreignCurrencies = COMMON_CURRENCIES.filter(
    (c) => c.value !== baseCurrency,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [targetCurrency, setTargetCurrency] = useState<string>(
    foreignCurrencies[0]?.value ?? "JPY",
  );
  const [baseAmount, setBaseAmount] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [exchangedOn, setExchangedOn] = useState(defaultDate);
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleCreateBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const baseMinor = parseMajorAmountToMinor(baseAmount, baseCurrency);
    const targetMinor = parseMajorAmountToMinor(targetAmount, targetCurrency);
    if (baseMinor === null || targetMinor === null) {
      toast.error("請輸入有效的正數換匯金額");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createFxBatchAction(
        {
          tripId,
          baseCurrency,
          targetCurrency,
          baseAmountMinor: baseMinor,
          targetAmountMinor: targetMinor,
          exchangedOn,
          note: note.trim() || null,
        },
        tripId,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已記錄 ${targetCurrency} 分批唱錢成本`);
      setBaseAmount("");
      setTargetAmount("");
      setNote("");
      setDialogOpen(false);
      onUpdated();
    } catch {
      toast.error("新增分批換匯紀錄失敗");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteBatch(batchId: string) {
    setBusyId(batchId);
    try {
      const result = await deleteFxBatchAction(batchId, tripId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已刪除換匯批次");
      onUpdated();
    } catch {
      toast.error("刪除換匯批次失敗");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      data-testid="personal-fx-batches-panel"
      aria-label="個人分批唱錢成本庫"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              <Coins className="h-4 w-4" aria-hidden="true" />
              <span>PERSONAL FX BATCHES · 個人分批唱錢成本庫</span>
            </h2>
            <span
              style={{
                color: "var(--stamp-shopping)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-shopping) 45%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-shopping) 12%, transparent)",
              }}
              className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            >
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              <span>僅自己可見</span>
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            記錄不同時點找換外幣的實際成本，自動計算個人加權平均匯率（不影響團隊鎖匯或他人計算）。
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="fx-batch-add-btn"
          onClick={() => setDialogOpen(true)}
          className="min-h-[44px] bg-card px-3 text-xs"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>新增換匯批次</span>
        </Button>
      </div>

      {summariesByPair.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {summariesByPair.map((summary) => (
            <Card
              key={`${summary.baseCurrency}-${summary.targetCurrency}`}
              data-testid={`fx-weighted-card-${summary.targetCurrency}`}
              className="overflow-hidden border-border bg-card"
            >
              <div className="flex items-center justify-between border-b border-dashed border-border bg-secondary/45 px-3.5 py-2">
                <span className="font-mono text-xs font-bold text-foreground">
                  {summary.targetCurrency} / {summary.baseCurrency}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {summary.batchCount} 筆加權平均
                </span>
              </div>
              <div className="space-y-1 bg-surface p-3.5 font-mono tabular-nums">
                <p
                  data-testid={`fx-weighted-rate-${summary.targetCurrency}`}
                  className="text-base font-bold text-foreground"
                >
                  1 {summary.targetCurrency} = {formatRateNumber(summary.weightedRate)}{" "}
                  {summary.baseCurrency}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  累計兌得{" "}
                  {formatMinorAmount(
                    summary.totalTargetAmountMinor,
                    summary.targetCurrency,
                  )}{" "}
                  · 實付{" "}
                  {formatMinorAmount(
                    summary.totalBaseAmountMinor,
                    summary.baseCurrency,
                  )}
                </p>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {batches.length === 0 ? (
        <Card className="border-dashed border-border bg-card p-5 text-center text-xs text-muted-foreground">
          尚未建立個人換匯紀錄。新增後可於速算機或新增支出時一鍵帶入真實加權匯率。
        </Card>
      ) : (
        <Card className="overflow-hidden border-border bg-surface">
          <ul className="divide-y divide-dashed divide-border">
            {batches.map((batch) => (
              <li
                key={batch.id}
                data-testid={`fx-batch-row-${batch.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    <span className="text-[11px] text-muted-foreground">
                      {batch.exchangedOn}
                    </span>
                    <span className="font-semibold text-foreground">
                      {formatMinorAmount(batch.targetAmountMinor, batch.targetCurrency)}
                    </span>
                    <span className="text-muted-foreground">←</span>
                    <span>
                      {formatMinorAmount(batch.baseAmountMinor, batch.baseCurrency)}
                    </span>
                    <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 text-[10px]">
                      @{formatRateNumber(batch.batchRate)}
                    </span>
                  </div>
                  {batch.note ? (
                    <p className="truncate text-[11px] text-muted-foreground">
                      {batch.note}
                    </p>
                  ) : null}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busyId === batch.id}
                  aria-label={`刪除換匯紀錄 ${batch.exchangedOn}`}
                  data-testid={`fx-batch-delete-${batch.id}`}
                  onClick={() => handleDeleteBatch(batch.id)}
                  className="h-11 w-11 shrink-0 text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>新增個人換匯批次</DialogTitle>
            <DialogDescription>
              僅供你個人檢視與單筆匯率快速帶入，不會曝光於任何團友報表或公開連結。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateBatch} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fx-batch-target-currency">換入外幣</Label>
                <Select
                  disabled={isSubmitting}
                  value={targetCurrency}
                  onValueChange={setTargetCurrency}
                >
                  <SelectTrigger
                    id="fx-batch-target-currency"
                    data-testid="fx-batch-target-currency"
                  >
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
                <Label htmlFor="fx-batch-date">換匯日期</Label>
                <Input
                  id="fx-batch-date"
                  data-testid="fx-batch-date"
                  type="date"
                  required
                  disabled={isSubmitting}
                  className="font-mono tabular-nums"
                  value={exchangedOn}
                  onChange={(e) => setExchangedOn(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fx-batch-base-amount">
                  實付金額（{baseCurrency}）
                </Label>
                <Input
                  id="fx-batch-base-amount"
                  data-testid="fx-batch-base-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder={getCurrencyExponent(baseCurrency) === 0 ? "500" : "500.00"}
                  disabled={isSubmitting}
                  className="font-mono tabular-nums"
                  value={baseAmount}
                  onChange={(e) => setBaseAmount(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fx-batch-target-amount">
                  換得外幣（{targetCurrency}）
                </Label>
                <Input
                  id="fx-batch-target-amount"
                  data-testid="fx-batch-target-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder={
                    getCurrencyExponent(targetCurrency) === 0 ? "10000" : "100.00"
                  }
                  disabled={isSubmitting}
                  className="font-mono tabular-nums"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fx-batch-note">找換店／備註（可選）</Label>
              <Input
                id="fx-batch-note"
                data-testid="fx-batch-note"
                type="text"
                maxLength={200}
                placeholder="例如：中環百年找換店"
                disabled={isSubmitting}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setDialogOpen(false)}
                className="min-h-[44px]"
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="fx-batch-submit"
                disabled={isSubmitting}
                className="min-h-[44px]"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>儲存換匯批次</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
