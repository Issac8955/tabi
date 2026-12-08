"use client";

import { useEffect, useMemo } from "react";
import {
  Barcode,
  Copy,
  ExternalLink,
  Lock,
  Plane,
  Building2,
  QrCode,
  Ticket,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BarcodeVector } from "@/components/tickets/barcode-vector";
import { Button } from "@/components/ui/button";
import type { BarcodeFormat, TicketStructuredMeta, TicketType } from "@/db/schema";
import { BARCODE_FORMAT_META, TICKET_TYPE_META } from "@/lib/constants";
import { isSafeHttpUrl } from "@/lib/maps";
import { resolveTicketCheckinCode } from "@/lib/qr-matrix";

export interface CheckinTicketView {
  id: string;
  ticketType: TicketType;
  visibility?: "shared" | "private";
  title: string;
  provider: string | null;
  bookingReference: string | null;
  holderName: string | null;
  eventDate: string | null;
  eventTime: string | null;
  seatOrRefDetail: string | null;
  voucherUrl: string | null;
  qrPayload: string | null;
  barcodeFormat: BarcodeFormat;
  structuredMeta: TicketStructuredMeta | null;
}

interface TicketCheckinDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: CheckinTicketView;
  destination: string;
}

export function resolveEffectiveTicketCode(ticket: CheckinTicketView): string | null {
  return resolveTicketCheckinCode({
    qrPayload: ticket.qrPayload,
    bookingReference:
      ticket.bookingReference ??
      ticket.structuredMeta?.pnrNumber ??
      ticket.structuredMeta?.bookingReference ??
      ticket.structuredMeta?.selfCheckInCode ??
      null,
  });
}

export function TicketCheckinDialog({
  open,
  onOpenChange,
  ticket,
  destination,
}: TicketCheckinDialogProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onOpenChange(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const checkinCode = useMemo(
    () => resolveEffectiveTicketCode(ticket),
    [ticket],
  );

  if (!open) {
    return null;
  }

  const typeMeta = TICKET_TYPE_META[ticket.ticketType];
  const formatMeta = BARCODE_FORMAT_META[ticket.barcodeFormat ?? "qr"];
  const meta = ticket.structuredMeta;
  const safeVoucherUrl =
    ticket.voucherUrl && isSafeHttpUrl(ticket.voucherUrl)
      ? ticket.voucherUrl
      : null;
  const safeFlightStatusUrl =
    meta?.flightStatusUrl && isSafeHttpUrl(meta.flightStatusUrl)
      ? meta.flightStatusUrl
      : null;
  const primaryRef =
    ticket.bookingReference ??
    meta?.pnrNumber ??
    meta?.bookingReference ??
    null;

  async function handleCopyValue(value: string | null, label: string) {
    if (!value) {
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`已複製${label}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="出示票證與條碼"
      data-testid="ticket-checkin-scanner-safe"
      className="scanner-safe fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-white px-5 py-6 text-[#111111]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E2DDD3] pb-4">
        <div className="min-w-0">
          <p className="font-mono text-xs tracking-wider text-[#55514A] uppercase">
            CHECK-IN PASS · {destination}
          </p>
          <p className="truncate text-sm font-semibold text-[#111111]">
            {ticket.title}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(false)}
          className="shrink-0 border-[#181715]/30 bg-white text-[#111111] hover:bg-[#EFECE4]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span>關閉</span>
        </Button>
      </div>

      {/* High-Contrast Center Boarding Stub */}
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-5 py-6 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span
            style={{
              color: typeMeta.color,
              borderColor: typeMeta.color,
              backgroundColor: `${typeMeta.color}14`,
            }}
            className="inline-flex items-center gap-1 rounded-sm border px-2.5 py-0.5 text-xs font-medium"
          >
            <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
            {typeMeta.label}
          </span>

          <span className="inline-flex items-center gap-1 rounded-sm border border-[#D4CFC4] bg-[#F7F5F0] px-2 py-0.5 font-mono text-xs font-medium text-[#111111]">
            {ticket.barcodeFormat === "qr" ? (
              <QrCode className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Barcode className="h-3 w-3" aria-hidden="true" />
            )}
            {formatMeta.label}
          </span>

          {ticket.visibility === "private" ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-[#7B4B6A] bg-[#7B4B6A]/10 px-2 py-0.5 font-mono text-xs font-medium text-[#7B4B6A]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              私人憑證
            </span>
          ) : null}
        </div>

        {primaryRef ? (
          <div className="w-full space-y-2 rounded-md border border-[#E2DDD3] bg-[#FCFBF8] px-4 py-4">
            <p className="font-mono text-[11px] tracking-widest text-[#55514A] uppercase">
              BOOKING REFERENCE / PNR
            </p>
            <p className="break-all font-mono text-3xl font-bold tracking-wider text-[#111111] sm:text-4xl">
              {primaryRef}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleCopyValue(primaryRef, "訂位代號")}
              className="h-7 border-[#E2DDD3] bg-white px-2.5 text-xs text-[#111111] hover:bg-[#EFECE4]"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>複製代號</span>
            </Button>
          </div>
        ) : null}

        {checkinCode ? (
          <div
            data-testid="ticket-scanner-safe"
            className="scanner-safe w-full space-y-2 rounded-md border border-[#E2DDD3] bg-white p-5"
          >
            <BarcodeVector
              value={checkinCode}
              format={ticket.barcodeFormat ?? "qr"}
              title={ticket.title}
            />
            <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#55514A]">
              {ticket.barcodeFormat === "qr" ? (
                <QrCode className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Barcode className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                已將報到資料編碼為向量 {formatMeta.label} 條碼（掃描安全白底）
              </span>
            </p>
          </div>
        ) : (
          <p className="font-mono text-xs text-[#55514A]">
            尚未填寫條碼內容或訂位代號
          </p>
        )}

        {/* Structured Flight Details in Fullscreen Card */}
        {ticket.ticketType === "flight" &&
        (meta?.terminal ||
          meta?.gate ||
          meta?.seatNumber ||
          meta?.baggageAllowance) ? (
          <div className="grid w-full grid-cols-2 gap-2 rounded-md border border-[#E2DDD3] bg-[#F7F5F0] p-3.5 text-left text-xs sm:grid-cols-4">
            <div>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#6B665E] uppercase">
                <Plane className="h-3 w-3" aria-hidden="true" />
                TERMINAL
              </span>
              <span className="mt-0.5 block font-mono text-sm font-bold text-[#181715]">
                {meta?.terminal || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                GATE
              </span>
              <span className="mt-0.5 block font-mono text-sm font-bold text-[#181715]">
                {meta?.gate || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                SEAT
              </span>
              <span className="mt-0.5 block font-mono text-sm font-bold text-[#181715]">
                {meta?.seatNumber || "—"}
              </span>
            </div>
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                BAGGAGE
              </span>
              <span className="mt-0.5 block font-mono text-sm font-bold text-[#181715]">
                {meta?.baggageAllowance || "—"}
              </span>
            </div>
          </div>
        ) : null}

        {/* Structured Lodging Details in Fullscreen Card */}
        {ticket.ticketType === "lodging" &&
        (meta?.selfCheckInCode ||
          meta?.checkInTime ||
          meta?.checkOutTime ||
          meta?.luggageRule) ? (
          <div className="w-full space-y-2 rounded-md border border-[#E2DDD3] bg-[#F7F5F0] p-3.5 text-left text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#6B665E] uppercase">
                <Building2 className="h-3 w-3" aria-hidden="true" />
                HOTEL CHECK-IN
              </span>
              {meta?.checkInTime || meta?.checkOutTime ? (
                <span className="font-mono text-xs font-semibold text-[#181715]">
                  入住 {meta?.checkInTime || "—"} · 退房 {meta?.checkOutTime || "—"}
                </span>
              ) : null}
            </div>
            {meta?.selfCheckInCode ? (
              <div className="flex items-center justify-between gap-2 rounded-sm border border-[#D4CFC4] bg-white px-3 py-2">
                <div>
                  <span className="block font-mono text-[10px] text-[#6B665E]">
                    大門／自助入住密碼
                  </span>
                  <span className="font-mono text-base font-bold text-[#111111]">
                    {meta.selfCheckInCode}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleCopyValue(meta.selfCheckInCode ?? null, "自助入住密碼")
                  }
                  className="h-7 border-[#E2DDD3] bg-white px-2 text-xs text-[#111111]"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>複製</span>
                </Button>
              </div>
            ) : null}
            {meta?.luggageRule ? (
              <p className="text-xs text-[#55514A]">
                行李寄存：{meta.luggageRule}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="grid w-full grid-cols-1 gap-2 rounded-md border border-[#E2DDD3] bg-[#F7F5F0] p-3.5 text-left text-xs sm:grid-cols-2">
          {ticket.provider ? (
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                PROVIDER
              </span>
              <span className="font-semibold text-[#181715]">
                {ticket.provider}
              </span>
            </div>
          ) : null}
          {ticket.holderName ? (
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                PASSENGER / HOLDER
              </span>
              <span className="font-semibold text-[#181715]">
                {ticket.holderName}
              </span>
            </div>
          ) : null}
          {ticket.eventDate || ticket.eventTime ? (
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                DATE &amp; TIME
              </span>
              <span className="font-mono font-semibold text-[#181715] tabular-nums">
                {ticket.eventDate ?? "未指定日期"}
                {ticket.eventTime ? ` · ${ticket.eventTime}` : ""}
              </span>
            </div>
          ) : null}
          {ticket.seatOrRefDetail ? (
            <div>
              <span className="block font-mono text-[10px] text-[#6B665E] uppercase">
                SEAT / TERMINAL / REF
              </span>
              <span className="font-semibold text-[#181715]">
                {ticket.seatOrRefDetail}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {safeFlightStatusUrl ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-[#E2DDD3] bg-white text-[#111111] hover:bg-[#EFECE4]"
            >
              <a
                href={safeFlightStatusUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>即時航班狀態</span>
              </a>
            </Button>
          ) : null}

          {safeVoucherUrl ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-[#E2DDD3] bg-white text-[#111111] hover:bg-[#EFECE4]"
            >
              <a
                href={safeVoucherUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>開啟原始電子憑證連結</span>
              </a>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Bottom Single-Hand Close */}
      <div className="border-t border-[#E2DDD3] pt-4">
        <Button
          type="button"
          size="lg"
          onClick={() => onOpenChange(false)}
          className="w-full bg-[#181715] text-white hover:bg-[#181715]/90"
        >
          關閉票證出示卡
        </Button>
      </div>
    </div>
  );
}
