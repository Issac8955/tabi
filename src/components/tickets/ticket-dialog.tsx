"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Lock, Users } from "lucide-react";
import { toast } from "sonner";
import { createTicketAction, updateTicketAction } from "@/actions/tickets";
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
  TICKET_TYPE_META,
  TICKET_TYPES,
  type TicketTypeValue,
  type TicketVisibilityValue,
} from "@/lib/constants";
import type {
  TicketDetail,
  TicketItineraryOption,
} from "@/services/tickets";

interface TicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  currentUserId: string;
  itineraryItems: TicketItineraryOption[];
  editingTicket?: TicketDetail | null;
  onSaved: () => void;
}

interface TicketFormState {
  ticketType: TicketTypeValue;
  visibility: TicketVisibilityValue;
  title: string;
  itineraryItemId: string;
  provider: string;
  bookingReference: string;
  holderName: string;
  eventDate: string;
  eventTime: string;
  seatOrRefDetail: string;
  voucherUrl: string;
  qrPayload: string;
  notes: string;
}

const NO_ITINERARY_ITEM = "__none__";

function buildInitialState(editingTicket?: TicketDetail | null): TicketFormState {
  if (editingTicket) {
    return {
      ticketType: editingTicket.ticketType,
      visibility: editingTicket.visibility,
      title: editingTicket.title,
      itineraryItemId: editingTicket.itineraryItemId ?? NO_ITINERARY_ITEM,
      provider: editingTicket.provider ?? "",
      bookingReference: editingTicket.bookingReference ?? "",
      holderName: editingTicket.holderName ?? "",
      eventDate: editingTicket.eventDate ?? "",
      eventTime: editingTicket.eventTime ?? "",
      seatOrRefDetail: editingTicket.seatOrRefDetail ?? "",
      voucherUrl: editingTicket.voucherUrl ?? "",
      qrPayload: editingTicket.qrPayload ?? "",
      notes: editingTicket.notes ?? "",
    };
  }

  return {
    ticketType: "flight",
    visibility: "shared",
    title: "",
    itineraryItemId: NO_ITINERARY_ITEM,
    provider: "",
    bookingReference: "",
    holderName: "",
    eventDate: "",
    eventTime: "",
    seatOrRefDetail: "",
    voucherUrl: "",
    qrPayload: "",
    notes: "",
  };
}

export function TicketDialog({
  open,
  onOpenChange,
  tripId,
  currentUserId,
  itineraryItems,
  editingTicket = null,
  onSaved,
}: TicketDialogProps) {
  const [form, setForm] = useState<TicketFormState>(() =>
    buildInitialState(editingTicket),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setForm(buildInitialState(editingTicket));
    }
  }, [open, editingTicket]);

  const canMakePrivate =
    !editingTicket || editingTicket.createdByUserId === currentUserId;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    const payload = {
      ticketType: form.ticketType,
      visibility: form.visibility,
      title: form.title,
      itineraryItemId:
        form.itineraryItemId === NO_ITINERARY_ITEM ? null : form.itineraryItemId,
      provider: form.provider || null,
      bookingReference: form.bookingReference || null,
      holderName: form.holderName || null,
      eventDate: form.eventDate || null,
      eventTime: form.eventTime || null,
      seatOrRefDetail: form.seatOrRefDetail || null,
      voucherUrl: form.voucherUrl || null,
      qrPayload: form.qrPayload || null,
      notes: form.notes || null,
    };

    try {
      const result = editingTicket
        ? await updateTicketAction(tripId, editingTicket.id, payload)
        : await createTicketAction(tripId, payload);

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(editingTicket ? "已更新票證憑證" : "已加入票證庫");
      onOpenChange(false);
      onSaved();
    } catch {
      const msg = "儲存票證時發生異常，請稍後再試。";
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
            {editingTicket ? "編輯票證憑證" : "新增票證憑證"}
          </DialogTitle>
          <DialogDescription>
            集中存放機票、車票、訂房或門票資訊，可於現場一鍵放大出示訂位代號與 QR 碼。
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-type">憑證類型</Label>
              <Select
                disabled={isSubmitting}
                value={form.ticketType}
                onValueChange={(value) =>
                  setForm({ ...form, ticketType: value as TicketTypeValue })
                }
              >
                <SelectTrigger id="ticket-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TICKET_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {TICKET_TYPE_META[type].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>可見範圍</Label>
              <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-card p-1">
                <Button
                  type="button"
                  size="sm"
                  variant={form.visibility === "shared" ? "default" : "ghost"}
                  disabled={isSubmitting}
                  onClick={() => setForm({ ...form, visibility: "shared" })}
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <Users className="h-3 w-3" aria-hidden="true" />
                  <span>旅伴共享</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={form.visibility === "private" ? "default" : "ghost"}
                  disabled={isSubmitting || !canMakePrivate}
                  onClick={() => setForm({ ...form, visibility: "private" })}
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>僅自己可見</span>
                </Button>
              </div>
              {!canMakePrivate ? (
                <p className="text-[11px] text-muted-foreground">
                  僅建立者本人可將共享票證設為私人憑證。
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ticket-title">票證名稱</Label>
            <Input
              id="ticket-title"
              type="text"
              placeholder="例如：去程航班 CX504／teamLab Planets 入場券"
              maxLength={120}
              required
              disabled={isSubmitting}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-provider">供應商／航空公司</Label>
              <Input
                id="ticket-provider"
                type="text"
                placeholder="例如：Cathay Pacific / JR 西日本"
                maxLength={120}
                disabled={isSubmitting}
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket-pnr">訂位代號（PNR / 憑證編號）</Label>
              <Input
                id="ticket-pnr"
                type="text"
                placeholder="例如：CX89AB"
                maxLength={80}
                disabled={isSubmitting}
                className="font-mono uppercase"
                value={form.bookingReference}
                onChange={(e) =>
                  setForm({ ...form, bookingReference: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-holder">持有人／訂位姓名</Label>
              <Input
                id="ticket-holder"
                type="text"
                placeholder="例如：CHAN/TAI MAN"
                maxLength={100}
                disabled={isSubmitting}
                value={form.holderName}
                onChange={(e) =>
                  setForm({ ...form, holderName: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket-seat">座位／航廈／月台明細</Label>
              <Input
                id="ticket-seat"
                type="text"
                placeholder="例如：T1 · 14A 靠窗"
                maxLength={120}
                disabled={isSubmitting}
                value={form.seatOrRefDetail}
                onChange={(e) =>
                  setForm({ ...form, seatOrRefDetail: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-date">使用／出發日期</Label>
              <Input
                id="ticket-date"
                type="date"
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.eventDate}
                onChange={(e) =>
                  setForm({ ...form, eventDate: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket-time">時間（HH:mm）</Label>
              <Input
                id="ticket-time"
                type="time"
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.eventTime}
                onChange={(e) =>
                  setForm({ ...form, eventTime: e.target.value })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ticket-itinerary-item">連動行程項目（可選）</Label>
            <Select
              disabled={isSubmitting}
              value={form.itineraryItemId}
              onValueChange={(itineraryItemId) =>
                setForm({ ...form, itineraryItemId })
              }
            >
              <SelectTrigger id="ticket-itinerary-item">
                <SelectValue placeholder="不綁定特定行程項目" />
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

          <div className="space-y-1.5">
            <Label htmlFor="ticket-voucher-url">
              外部電子憑證連結（僅限 http / https，可選）
            </Label>
            <Input
              id="ticket-voucher-url"
              type="url"
              placeholder="https://..."
              maxLength={2048}
              disabled={isSubmitting}
              value={form.voucherUrl}
              onChange={(e) =>
                setForm({ ...form, voucherUrl: e.target.value })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ticket-qr-payload">
              QR 碼報到字串（可選，未填時自動以訂位代號產生 QR 碼）
            </Label>
            <Input
              id="ticket-qr-payload"
              type="text"
              placeholder="電子票條碼／核銷序號文字"
              maxLength={1000}
              disabled={isSubmitting}
              className="font-mono text-xs"
              value={form.qrPayload}
              onChange={(e) => setForm({ ...form, qrPayload: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ticket-notes">備註（可選）</Label>
            <Textarea
              id="ticket-notes"
              placeholder="行李額度、退改規定、領票櫃檯位置"
              maxLength={2000}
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
              <span>{editingTicket ? "儲存修改" : "加入票證庫"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
