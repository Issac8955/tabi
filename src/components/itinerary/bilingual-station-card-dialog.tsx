"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy, TrainFront, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TRANSIT_LEG_MODE_META } from "@/lib/transit-assistant";
import { cn } from "@/lib/utils";
import type { TripTransitLegRecord } from "@/services/transit-legs";

export type StationCardMode = "boarding" | "alighting";

interface BilingualStationCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leg: TripTransitLegRecord | null;
  destination: string;
  initialMode?: StationCardMode;
}

export function BilingualStationCardDialog({
  open,
  onOpenChange,
  leg,
  destination,
  initialMode = "alighting",
}: BilingualStationCardDialogProps) {
  const [cardMode, setCardMode] = useState<StationCardMode>(initialMode);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      return;
    }
    setCardMode(initialMode);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onOpenChange(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, initialMode, onOpenChange]);

  if (!open || !leg) {
    return null;
  }

  const modeMeta = TRANSIT_LEG_MODE_META[leg.mode] ?? TRANSIT_LEG_MODE_META.transit;

  const isBoarding = cardMode === "boarding";
  const localStation = isBoarding
    ? leg.departureStationLocal?.trim() || leg.departureStation?.trim() || ""
    : leg.arrivalStationLocal?.trim() || leg.arrivalStation?.trim() || "";
  const commonStation = isBoarding
    ? leg.departureStation?.trim() || ""
    : leg.arrivalStation?.trim() || "";
  const showSecondaryCommon =
    commonStation.length > 0 && commonStation !== localStation;

  const primaryTime = isBoarding
    ? leg.plannedDepartureTime
    : leg.plannedArrivalTime;

  const copyPayload = localStation || commonStation || leg.lineName || "";

  async function handleCopy() {
    if (!copyPayload) {
      return;
    }
    try {
      await navigator.clipboard.writeText(copyPayload);
      setCopied(true);
      toast.success("已複製站名");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="雙語站牌全屏卡"
      data-testid="bilingual-station-card-dialog"
      className="scanner-safe fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-white px-5 py-6 text-[#111111]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E2DDD3] pb-4">
        <div className="min-w-0">
          <p className="font-mono text-xs tracking-wider text-[#55514A] uppercase">
            BILINGUAL STATION CARD · {destination}
          </p>
          <p className="truncate text-sm font-semibold text-[#111111]">
            {leg.lineName || `${modeMeta.label}轉乘站牌卡`}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(false)}
          className="min-h-[44px] shrink-0 border-[#181715]/30 bg-white text-[#111111] hover:bg-[#EFECE4]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span>關閉</span>
        </Button>
      </div>

      {/* Main High-Contrast Station Display */}
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 py-6 text-center">
        {/* Boarding / Alighting Segmented Switch */}
        <div
          role="group"
          aria-label="切換上車或落車站牌"
          className="grid w-full max-w-sm grid-cols-2 rounded-md border border-[#181715]/25 bg-[#F7F5F0] p-1"
        >
          <button
            type="button"
            data-testid="station-mode-boarding"
            aria-pressed={isBoarding}
            onClick={() => {
              setCardMode("boarding");
              setCopied(false);
            }}
            className={cn(
              "min-h-[44px] rounded-sm px-3 text-sm font-semibold transition-colors",
              isBoarding
                ? "bg-[#181715] text-white"
                : "text-[#55514A] hover:text-[#111111]",
            )}
          >
            我要上車 (Boarding)
          </button>
          <button
            type="button"
            data-testid="station-mode-alighting"
            aria-pressed={!isBoarding}
            onClick={() => {
              setCardMode("alighting");
              setCopied(false);
            }}
            className={cn(
              "min-h-[44px] rounded-sm px-3 text-sm font-semibold transition-colors",
              !isBoarding
                ? "bg-[#181715] text-white"
                : "text-[#55514A] hover:text-[#111111]",
            )}
          >
            我要落車 (Alighting)
          </button>
        </div>

        {/* Direction Badge */}
        <div className="inline-flex items-center gap-2 rounded-sm border border-[#E2DDD3] bg-[#F7F5F0] px-3 py-1 font-mono text-xs font-semibold text-[#55514A]">
          <TrainFront className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {isBoarding ? "請問我想在這裡上車" : "請問我想在這個站下車"}
          </span>
        </div>

        {/* Giant Local Station Name */}
        <div className="w-full space-y-3">
          {localStation ? (
            <h2
              data-testid="station-card-local-name"
              className="w-full break-words text-4xl font-bold leading-tight tracking-tight text-[#111111] sm:text-6xl"
            >
              {localStation}
            </h2>
          ) : (
            <h2
              data-testid="station-card-local-name"
              className="w-full break-words text-2xl font-semibold text-[#55514A] sm:text-3xl"
            >
              {isBoarding ? "尚未填寫上車站名" : "尚未填寫落車站名"}
            </h2>
          )}

          {showSecondaryCommon ? (
            <p
              data-testid="station-card-common-name"
              className="w-full break-words text-xl font-semibold text-[#55514A] sm:text-2xl"
            >
              {commonStation}
            </p>
          ) : null}
        </div>

        {/* Structured Route / Platform / Time Strip */}
        <div className="w-full max-w-md space-y-2 rounded-md border border-dashed border-[#181715]/30 bg-[#FCFBF8] px-4 py-3 text-left text-sm text-[#111111]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-[#55514A]">
              {modeMeta.label}
            </span>
            {primaryTime ? (
              <span className="font-mono text-sm font-bold tabular-nums text-[#111111]">
                {isBoarding ? "出發" : "抵達"} {primaryTime}
              </span>
            ) : null}
          </div>

          {leg.lineName ? (
            <p className="break-words font-semibold text-[#111111]">
              {leg.lineName}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[#55514A] tabular-nums">
            {leg.platform ? <span>月台／乘車處：{leg.platform}</span> : null}
            {leg.fareNote ? <span>車費：{leg.fareNote}</span> : null}
          </div>

          {(leg.departureStationLocal || leg.departureStation) &&
          (leg.arrivalStationLocal || leg.arrivalStation) ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-[#E2DDD3] pt-2 text-xs text-[#55514A]">
              <span>
                {leg.departureStationLocal || leg.departureStation}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {leg.arrivalStationLocal || leg.arrivalStation}
              </span>
            </div>
          ) : null}
        </div>

        {copyPayload ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleCopy}
            className="min-h-[44px] w-full max-w-xs border-[#181715]/30 bg-white text-sm font-semibold text-[#111111] hover:bg-[#EFECE4]"
          >
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copied ? "已複製站名" : "複製當前站名"}</span>
          </Button>
        ) : null}
      </div>

      {/* Bottom Single-Hand Close */}
      <div className="border-t border-[#E2DDD3] pt-4">
        <Button
          type="button"
          size="lg"
          onClick={() => onOpenChange(false)}
          className="min-h-[48px] w-full bg-[#181715] text-white hover:bg-[#181715]/90"
        >
          關閉雙語站牌卡
        </Button>
      </div>
    </div>
  );
}
