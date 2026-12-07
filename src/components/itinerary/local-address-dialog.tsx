"use client";

import { useEffect, useState } from "react";
import { Check, Copy, MapPin, Phone, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buildLocalsCardData } from "@/lib/itinerary-ops";

interface LocalAddressDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  destination: string;
  localName?: string | null;
  localAddress: string | null;
  localPhone?: string | null;
  address: string | null;
  locationName: string | null;
  lat?: number | null;
  lng?: number | null;
}

export function LocalAddressDialog({
  open,
  onOpenChange,
  title,
  destination,
  localName = null,
  localAddress,
  localPhone = null,
  address,
  locationName,
  lat = null,
  lng = null,
}: LocalAddressDialogProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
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

  if (!open) {
    return null;
  }

  const cardData = buildLocalsCardData({
    title,
    localName,
    localAddress,
    localPhone,
    address,
    locationName,
    lat,
    lng,
  });

  async function handleCopyAddress() {
    try {
      await navigator.clipboard.writeText(cardData.primaryAddress);
      setCopied(true);
      toast.success("已複製當地地址");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="出示當地地址"
      data-testid="local-address-scanner-safe"
      className="scanner-safe fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-white px-5 py-6 text-[#111111]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E2DDD3] pb-4">
        <div className="min-w-0">
          <p className="font-mono text-xs tracking-wider text-[#55514A] uppercase">
            SHOW TO DRIVER · {destination}
          </p>
          <p className="truncate text-sm font-semibold text-[#111111]">
            {title}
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

      {/* High-Contrast Center Locals Card */}
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-5 py-6 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-sm border border-[#E2DDD3] bg-[#F7F5F0] px-3 py-1 font-mono text-xs text-[#55514A]">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          <span>問路／的士全屏卡</span>
        </div>

        <div className="w-full space-y-2">
          <h2 className="w-full break-words text-3xl font-bold leading-tight tracking-tight text-[#111111] sm:text-5xl">
            {cardData.primaryName}
          </h2>

          {cardData.primaryAddress !== cardData.primaryName ? (
            <p
              data-testid="locals-card-address"
              className="w-full break-words text-xl font-semibold leading-snug text-[#111111] sm:text-3xl"
            >
              {cardData.primaryAddress}
            </p>
          ) : null}

          {cardData.secondaryAddress ? (
            <p className="w-full break-words text-sm text-[#55514A] sm:text-base">
              {cardData.secondaryAddress}
            </p>
          ) : null}

          {cardData.coordinatesLabel &&
          cardData.coordinatesLabel !== cardData.primaryAddress ? (
            <p className="font-mono text-xs text-[#55514A] tabular-nums">
              GPS：{cardData.coordinatesLabel}
            </p>
          ) : null}
        </div>

        <div className="flex w-full max-w-md flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleCopyAddress}
            className="h-12 flex-1 border-[#181715]/30 bg-white text-sm font-semibold text-[#111111] hover:bg-[#EFECE4]"
          >
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copied ? "已複製地址" : "複製地址"}</span>
          </Button>

          {cardData.telHref && cardData.phoneDisplay ? (
            <Button
              asChild
              size="lg"
              className="h-12 flex-1 bg-[#181715] text-sm font-semibold text-white hover:bg-[#181715]/90"
            >
              <a href={cardData.telHref}>
                <Phone className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  致電 {cardData.phoneDisplay}
                </span>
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
          關閉當地地址卡
        </Button>
      </div>
    </div>
  );
}
