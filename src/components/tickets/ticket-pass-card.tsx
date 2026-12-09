"use client";

import {
  Barcode,
  Building2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Lock,
  Pencil,
  Plane,
  QrCode,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  resolveEffectiveTicketCode,
  type CheckinTicketView,
} from "@/components/tickets/ticket-checkin-dialog";
import { Button } from "@/components/ui/button";
import { BARCODE_FORMAT_META, TICKET_TYPE_META } from "@/lib/constants";
import { isSafeHttpUrl } from "@/lib/maps";

export interface TicketPassCardData extends CheckinTicketView {
  itineraryItemTitle?: string | null;
  notes?: string | null;
}

interface TicketPassCardProps {
  ticket: TicketPassCardData;
  canEdit?: boolean;
  isBusy?: boolean;
  isOnline?: boolean;
  onShowCheckin: (ticket: TicketPassCardData) => void;
  onEdit?: (ticket: TicketPassCardData) => void;
  onDelete?: (ticket: TicketPassCardData) => void;
}

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`已複製${label} ${value}`);
  } catch {
    toast.error("無法存取剪貼簿，請手動複製。");
  }
}

export function TicketPassCard({
  ticket,
  canEdit = false,
  isBusy = false,
  isOnline = true,
  onShowCheckin,
  onEdit,
  onDelete,
}: TicketPassCardProps) {
  const typeMeta = TICKET_TYPE_META[ticket.ticketType];
  const formatMeta = BARCODE_FORMAT_META[ticket.barcodeFormat ?? "qr"];
  const checkinCode = resolveEffectiveTicketCode(ticket);
  const meta = ticket.structuredMeta;
  const safeVoucherUrl =
    ticket.voucherUrl && isSafeHttpUrl(ticket.voucherUrl)
      ? ticket.voucherUrl
      : null;
  const safeFlightStatusUrl =
    meta?.flightStatusUrl && isSafeHttpUrl(meta.flightStatusUrl)
      ? meta.flightStatusUrl
      : null;

  const displayPnr =
    ticket.bookingReference ??
    meta?.pnrNumber ??
    meta?.bookingReference ??
    null;

  const isFlight = ticket.ticketType === "flight";
  const isLodging = ticket.ticketType === "lodging";

  return (
    <article
      id={`ticket-${ticket.id}`}
      data-testid={`ticket-card-${ticket.id}`}
      className="flex overflow-hidden rounded-md border border-border bg-surface"
    >
      {/* Left Monospace Date/Time Stub */}
      <div className="flex w-[76px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
        <div>
          <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
            {ticket.eventDate ? ticket.eventDate.slice(5) : "備用"}
          </span>
          <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground tabular-nums">
            {ticket.eventTime ||
              (ticket.eventDate ? ticket.eventDate.slice(0, 4) : "無時間")}
          </span>
        </div>

        <div className="space-y-1 border-t border-dashed border-border pt-2">
          <span className="block font-mono text-[10px] font-medium text-muted-foreground">
            {ticket.visibility === "private" ? "僅自己" : "共享"}
          </span>
          <span className="block font-mono text-[9px] text-muted-foreground uppercase">
            {formatMeta.label}
          </span>
        </div>
      </div>

      {/* Right Boarding Stub Details */}
      <div className="min-w-0 flex-1 space-y-3 border-l border-dashed border-border p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span
                style={{
                  color: typeMeta.cssVar,
                  borderColor: typeMeta.cssVar,
                  backgroundColor: `color-mix(in srgb, ${typeMeta.cssVar} 14%, transparent)`,
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-medium"
              >
                {isFlight ? (
                  <Plane className="h-3 w-3" aria-hidden="true" />
                ) : isLodging ? (
                  <Building2 className="h-3 w-3" aria-hidden="true" />
                ) : null}
                {typeMeta.label}
              </span>

              {ticket.visibility === "private" ? (
                <span
                  style={{
                    color: "var(--stamp-shopping)",
                    borderColor:
                      "color-mix(in srgb, var(--stamp-shopping) 50%, transparent)",
                    backgroundColor:
                      "color-mix(in srgb, var(--stamp-shopping) 12%, transparent)",
                  }}
                  className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                >
                  <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                  私人
                </span>
              ) : null}

              <h3 className="break-words text-sm font-semibold text-foreground sm:text-base">
                {ticket.title}
              </h3>
            </div>

            {ticket.provider ? (
              <p className="text-xs text-muted-foreground">
                供應商：{ticket.provider}
              </p>
            ) : null}

            {ticket.itineraryItemTitle ? (
              <p className="inline-flex max-w-full items-center gap-1 font-mono text-[11px] text-muted-foreground">
                <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  連動行程：{ticket.itineraryItemTitle}
                </span>
              </p>
            ) : null}
          </div>

          {displayPnr ? (
            <div className="flex shrink-0 items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1.5">
              <span className="font-mono text-xs font-bold tracking-wider text-foreground">
                {displayPnr}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`複製 ${ticket.title} 訂位代號`}
                onClick={() => copyText(displayPnr, "訂位代號")}
                className="h-6 w-6"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>

        {/* Flight Boarding Pass Grid */}
        {isFlight &&
        meta &&
        (meta.terminal ||
          meta.gate ||
          meta.seatNumber ||
          meta.baggageAllowance ||
          meta.pnrNumber) ? (
          <div className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-card px-3 py-2.5 text-xs sm:grid-cols-4">
            <div>
              <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                航廈
              </span>
              <span className="font-mono font-semibold text-foreground">
                {meta.terminal || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                閘口
              </span>
              <span className="font-mono font-semibold text-foreground">
                {meta.gate || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                座位
              </span>
              <span className="font-mono font-semibold text-foreground">
                {meta.seatNumber || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                行李額度
              </span>
              <span className="font-mono font-semibold text-foreground">
                {meta.baggageAllowance || "—"}
              </span>
            </div>
          </div>
        ) : null}

        {/* Lodging Room-Key Check-In Card */}
        {isLodging &&
        meta &&
        (meta.bookingReference ||
          meta.selfCheckInCode ||
          meta.checkInTime ||
          meta.checkOutTime ||
          meta.luggageRule) ? (
          <div className="space-y-2 rounded-sm border border-border bg-card px-3 py-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {meta.bookingReference ? (
                <div>
                  <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                    訂房編號
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {meta.bookingReference}
                  </span>
                </div>
              ) : null}
              {meta.checkInTime ? (
                <div>
                  <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                    入住時限
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {meta.checkInTime}
                  </span>
                </div>
              ) : null}
              {meta.checkOutTime ? (
                <div>
                  <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                    退房時限
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {meta.checkOutTime}
                  </span>
                </div>
              ) : null}
            </div>

            {meta.selfCheckInCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border/80 bg-surface px-2.5 py-1.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  大門／自助密碼：<strong>{meta.selfCheckInCode}</strong>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`複製 ${ticket.title} 自助入住密碼`}
                  onClick={() => copyText(meta.selfCheckInCode!, "自助入住密碼")}
                  className="h-6 px-2 text-xs"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>複製</span>
                </Button>
              </div>
            ) : null}

            {meta.luggageRule ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                行李寄存：{meta.luggageRule}
              </p>
            ) : null}
          </div>
        ) : null}

        {ticket.holderName || ticket.seatOrRefDetail ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {ticket.holderName ? (
              <span>
                持有人：
                <strong className="font-medium text-foreground">
                  {ticket.holderName}
                </strong>
              </span>
            ) : null}
            {ticket.seatOrRefDetail ? (
              <span className="font-mono text-[11px]">
                明細：{ticket.seatOrRefDetail}
              </span>
            ) : null}
          </div>
        ) : null}

        {ticket.notes ? (
          <p className="break-words rounded-sm border border-border/70 bg-card px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
            {ticket.notes}
          </p>
        ) : null}

        {/* Action Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {checkinCode ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onShowCheckin(ticket)}
              className="h-7 gap-1.5 bg-card px-2.5 text-xs"
            >
              {ticket.barcodeFormat === "qr" ? (
                <QrCode className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Barcode className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                {ticket.barcodeFormat === "qr" ? "出示票證／QR" : "出示票證／條碼"}
              </span>
            </Button>
          ) : null}

          {safeFlightStatusUrl ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 bg-card px-2.5 text-xs"
            >
              <a
                href={safeFlightStatusUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>即時航班狀態</span>
              </a>
            </Button>
          ) : null}

          {safeVoucherUrl ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 bg-card px-2.5 text-xs"
            >
              <a
                href={safeVoucherUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>開啟外部憑證</span>
              </a>
            </Button>
          ) : null}

          {canEdit && onEdit && onDelete ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy || !isOnline}
                onClick={() => onEdit(ticket)}
                className="h-7 px-2 text-xs text-muted-foreground"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>編輯</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy || !isOnline}
                onClick={() => onDelete(ticket)}
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>刪除</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}
