"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Loader2, Lock, Tag } from "lucide-react";
import { toast } from "sonner";
import { convertShoppingItemToExpenseAction } from "@/actions/shopping";
import { Badge } from "@/components/ui/badge";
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
import {
  formatMinorNumeric,
  getCurrencyExponent,
  parseMajorAmountToMinor,
} from "@/lib/money";
import { resolveShoppingExpenseIsPersonal } from "@/lib/shopping";
import { cn } from "@/lib/utils";
import type { ExpenseParticipantOption } from "@/services/expenses";
import type { ShoppingItemDetail } from "@/services/shopping";

interface ConvertShoppingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  item: ShoppingItemDetail | null;
  onConverted: () => void;
}

export function ConvertShoppingDialog({
  open,
  onOpenChange,
  tripId,
  currentUserId,
  members,
  item,
  onConverted,
}: ConvertShoppingDialogProps) {
  const [amountInput, setAmountInput] = useState("");
  const [isPersonal, setIsPersonal] = useState(true);
  const [paidByUserId, setPaidByUserId] = useState(currentUserId);
  const [splitUserIds, setSplitUserIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open && item) {
      setErrorMessage(null);
      const prefillMinor = item.actualMinor ?? item.budgetMinor;
      setAmountInput(
        prefillMinor !== null && prefillMinor > 0
          ? formatMinorNumeric(prefillMinor, item.currency)
          : "",
      );
      setIsPersonal(
        resolveShoppingExpenseIsPersonal({
          scope: item.scope,
          recipientName: item.recipientName,
        }),
      );
      setPaidByUserId(
        members.some((m) => m.userId === currentUserId)
          ? currentUserId
          : (members[0]?.userId ?? currentUserId),
      );
      setSplitUserIds(members.map((m) => m.userId));
    }
  }, [open, item, currentUserId, members]);

  if (!item) {
    return null;
  }

  const isForcedPersonal = item.scope === "personal";
  const hasRecipient = Boolean(
    item.recipientName && item.recipientName.trim().length > 0,
  );

  function toggleSplitMember(userId: string) {
    setSplitUserIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item || isSubmitting) return;
    setErrorMessage(null);

    const amountMinor = parseMajorAmountToMinor(amountInput, item.currency);
    if (amountMinor === null) {
      const msg = "請輸入大於 0 的實買入帳金額";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const effectiveIsPersonal = isForcedPersonal ? true : isPersonal;
    if (!effectiveIsPersonal && splitUserIds.length === 0) {
      const msg = "團體分攤至少須選擇一位成員";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await convertShoppingItemToExpenseAction(tripId, item.id, {
        amountMinor,
        isPersonal: effectiveIsPersonal,
        ...(effectiveIsPersonal
          ? {}
          : {
              paidByUserId,
              splitMode: "equal" as const,
              splits: splitUserIds.map((userId) => ({ userId })),
            }),
      });

      if (!res.ok) {
        setErrorMessage(res.message);
        toast.error(res.message);
        return;
      }

      toast.success(
        effectiveIsPersonal
          ? "已轉入個人記帳（不計入團體分帳）"
          : "已轉入團體分帳並標記為已買",
      );
      onOpenChange(false);
      onConverted();
    } catch {
      const msg = "轉入分帳時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="convert-shopping-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>一鍵轉入分帳</DialogTitle>
          <DialogDescription>
            將此購物紀錄建立為消費快照，完成後會自動鎖定防重複入帳。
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

          <div className="space-y-1.5 rounded-md border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground">
                {item.title}
                {item.quantity > 1 ? ` ×${item.quantity}` : ""}
              </span>
              {item.taxFreeEligible ? (
                <Badge
                  variant="outline"
                  style={{
                    borderColor:
                      "color-mix(in srgb, var(--stamp-lodging) 50%, transparent)",
                    backgroundColor:
                      "color-mix(in srgb, var(--stamp-lodging) 14%, transparent)",
                    color: "var(--stamp-lodging)",
                  }}
                  className="gap-1 font-mono text-[10px]"
                >
                  <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Tax-Free</span>
                </Badge>
              ) : null}
            </div>
            <p className="font-mono text-[11px] text-muted-foreground">
              {[
                item.targetStore ? `店舖：${item.targetStore}` : null,
                item.recipientName ? `代購對象：${item.recipientName}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || "一般採購項目"}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="convert-amount">
              確認入帳金額（{item.currency}）
            </Label>
            <Input
              id="convert-amount"
              data-testid="convert-amount-input"
              type="text"
              inputMode="decimal"
              placeholder={
                getCurrencyExponent(item.currency) === 0 ? "5000" : "150.00"
              }
              required
              disabled={isSubmitting}
              className="font-mono tabular-nums"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </div>

          {/* Rule 6.1 Personal vs Shared Group Expense Toggle */}
          <div className="space-y-1.5 rounded-md border border-border bg-card p-3">
            <label
              htmlFor="convert-personal-toggle"
              className="flex cursor-pointer items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>記為純個人帳（不攤分給旅伴）</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {isForcedPersonal
                    ? "個人購物清單項目強制記為純個人帳，不會公開於團隊分帳。"
                    : hasRecipient
                      ? `已填寫代購對象（${item.recipientName}），系統預設記為純個人帳；若需由團隊分攤可取消勾選。`
                      : "未勾選時將計入團隊公帳並參與分幣種結算。"}
                </p>
              </div>
              <input
                id="convert-personal-toggle"
                data-testid="convert-personal-toggle"
                type="checkbox"
                checked={isForcedPersonal ? true : isPersonal}
                disabled={isSubmitting || isForcedPersonal}
                onChange={(e) => setIsPersonal(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded border-border accent-foreground"
              />
            </label>
          </div>

          {!(isForcedPersonal || isPersonal) ? (
            <div className="space-y-3 rounded-md border border-border bg-card p-3">
              <div className="space-y-1.5">
                <Label htmlFor="convert-payer" className="text-xs">
                  付款人
                </Label>
                <Select
                  disabled={isSubmitting}
                  value={paidByUserId}
                  onValueChange={setPaidByUserId}
                >
                  <SelectTrigger id="convert-payer" className="bg-surface">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>
                        {m.userName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-foreground">
                  均分旅伴
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const selected = splitUserIds.includes(m.userId);
                    return (
                      <Button
                        key={m.userId}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        disabled={isSubmitting}
                        onClick={() => toggleSplitMember(m.userId)}
                        className={cn(
                          "h-7 gap-1 px-2.5 text-xs",
                          !selected && "bg-surface",
                        )}
                      >
                        {selected ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                        <span>{m.userName}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              data-testid="confirm-convert-btn"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>確認轉入分帳</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
