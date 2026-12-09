"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Loader2, Lock, Tag, Users } from "lucide-react";
import { toast } from "sonner";
import {
  createShoppingItemAction,
  updateShoppingItemAction,
} from "@/actions/shopping";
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
import type { ShoppingScope, ShoppingStatus, TripRole } from "@/db/schema";
import { COMMON_CURRENCIES } from "@/lib/constants";
import {
  formatMinorNumeric,
  getCurrencyExponent,
  parseNonNegativeMajorAmountToMinor,
} from "@/lib/money";
import type { ShoppingItemDetail } from "@/services/shopping";

interface ShoppingItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  role: TripRole;
  defaultScope: ShoppingScope;
  defaultCurrency: string;
  editingItem?: ShoppingItemDetail | null;
  onSaved: () => void;
}

interface ShoppingFormState {
  scope: ShoppingScope;
  title: string;
  targetStore: string;
  recipientName: string;
  currency: string;
  budget: string;
  actual: string;
  quantity: string;
  taxFreeEligible: boolean;
  status: ShoppingStatus;
  note: string;
}

function buildInitialState(params: {
  role: TripRole;
  defaultScope: ShoppingScope;
  defaultCurrency: string;
  editingItem?: ShoppingItemDetail | null;
}): ShoppingFormState {
  const { role, defaultScope, defaultCurrency, editingItem } = params;
  const canEditShared = role === "owner" || role === "editor";

  if (editingItem) {
    return {
      scope: editingItem.scope,
      title: editingItem.title,
      targetStore: editingItem.targetStore ?? "",
      recipientName: editingItem.recipientName ?? "",
      currency: editingItem.currency,
      budget:
        editingItem.budgetMinor !== null
          ? formatMinorNumeric(editingItem.budgetMinor, editingItem.currency)
          : "",
      actual:
        editingItem.actualMinor !== null
          ? formatMinorNumeric(editingItem.actualMinor, editingItem.currency)
          : "",
      quantity: String(editingItem.quantity),
      taxFreeEligible: editingItem.taxFreeEligible,
      status: editingItem.status,
      note: editingItem.note ?? "",
    };
  }

  return {
    scope: canEditShared ? defaultScope : "personal",
    title: "",
    targetStore: "",
    recipientName: "",
    currency: defaultCurrency,
    budget: "",
    actual: "",
    quantity: "1",
    taxFreeEligible: false,
    status: "planned",
    note: "",
  };
}

export function ShoppingItemDialog({
  open,
  onOpenChange,
  tripId,
  role,
  defaultScope,
  defaultCurrency,
  editingItem = null,
  onSaved,
}: ShoppingItemDialogProps) {
  const canEditShared = role === "owner" || role === "editor";
  const [form, setForm] = useState<ShoppingFormState>(() =>
    buildInitialState({ role, defaultScope, defaultCurrency, editingItem }),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setForm(
        buildInitialState({ role, defaultScope, defaultCurrency, editingItem }),
      );
    }
  }, [open, role, defaultScope, defaultCurrency, editingItem]);

  const currencyOptions = useMemo(() => {
    const seen = new Set<string>(COMMON_CURRENCIES.map((c) => c.value));
    const list: Array<{ value: string; label: string }> = [
      ...COMMON_CURRENCIES,
    ];
    if (!seen.has(defaultCurrency)) {
      list.unshift({ value: defaultCurrency, label: defaultCurrency });
    }
    if (editingItem && !seen.has(editingItem.currency)) {
      list.push({ value: editingItem.currency, label: editingItem.currency });
    }
    return list;
  }, [defaultCurrency, editingItem]);

  const isLinked = Boolean(editingItem?.linkedExpenseId);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const qty = Number(form.quantity.trim());
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
      const msg = "數量須為 1 至 999 的整數";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    let budgetMinor: number | null = null;
    if (form.budget.trim().length > 0) {
      budgetMinor = parseNonNegativeMajorAmountToMinor(
        form.budget,
        form.currency,
      );
      if (budgetMinor === null) {
        const msg = "預算金額格式無效";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
    }

    let actualMinor: number | null = null;
    if (form.actual.trim().length > 0) {
      actualMinor = parseNonNegativeMajorAmountToMinor(
        form.actual,
        form.currency,
      );
      if (actualMinor === null) {
        const msg = "實買金額格式無效";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const payload = {
        ...(isLinked ? {} : { scope: form.scope }),
        title: form.title,
        targetStore: form.targetStore.trim() || null,
        recipientName: form.recipientName.trim() || null,
        currency: form.currency,
        budgetMinor,
        actualMinor,
        quantity: qty,
        taxFreeEligible: form.taxFreeEligible,
        status: form.status,
        note: form.note.trim() || null,
      };

      const res = editingItem
        ? await updateShoppingItemAction(tripId, editingItem.id, payload)
        : await createShoppingItemAction(tripId, {
            ...payload,
            scope: form.scope,
          });

      if (!res.ok) {
        setErrorMessage(res.message);
        toast.error(res.message);
        return;
      }

      toast.success(editingItem ? "已更新購物項目" : "已新增購物項目");
      onOpenChange(false);
      onSaved();
    } catch {
      const msg = "儲存購物項目時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingItem ? "編輯購物／代購項目" : "新增購物／代購項目"}
          </DialogTitle>
          <DialogDescription>
            記錄目標店舖、代購對象與退稅標記；購得後可一鍵轉入分帳。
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

          {/* Scope Toggle */}
          <div className="space-y-1.5">
            <span className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              清單歸屬
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={form.scope === "personal" ? "default" : "outline"}
                size="sm"
                data-testid="shopping-form-scope-personal"
                disabled={isSubmitting || isLinked}
                onClick={() => setForm({ ...form, scope: "personal" })}
                className="justify-start gap-1.5 text-xs"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>個人購物（僅自己）</span>
              </Button>
              <Button
                type="button"
                variant={form.scope === "shared" ? "default" : "outline"}
                size="sm"
                data-testid="shopping-form-scope-shared"
                disabled={isSubmitting || !canEditShared || isLinked}
                onClick={() => setForm({ ...form, scope: "shared" })}
                className="justify-start gap-1.5 text-xs"
              >
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>團隊共用採購</span>
              </Button>
            </div>
            {isLinked ? (
              <p className="text-[11px] text-muted-foreground">
                此項目已轉入分帳；此處修改金額為單向快照，不會自動更改已入帳金額。
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shopping-title">商品名稱</Label>
            <Input
              id="shopping-title"
              type="text"
              placeholder="例如：幫阿妹買藥妝／合利他命 EX"
              maxLength={120}
              required
              disabled={isSubmitting}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="shopping-store">目標店舖／商場（可選）</Label>
              <Input
                id="shopping-store"
                type="text"
                placeholder="例如：唐吉訶德新宿／大丸百貨"
                maxLength={100}
                disabled={isSubmitting}
                value={form.targetStore}
                onChange={(e) =>
                  setForm({ ...form, targetStore: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shopping-recipient">代購對象（可選）</Label>
              <Input
                id="shopping-recipient"
                type="text"
                placeholder="例如：阿妹（留空表自用或團購）"
                maxLength={60}
                disabled={isSubmitting}
                value={form.recipientName}
                onChange={(e) =>
                  setForm({ ...form, recipientName: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="shopping-currency">幣種</Label>
              <Select
                disabled={isSubmitting}
                value={form.currency}
                onValueChange={(currency) => setForm({ ...form, currency })}
              >
                <SelectTrigger id="shopping-currency">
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
              <Label htmlFor="shopping-quantity">數量</Label>
              <Input
                id="shopping-quantity"
                type="number"
                min={1}
                max={999}
                required
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </div>

            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <Label htmlFor="shopping-status">採購狀態</Label>
              <Select
                disabled={isSubmitting}
                value={form.status}
                onValueChange={(value) =>
                  setForm({ ...form, status: value as ShoppingStatus })
                }
              >
                <SelectTrigger id="shopping-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="planned">待買</SelectItem>
                  <SelectItem value="purchased">已買</SelectItem>
                  <SelectItem value="skipped">略過</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="shopping-budget">
                預算金額（{form.currency}）
              </Label>
              <Input
                id="shopping-budget"
                type="text"
                inputMode="decimal"
                placeholder={
                  getCurrencyExponent(form.currency) === 0 ? "5000" : "150.00"
                }
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.budget}
                onChange={(e) => setForm({ ...form, budget: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shopping-actual">
                實買金額（{form.currency}）
              </Label>
              <Input
                id="shopping-actual"
                type="text"
                inputMode="decimal"
                placeholder={
                  getCurrencyExponent(form.currency) === 0 ? "4800" : "145.00"
                }
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.actual}
                onChange={(e) => setForm({ ...form, actual: e.target.value })}
              />
            </div>
          </div>

          <div className="rounded-md border border-border bg-card p-3">
            <label
              htmlFor="shopping-tax-free"
              className="flex cursor-pointer items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>適用退稅標記（Tax-Free）</span>
              </div>
              <input
                id="shopping-tax-free"
                data-testid="shopping-tax-free-toggle"
                type="checkbox"
                checked={form.taxFreeEligible}
                disabled={isSubmitting}
                onChange={(e) =>
                  setForm({ ...form, taxFreeEligible: e.target.checked })
                }
                className="h-4 w-4 shrink-0 rounded border-border accent-foreground"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shopping-note">備註（可選）</Label>
            <Textarea
              id="shopping-note"
              placeholder="指定型號、容量、退稅門檻或代購拆算備忘"
              maxLength={500}
              disabled={isSubmitting}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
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
              <span>{editingItem ? "儲存變更" : "加入購物清單"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
