"use client";

import { useEffect, useMemo } from "react";
import { Copy, ExternalLink, Lock, QrCode, Ticket, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TICKET_TYPE_META } from "@/lib/constants";
import { isSafeHttpUrl } from "@/lib/maps";
import { buildQrMatrix, resolveTicketCheckinCode } from "@/lib/qr-matrix";
import type { TicketDetail } from "@/services/tickets";

interface TicketCheckinDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: TicketDetail;
  destination: string;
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
    () =>
      resolveTicketCheckinCode({
        qrPayload: ticket.qrPayload,
        bookingReference: ticket.bookingReference,
      }),
    [ticket.qrPayload, ticket.bookingReference],
  );

  const qrMatrix = useMemo(
    () => (checkinCode ? buildQrMatrix(checkinCode) : null),
    [checkinCode],
  );

  if (!open) {
    return null;
  }

  const typeMeta = TICKET_TYPE_META[ticket.ticketType];
  const safeVoucherUrl =
    ticket.voucherUrl && isSafeHttpUrl(ticket.voucherUrl)
      ? ticket.voucherUrl
      : null;

  async function handleCopyPnr() {
    const valueToCopy = ticket.bookingReference ?? checkinCode;
    if (!valueToCopy) {
      return;
    }
    try {
      await navigator.clipboard.writeText(valueToCopy);
      toast.success("已複製訂位代號");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="出示票證與 QR 碼"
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

          {ticket.visibility === "private" ? (
            <span className="inline-flex items-center gap-1 rounded-sm border border-[#7B4B6A] bg-[#7B4B6A]/10 px-2 py-0.5 font-mono text-xs font-medium text-[#7B4B6A]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              私人憑證
            </span>
          ) : null}
        </div>

        {ticket.bookingReference ? (
          <div className="w-full space-y-2 rounded-md border border-[#E2DDD3] bg-[#FCFBF8] px-4 py-4">
            <p className="font-mono text-[11px] tracking-widest text-[#55514A] uppercase">
              BOOKING REFERENCE / PNR
            </p>
            <p className="break-all font-mono text-3xl font-bold tracking-wider text-[#111111] sm:text-4xl">
              {ticket.bookingReference}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyPnr}
              className="h-7 border-[#E2DDD3] bg-white px-2.5 text-xs text-[#111111] hover:bg-[#EFECE4]"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>複製代號</span>
            </Button>
          </div>
        ) : null}

        {qrMatrix ? (
          <div className="space-y-2 rounded-md border border-[#E2DDD3] bg-white p-5">
            <svg
              role="img"
              data-testid="ticket-qr-svg"
              aria-label={`${ticket.title} 報到 QR 碼`}
              viewBox={`0 0 ${qrMatrix.size + 2} ${qrMatrix.size + 2}`}
              className="mx-auto h-48 w-48 sm:h-56 sm:w-56"
              shapeRendering="crispEdges"
            >
              <rect
                x={0}
                y={0}
                width={qrMatrix.size + 2}
                height={qrMatrix.size + 2}
                fill="#FFFFFF"
              />
              {qrMatrix.cells.map((filled, idx) => {
                if (!filled) {
                  return null;
                }
                const x = (idx % qrMatrix.size) + 1;
                const y = Math.floor(idx / qrMatrix.size) + 1;
                return (
                  <rect
                    key={idx}
                    x={x}
                    y={y}
                    width={1}
                    height={1}
                    fill="#111111"
                  />
                );
              })}
            </svg>
            <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#55514A]">
              <QrCode className="h-3 w-3" aria-hidden="true" />
              <span>已將報到資料編碼為向量 QR 碼</span>
            </p>
          </div>
        ) : (
          <p className="font-mono text-xs text-[#55514A]">
            尚未填寫 QR 碼內容或訂位代號
          </p>
        )}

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
