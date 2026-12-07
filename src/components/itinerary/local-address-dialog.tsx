"use client";

import { useEffect } from "react";
import { MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface LocalAddressDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  destination: string;
  localAddress: string | null;
  address: string | null;
  locationName: string | null;
}

export function LocalAddressDialog({
  open,
  onOpenChange,
  title,
  destination,
  localAddress,
  address,
  locationName,
}: LocalAddressDialogProps) {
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

  if (!open) {
    return null;
  }

  const primaryDisplay =
    localAddress?.trim() || address?.trim() || locationName?.trim() || title;
  const secondaryDisplay =
    localAddress?.trim() && (address?.trim() || locationName?.trim())
      ? address?.trim() || locationName?.trim()
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="出示當地地址"
      data-testid="local-address-scanner-safe"
      className="scanner-safe fixed inset-0 z-50 flex flex-col justify-between bg-white px-5 py-6 text-[#111111]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E2DDD3] pb-4">
        <div className="min-w-0">
          <p className="font-mono text-xs text-[#55514A] uppercase tracking-wider">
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

      {/* High-Contrast Center Address */}
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 py-6 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-sm border border-[#E2DDD3] bg-[#F7F5F0] px-3 py-1 font-mono text-xs text-[#55514A]">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          <span>當地地址</span>
        </div>

        <p className="w-full break-words text-3xl font-bold leading-snug tracking-tight text-[#111111] sm:text-5xl">
          {primaryDisplay}
        </p>

        {secondaryDisplay ? (
          <p className="w-full break-words text-sm text-[#55514A] sm:text-base">
            {secondaryDisplay}
          </p>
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
          關閉當地地址卡
        </Button>
      </div>
    </div>
  );
}
