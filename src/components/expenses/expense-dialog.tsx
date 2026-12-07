"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  createExpenseAction,
  updateExpenseAction,
} from "@/actions/expenses";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import {
  CATEGORY_META,
  COMMON_CURRENCIES,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import {
  convertToBaseMinor,
  EXCHANGE_RATE_SCALE,
  formatExchangeRateMicros,
  formatMinorAmount,
  formatMinorNumeric,
  getCurrencyExponent,
  parseExchangeRateToMicros,
  parseMajorAmountToMinor,
} from "@/lib/money";
import { allocateEqualSplitMinor } from "@/lib/settlement";
import { cn } from "@/lib/utils";
import type {
  ExpenseDetail,
  ExpenseItineraryOption,
  ExpenseParticipantOption,
  TripExchangeRateRecord,
} from "@/services/expenses";

interface ExpenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  baseCurrency: string;
  defaultDate: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  itineraryItems: ExpenseItineraryOption[];
  exchangeRates: TripExchangeRateRecord[];
  editingExpense?: ExpenseDetail | null;
  onSaved: () => void;
}

interface ExpenseFormState {
  title: string;
  category: ItineraryCategory;
  expenseDate: string;
  itineraryItemId: string; // "none" or itemId
  paidByUserId: string;
  currency: string;
  amount: string;
  exchangeRate: string;
  saveExchangeRate: boolean;
  splitMode: "equal" | "custom";
  equalUserIds: string[];
  customShares: Record<string, string>;
  notes: string;
}

const NO_ITINERARY_ITEM = "__none__";

function buildParticipantOptions(
  members: ExpenseParticipantOption[],
  editingExpense?: ExpenseDetail | null,
): Array<{ userId: string; userName: string }> {
  const seen = new Map<string, string>();
  for (const m of members) {
    seen.set(m.userId, m.userName);
  }
  if (editingExpense) {
    if (!seen.has(editingExpense.paidByUserId)) {
      seen.set(editingExpense.paidByUserId, editingExpense.paidByUserName);
    }
    for (const split of editingExpense.splits) {
      if (!seen.has(split.userId)) {
        seen.set(split.userId, split.userName);
      }
    }
  }
  return Array.from(seen.entries()).map(([userId, userName]) => ({
    userId,
    userName,
  }));
}

function buildInitialState(params: {
  baseCurrency: string;
  defaultDate: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  exchangeRates: TripExchangeRateRecord[];
  editingExpense?: ExpenseDetail | null;
}): ExpenseFormState {
  const {
    baseCurrency,
    defaultDate,
    currentUserId,
    members,
    exchangeRates,
    editingExpense,
  } = params;

  const rateByCurrency = new Map(
    exchangeRates.map((r) => [r.currency, r.rateToBaseMicros]),
  );

  if (editingExpense) {
    const customShares: Record<string, string> = {};
    for (const split of editingExpense.splits) {
      customShares[split.userId] = formatMinorNumeric(
        split.shareMinor,
        editingExpense.currency,
      );
    }

    return {
      title: editingExpense.title,
      category: editingExpense.category,
      expenseDate: editingExpense.expenseDate,
      itineraryItemId: editingExpense.itineraryItemId ?? NO_ITINERARY_ITEM,
      paidByUserId: editingExpense.paidByUserId,
      currency: editingExpense.currency,
      amount: formatMinorNumeric(
        editingExpense.amountMinor,
        editingExpense.currency,
      ),
      exchangeRate:
        editingExpense.currency === baseCurrency
          ? "1"
          : formatExchangeRateMicros(editingExpense.exchangeRateMicros),
      saveExchangeRate: true,
      splitMode: editingExpense.splitMode,
      equalUserIds: editingExpense.splits.map((s) => s.userId),
      customShares,
      notes: editingExpense.notes ?? "",
    };
  }

  const fallbackCurrency = baseCurrency;
  const savedRate = rateByCurrency.get(fallbackCurrency);

  return {
    title: "",
    category: "food",
    expenseDate: defaultDate,
    itineraryItemId: NO_ITINERARY_ITEM,
    paidByUserId: members.some((m) => m.userId === currentUserId)
      ? currentUserId
      : (members[0]?.userId ?? currentUserId),
    currency: fallbackCurrency,
    amount: "",
    exchangeRate: savedRate ? formatExchangeRateMicros(savedRate) : "1",
    saveExchangeRate: true,
    splitMode: "equal",
    equalUserIds: members.map((m) => m.userId),
    customShares: {},
    notes: "",
  };
}

export function ExpenseDialog({
  open,
  onOpenChange,
  tripId,
  baseCurrency,
  defaultDate,
  currentUserId,
  members,
  itineraryItems,
  exchangeRates,
  editingExpense = null,
  onSaved,
}: ExpenseDialogProps) {
  const [form, setForm] = useState<ExpenseFormState>(() =>
    buildInitialState({
      baseCurrency,
      defaultDate,
      currentUserId,
      members,
      exchangeRates,
      editingExpense,
    }),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setForm(
        buildInitialState({
          baseCurrency,
          defaultDate,
          currentUserId,
          members,
          exchangeRates,
          editingExpense,
        }),
      );
    }
  }, [
    open,
    baseCurrency,
    defaultDate,
    currentUserId,
    members,
    exchangeRates,
    editingExpense,
  ]);

  const participants = useMemo(
    () => buildParticipantOptions(members, editingExpense),
    [members, editingExpense],
  );

  const currencyOptions = useMemo(() => {
    const seen = new Set<string>(COMMON_CURRENCIES.map((c) => c.value));
    const list: Array<{ value: string; label: string }> = [
      ...COMMON_CURRENCIES,
    ];
    if (!seen.has(baseCurrency)) {
      list.unshift({ value: baseCurrency, label: baseCurrency });
    }
    if (editingExpense && !seen.has(editingExpense.currency)) {
      list.push({
        value: editingExpense.currency,
        label: editingExpense.currency,
      });
    }
    return list;
  }, [baseCurrency, editingExpense]);

  const isForeignCurrency = form.currency !== baseCurrency;
  const parsedAmountMinor = parseMajorAmountToMinor(form.amount, form.currency);
  const parsedRateMicros = isForeignCurrency
    ? parseExchangeRateToMicros(form.exchangeRate)
    : EXCHANGE_RATE_SCALE;

  const convertedBasePreview =
    parsedAmountMinor !== null && parsedRateMicros !== null
      ? convertToBaseMinor(
          parsedAmountMinor,
          form.currency,
          baseCurrency,
          parsedRateMicros,
        )
      : null;

  const equalEstimatePerPerson = useMemo(() => {
    if (
      form.splitMode !== "equal" ||
      parsedAmountMinor === null ||
      form.equalUserIds.length === 0
    ) {
      return null;
    }
    const shares = allocateEqualSplitMinor(
      parsedAmountMinor,
      form.equalUserIds.length,
    );
    return shares[0] ?? null;
  }, [form.splitMode, parsedAmountMinor, form.equalUserIds.length]);

  const customValidation = useMemo(() => {
    if (form.splitMode !== "custom") {
      return null;
    }

    const exponent = getCurrencyExponent(form.currency);
    let sum = 0;
    let hasInvalid = false;

    for (const p of participants) {
      const raw = (form.customShares[p.userId] ?? "").trim();
      if (!raw || raw === "0" || raw === "0.0" || raw === "0.00") {
        continue;
      }
      const parsed = parseMajorAmountToMinor(raw, form.currency);
      if (parsed === null) {
        hasInvalid = true;
      } else {
        sum += parsed;
      }
    }

    return {
      exponent,
      sumMinor: sum,
      hasInvalid,
      diffMinor: parsedAmountMinor !== null ? parsedAmountMinor - sum : null,
    };
  }, [form.splitMode, form.currency, form.customShares, participants, parsedAmountMinor]);

  function handleCurrencyChange(nextCurrency: string) {
    const saved = exchangeRates.find((r) => r.currency === nextCurrency);
    setForm((prev) => ({
      ...prev,
      currency: nextCurrency,
      exchangeRate:
        nextCurrency === baseCurrency
          ? "1"
          : saved
            ? formatExchangeRateMicros(saved.rateToBaseMicros)
            : prev.currency === baseCurrency
              ? ""
              : prev.exchangeRate,
    }));
  }

  function toggleEqualParticipant(userId: string) {
    setForm((prev) => {
      const exists = prev.equalUserIds.includes(userId);
      const next = exists
        ? prev.equalUserIds.filter((id) => id !== userId)
        : [...prev.equalUserIds, userId];
      return { ...prev, equalUserIds: next };
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (parsedAmountMinor === null) {
      const msg = "請輸入有效的正數金額";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (isForeignCurrency && parsedRateMicros === null) {
      const msg = `請輸入有效的 ${form.currency} 兌 ${baseCurrency} 匯率（最多 6 位小數）`;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    let splitsPayload: Array<{ userId: string; shareMinor?: number }> = [];

    if (form.splitMode === "equal") {
      if (form.equalUserIds.length === 0) {
        const msg = "至少須選擇一位分攤成員";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      splitsPayload = form.equalUserIds.map((userId) => ({ userId }));
    } else {
      const entries: Array<{ userId: string; shareMinor: number }> = [];
      let sum = 0;

      for (const p of participants) {
        const raw = (form.customShares[p.userId] ?? "").trim();
        if (!raw || Number(raw) === 0) {
          continue;
        }
        const minor = parseMajorAmountToMinor(raw, form.currency);
        if (minor === null) {
          const msg = `${p.userName} 的分攤金額格式無效`;
          setErrorMessage(msg);
          toast.error(msg);
          return;
        }
        entries.push({ userId: p.userId, shareMinor: minor });
        sum += minor;
      }

      if (entries.length === 0 || sum !== parsedAmountMinor) {
        const msg = "自訂分攤金額總和必須等於支出總金額";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      splitsPayload = entries;
    }

    setIsSubmitting(true);
    const payload = {
      title: form.title,
      category: form.category,
      expenseDate: form.expenseDate,
      itineraryItemId:
        form.itineraryItemId === NO_ITINERARY_ITEM ? null : form.itineraryItemId,
      paidByUserId: form.paidByUserId,
      currency: form.currency,
      amountMinor: parsedAmountMinor,
      exchangeRateMicros: parsedRateMicros ?? EXCHANGE_RATE_SCALE,
      saveExchangeRate: isForeignCurrency ? form.saveExchangeRate : false,
      splitMode: form.splitMode,
      splits: splitsPayload,
      notes: form.notes || null,
    };

    try {
      const result = editingExpense
        ? await updateExpenseAction(tripId, editingExpense.id, payload)
        : await createExpenseAction(tripId, payload);

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(editingExpense ? "已更新支出紀錄" : "已新增支出紀錄");
      onOpenChange(false);
      onSaved();
    } catch {
      const msg = "儲存支出紀錄時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editingExpense ? "編輯支出紀錄" : "新增支出紀錄"}
          </DialogTitle>
          <DialogDescription>
            支援多幣種記帳與匯率快照，系統將以整數最小貨幣單位精確拆帳。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="expense-title">支出名稱</Label>
            <Input
              id="expense-title"
              type="text"
              placeholder="例如：築地海鮮丼／成田特快車票"
              maxLength={120}
              required
              disabled={isSubmitting}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="expense-category">支出分類</Label>
              <Select
                disabled={isSubmitting}
                value={form.category}
                onValueChange={(value) =>
                  setForm({ ...form, category: value as ItineraryCategory })
                }
              >
                <SelectTrigger id="expense-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ITINERARY_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {CATEGORY_META[category].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-date">支出日期</Label>
              <Input
                id="expense-date"
                type="date"
                required
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm({ ...form, expenseDate: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="expense-currency">消費幣種</Label>
              <Select
                disabled={isSubmitting}
                value={form.currency}
                onValueChange={handleCurrencyChange}
              >
                <SelectTrigger id="expense-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencyOptions.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-amount">
                總金額（{form.currency}）
              </Label>
              <Input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                placeholder={
                  getCurrencyExponent(form.currency) === 0 ? "4500" : "128.50"
                }
                required
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
          </div>

          {isForeignCurrency ? (
            <div className="space-y-2 rounded-md border border-border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="expense-fx-rate" className="text-xs font-semibold">
                  匯率設定（1 {form.currency} = ? {baseCurrency}）
                </Label>
                {convertedBasePreview !== null ? (
                  <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                    約 {formatMinorAmount(convertedBasePreview, baseCurrency)}
                  </span>
                ) : null}
              </div>

              <Input
                id="expense-fx-rate"
                type="text"
                inputMode="decimal"
                placeholder="例如：0.0523"
                required
                disabled={isSubmitting}
                className="bg-surface font-mono text-xs tabular-nums"
                value={form.exchangeRate}
                onChange={(e) =>
                  setForm({ ...form, exchangeRate: e.target.value })
                }
              />

              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.saveExchangeRate}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setForm({ ...form, saveExchangeRate: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-border accent-foreground"
                />
                <span>將此匯率儲存為此旅程 {form.currency} 的預設快照</span>
              </label>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="expense-payer">誰先付款</Label>
              <Select
                disabled={isSubmitting}
                value={form.paidByUserId}
                onValueChange={(paidByUserId) =>
                  setForm({ ...form, paidByUserId })
                }
              >
                <SelectTrigger id="expense-payer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {participants.map((p) => (
                    <SelectItem key={p.userId} value={p.userId}>
                      {p.userName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-itinerary-item">連動行程項目（可選）</Label>
              <Select
                disabled={isSubmitting}
                value={form.itineraryItemId}
                onValueChange={(itineraryItemId) =>
                  setForm({ ...form, itineraryItemId })
                }
              >
                <SelectTrigger id="expense-itinerary-item">
                  <SelectValue placeholder="不綁定行程項目" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ITINERARY_ITEM}>
                    不綁定特定行程項目
                  </SelectItem>
                  {itineraryItems.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      [{CATEGORY_META[item.category].label}] {item.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Split Mode & Participants */}
          <div className="space-y-3 rounded-md border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                分帳方式
              </span>

              <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={form.splitMode === "equal" ? "default" : "ghost"}
                  disabled={isSubmitting}
                  onClick={() => setForm({ ...form, splitMode: "equal" })}
                  className="h-7 px-2.5 text-xs"
                >
                  均分
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={form.splitMode === "custom" ? "default" : "ghost"}
                  disabled={isSubmitting}
                  onClick={() => setForm({ ...form, splitMode: "custom" })}
                  className="h-7 px-2.5 text-xs"
                >
                  自訂金額
                </Button>
              </div>
            </div>

            {form.splitMode === "equal" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {participants.map((p) => {
                    const selected = form.equalUserIds.includes(p.userId);
                    return (
                      <Button
                        key={p.userId}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        disabled={isSubmitting}
                        onClick={() => toggleEqualParticipant(p.userId)}
                        className={cn(
                          "h-7 gap-1 px-2.5 text-xs",
                          !selected && "bg-surface",
                        )}
                      >
                        {selected ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                        <span>{p.userName}</span>
                      </Button>
                    );
                  })}
                </div>

                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {equalEstimatePerPerson !== null
                    ? `共 ${form.equalUserIds.length} 人分攤 · 每人約 ${formatMinorAmount(equalEstimatePerPerson, form.currency)}`
                    : "請輸入金額並選擇至少一位分攤成員"}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {participants.map((p) => (
                  <div
                    key={p.userId}
                    className="flex items-center justify-between gap-3"
                  >
                    <Label
                      htmlFor={`custom-share-${p.userId}`}
                      className="min-w-0 flex-1 truncate text-xs"
                    >
                      {p.userName}
                    </Label>
                    <Input
                      id={`custom-share-${p.userId}`}
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      disabled={isSubmitting}
                      className="h-8 w-32 bg-surface text-right font-mono text-xs tabular-nums"
                      value={form.customShares[p.userId] ?? ""}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          customShares: {
                            ...prev.customShares,
                            [p.userId]: e.target.value,
                          },
                        }))
                      }
                    />
                  </div>
                ))}

                {customValidation ? (
                  <p
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      customValidation.diffMinor === 0 &&
                        !customValidation.hasInvalid
                        ? "text-[color:var(--stamp-lodging)]"
                        : "text-[color:var(--stamp-food)]",
                    )}
                  >
                    {customValidation.hasInvalid
                      ? "請輸入有效數字金額"
                      : customValidation.diffMinor === null
                        ? "請先輸入上方支出總金額"
                        : customValidation.diffMinor === 0
                          ? `分攤總和一致（${formatMinorAmount(customValidation.sumMinor, form.currency)}）`
                          : customValidation.diffMinor > 0
                            ? `尚差 ${formatMinorAmount(customValidation.diffMinor, form.currency)}`
                            : `超出 ${formatMinorAmount(Math.abs(customValidation.diffMinor), form.currency)}`}
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="expense-notes">備註（可選）</Label>
            <Textarea
              id="expense-notes"
              placeholder="付款備忘、單據明細或折讓說明"
              maxLength={1000}
              disabled={isSubmitting}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{editingExpense ? "儲存修改" : "新增支出"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
