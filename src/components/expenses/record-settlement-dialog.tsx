"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createSettlementAction } from "@/actions/expenses";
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
  formatMinorAmount,
  formatMinorNumeric,
  parseMajorAmountToMinor,
} from "@/lib/money";
import type { CurrencySettlementTransfer } from "@/lib/settlement";

interface RecordSettlementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  transfer: CurrencySettlementTransfer | null;
  onSaved: () => void;
}

export function RecordSettlementDialog({
  open,
  onOpenChange,
  tripId,
  transfer,
  onSaved,
}: RecordSettlementDialogProps) {
  const [amountInput, setAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open && transfer) {
      setErrorMessage(null);
      setAmountInput(
        formatMinorNumeric(transfer.amountMinor, transfer.currency),
      );
      setNoteInput("");
    }
  }, [open, transfer]);

  if (!transfer) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!transfer) return;
    setErrorMessage(null);

    const amountMinor = parseMajorAmountToMinor(amountInput, transfer.currency);
    if (amountMinor === null) {
      const msg = "請輸入有效的正數還款金額";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createSettlementAction(tripId, {
        fromUserId: transfer.fromUserId,
        toUserId: transfer.toUserId,
        amountMinor,
        currency: transfer.currency,
        note: noteInput.trim() || null,
      });

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(
        `已記錄銷帳：${transfer.fromUserName} → ${transfer.toUserName} ${formatMinorAmount(amountMinor, transfer.currency)}`,
      );
      onOpenChange(false);
      onSaved();
    } catch {
      const msg = "記錄銷帳時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>記錄還款銷帳</DialogTitle>
          <DialogDescription>
            可修改金額以記錄部分還款，系統將即時重算該幣種剩餘應付餘額。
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

          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
              <span className="truncate">{transfer.fromUserName}</span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="truncate">{transfer.toUserName}</span>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              建議 {formatMinorAmount(transfer.amountMinor, transfer.currency)}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="settlement-amount">
              實付還款金額（{transfer.currency}）
            </Label>
            <Input
              id="settlement-amount"
              type="text"
              inputMode="decimal"
              required
              disabled={isSubmitting}
              className="font-mono tabular-nums"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="settlement-note">銷帳備註（可選）</Label>
            <Input
              id="settlement-note"
              type="text"
              placeholder="例如：現金還款／PayMe 轉帳"
              maxLength={300}
              disabled={isSubmitting}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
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
              <span>確認銷帳</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
