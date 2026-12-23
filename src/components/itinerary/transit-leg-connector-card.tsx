"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bus,
  Car,
  CloudRain,
  CloudSnow,
  Copy,
  ExternalLink,
  Footprints,
  Navigation,
  Pencil,
  Repeat,
  Signpost,
  Timer,
  TrainFront,
  Wind,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { TransitLegMode } from "@/db/schema";
import { isValidCoordinates } from "@/lib/maps";
import { formatDistanceKm, haversineDistanceKm } from "@/lib/route-map";
import {
  buildTransitDeepLinks,
  computeBackupDelayMinutes,
  computeDepartureCountdownMinutes,
  evaluateTransferBuffer,
  evaluateWeatherAwareTransit,
  TRANSIT_LEG_MODE_META,
} from "@/lib/transit-assistant";
import { cn } from "@/lib/utils";
import type { DayWeatherForecast } from "@/lib/weather";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripTransitLegRecord } from "@/services/transit-legs";

interface TransitLegConnectorCardProps {
  fromItem: ItineraryItemRecord;
  toItem: ItineraryItemRecord;
  leg: TripTransitLegRecord | null;
  weather?: DayWeatherForecast | null;
  calendarDate: string;
  tripTimezone: string;
  isToday: boolean;
  canEdit: boolean;
  isArchived?: boolean;
  legDistanceHint?: string | null;
  fallbackDistanceKm?: number | null;
  onEditLeg: () => void;
  onOpenStationCard: (leg: TripTransitLegRecord) => void;
  onOpenApplyBackup: (leg: TripTransitLegRecord) => void;
}

function ModeIcon({ mode }: { mode: TransitLegMode }) {
  switch (mode) {
    case "walk":
      return <Footprints className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "taxi":
    case "drive":
      return <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "shuttle":
      return <Bus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <TrainFront className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function TransitLegConnectorCard({
  fromItem,
  toItem,
  leg,
  weather = null,
  calendarDate,
  tripTimezone,
  isToday,
  canEdit,
  isArchived = false,
  legDistanceHint = null,
  fallbackDistanceKm = null,
  onEditLeg,
  onOpenStationCard,
  onOpenApplyBackup,
}: TransitLegConnectorCardProps) {
  const [lookupOpen, setLookupOpen] = useState(false);
  const [departureOption, setDepartureOption] = useState<"now" | "planned">(
    "now",
  );
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    if (!isToday) {
      setNow(null);
      return;
    }
    setNow(new Date());
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(intervalId);
  }, [isToday]);

  const distanceKm = useMemo(() => {
    if (
      isValidCoordinates(fromItem.lat, fromItem.lng) &&
      isValidCoordinates(toItem.lat, toItem.lng)
    ) {
      return haversineDistanceKm(
        fromItem.lat!,
        fromItem.lng!,
        toItem.lat!,
        toItem.lng!,
      );
    }
    return typeof fallbackDistanceKm === "number" &&
      Number.isFinite(fallbackDistanceKm)
      ? fallbackDistanceKm
      : null;
  }, [
    fromItem.lat,
    fromItem.lng,
    toItem.lat,
    toItem.lng,
    fallbackDistanceKm,
  ]);

  const weatherEval = useMemo(
    () =>
      evaluateWeatherAwareTransit({
        distanceKm,
        weather,
        savedMode: leg?.mode ?? null,
        savedEstimatedMinutes: leg?.estimatedMinutes ?? null,
      }),
    [distanceKm, weather, leg?.mode, leg?.estimatedMinutes],
  );

  const bufferEval = useMemo(
    () =>
      evaluateTransferBuffer({
        fromEndTime: fromItem.endTime,
        toStartTime: toItem.startTime,
        transitMinutes: weatherEval.effectiveTransitMinutes,
        plannedArrivalTime: leg?.plannedArrivalTime ?? null,
        isAdverseWeather: weatherEval.isAdverseWeather,
        toIsTimeLocked: toItem.isTimeLocked,
      }),
    [
      fromItem.endTime,
      toItem.startTime,
      weatherEval.effectiveTransitMinutes,
      weatherEval.isAdverseWeather,
      leg?.plannedArrivalTime,
      toItem.isTimeLocked,
    ],
  );

  const countdownMinutes = useMemo(() => {
    if (!isToday || !now) {
      return null;
    }
    const targetTime =
      leg?.plannedDepartureTime ?? fromItem.endTime ?? null;
    return computeDepartureCountdownMinutes({
      targetTimeHhMm: targetTime,
      tripTimezone,
      calendarDate,
      now,
    });
  }, [
    isToday,
    now,
    leg?.plannedDepartureTime,
    fromItem.endTime,
    tripTimezone,
    calendarDate,
  ]);

  const hasStationCard = Boolean(
    leg &&
      (leg.departureStation?.trim() ||
        leg.departureStationLocal?.trim() ||
        leg.arrivalStation?.trim() ||
        leg.arrivalStationLocal?.trim()),
  );

  const hasBackup = Boolean(
    leg && (leg.backupDepartureTime || leg.backupArrivalTime),
  );
  const backupDelayMinutes = useMemo(
    () => (leg ? computeBackupDelayMinutes(leg) : null),
    [leg],
  );
  const canApplyBackup =
    canEdit &&
    !isArchived &&
    hasBackup &&
    backupDelayMinutes !== null &&
    backupDelayMinutes > 0;

  const deepLinks = useMemo(
    () =>
      buildTransitDeepLinks({
        origin: {
          name: leg?.departureStation || fromItem.locationName || fromItem.title,
          localName:
            leg?.departureStationLocal ||
            fromItem.localName ||
            fromItem.localAddress,
          address: fromItem.address,
          lat: fromItem.lat,
          lng: fromItem.lng,
        },
        destination: {
          name: leg?.arrivalStation || toItem.locationName || toItem.title,
          localName:
            leg?.arrivalStationLocal ||
            toItem.localName ||
            toItem.localAddress,
          address: toItem.address,
          lat: toItem.lat,
          lng: toItem.lng,
        },
        mode: leg?.mode ?? weatherEval.recommendedMode,
        departureOption,
        plannedDateIso: calendarDate,
        plannedTimeHhMm:
          leg?.plannedDepartureTime ?? fromItem.endTime ?? toItem.startTime,
        timezone: tripTimezone,
      }),
    [
      leg,
      fromItem,
      toItem,
      weatherEval.recommendedMode,
      departureOption,
      calendarDate,
      tripTimezone,
    ],
  );

  const displayMode = leg?.mode ?? weatherEval.recommendedMode;
  const modeMeta = TRANSIT_LEG_MODE_META[displayMode];
  const hasAnyWarning =
    weatherEval.weatherSwitchedToRide ||
    bufferEval.status === "tight" ||
    bufferEval.status === "overdue" ||
    Boolean(legDistanceHint);

  async function handleCopyPair() {
    if (!deepLinks.copyPairText) return;
    try {
      await navigator.clipboard.writeText(deepLinks.copyPairText);
      toast.success("已複製起終點站名／座標");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製");
    }
  }

  return (
    <div
      data-testid={`transit-leg-card-${fromItem.id}-${toItem.id}`}
      className={cn(
        "min-w-0 rounded-md border border-dashed border-border bg-card px-3 py-2 text-xs",
        bufferEval.isHighAlert && "border-destructive/60 bg-destructive/5",
      )}
    >
      {/* Top Row: Mode, Line/Platform or Distance/Weather Rec, Time & Minutes, Badges */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span
          style={{
            color: "var(--stamp-transit)",
            borderColor:
              "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
            backgroundColor:
              "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
        >
          <ModeIcon mode={displayMode} />
          <span>{modeMeta.label}</span>
        </span>

        {leg?.lineName ? (
          <span className="min-w-0 break-words font-semibold text-foreground">
            {leg.lineName}
          </span>
        ) : null}

        {leg?.platform ? (
          <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {leg.platform}
          </span>
        ) : null}

        {leg?.plannedDepartureTime || leg?.plannedArrivalTime ? (
          <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
            {leg.plannedDepartureTime ?? "--:--"} →{" "}
            {leg.plannedArrivalTime ?? "--:--"}
          </span>
        ) : null}

        {weatherEval.effectiveTransitMinutes !== null ? (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            約 {weatherEval.effectiveTransitMinutes} 分鐘
          </span>
        ) : null}

        {distanceKm !== null ? (
          <span
            data-testid="day-leg-distance"
            className="font-mono text-[11px] text-muted-foreground tabular-nums"
          >
            直線 {formatDistanceKm(distanceKm)}
          </span>
        ) : null}

        {leg?.fareNote ? (
          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
            {leg.fareNote}
          </span>
        ) : null}

        {countdownMinutes !== null ? (
          <span
            data-testid="transit-departure-countdown"
            style={{
              color: "var(--stamp-flight)",
              borderColor:
                "color-mix(in srgb, var(--stamp-flight) 45%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--stamp-flight) 12%, transparent)",
            }}
            className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
          >
            <Timer className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>距離出發去下一站尚餘 {countdownMinutes} 分鐘</span>
          </span>
        ) : null}

        {/* Weather-Aware Advice Badge */}
        {weatherEval.weatherSwitchedToRide ? (
          <span
            data-testid="transit-weather-alert"
            style={{
              color: "var(--stamp-attraction)",
              borderColor:
                "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
            }}
            className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold"
          >
            {weatherEval.weatherKind === "snow" ? (
              <CloudSnow className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : weatherEval.weatherKind === "wind" ? (
              <Wind className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <CloudRain className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>
              {weatherEval.weatherReasons[0] ?? "天候不佳"} · 建議搭車／的士
              {weatherEval.effectiveWalkMinutes
                ? `（步行預估 ${weatherEval.effectiveWalkMinutes} 分）`
                : ""}
            </span>
          </span>
        ) : null}

        {/* Transfer Buffer Stamp */}
        {bufferEval.status === "tight" || bufferEval.status === "overdue" ? (
          <span
            data-testid="transit-buffer-alert"
            className={cn(
              "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
              bufferEval.isHighAlert
                ? "border-destructive bg-destructive/15 text-destructive"
                : "border-[color:var(--stamp-attraction)]/50 bg-[color:var(--stamp-attraction)]/12 text-[color:var(--stamp-attraction)]",
            )}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{bufferEval.label}</span>
          </span>
        ) : null}

        {!hasAnyWarning && legDistanceHint ? (
          <span className="rounded-sm border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {legDistanceHint}
          </span>
        ) : legDistanceHint ? (
          <span
            style={{
              color: "var(--stamp-attraction)",
              borderColor:
                "color-mix(in srgb, var(--stamp-attraction) 40%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
            }}
            className="rounded-sm border px-1.5 py-0.5 text-[10px] font-medium"
          >
            {legDistanceHint}
          </span>
        ) : null}
      </div>

      {/* Note (members-only private note) */}
      {leg?.note ? (
        <p className="mt-1 break-words text-[11px] text-muted-foreground">
          轉乘備註：{leg.note}
        </p>
      ) : null}

      {/* Backup Next Departure Row */}
      {hasBackup && leg ? (
        <div
          data-testid="transit-backup-row"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed border-border bg-surface px-2.5 py-1.5"
        >
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            備用下一班{" "}
            <strong className="text-foreground">
              {leg.backupDepartureTime ?? "--:--"}
            </strong>
            {leg.backupArrivalTime ? ` → ${leg.backupArrivalTime}` : ""}
            {backupDelayMinutes !== null && backupDelayMinutes > 0
              ? `（+${backupDelayMinutes}m）`
              : ""}
          </span>

          {canApplyBackup ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="transit-apply-backup-btn"
              onClick={() => onOpenApplyBackup(leg)}
              className="min-h-[44px] gap-1 bg-card px-2.5 text-xs font-semibold"
            >
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              <span>改搭下一班</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Quick Actions Row (44px touch targets, wraps cleanly at 390px) */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 print:hidden">
        <Button
          type="button"
          variant={lookupOpen ? "default" : "outline"}
          size="sm"
          data-testid="transit-live-lookup-btn"
          onClick={() => setLookupOpen((prev) => !prev)}
          className={cn(
            "min-h-[44px] gap-1 px-2.5 text-xs",
            !lookupOpen && "bg-surface",
          )}
        >
          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
          <span>即時查車</span>
        </Button>

        {hasStationCard && leg ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="transit-station-card-btn"
            onClick={() => onOpenStationCard(leg)}
            className="min-h-[44px] gap-1 bg-surface px-2.5 text-xs"
          >
            <Signpost className="h-3.5 w-3.5" aria-hidden="true" />
            <span>雙語站牌卡</span>
          </Button>
        ) : null}

        {canEdit && !isArchived ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="transit-edit-leg-btn"
            onClick={onEditLeg}
            className="min-h-[44px] gap-1 bg-surface px-2.5 text-xs"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span>編輯班次</span>
          </Button>
        ) : null}
      </div>

      {/* Expandable Live Lookup Deep Link Panel */}
      {lookupOpen ? (
        <div
          data-testid="transit-lookup-panel"
          className="mt-2 space-y-2 rounded-sm border border-border bg-surface p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              {deepLinks.region === "south_korea"
                ? "NAVER MAP WEB · 韓國實時查車"
                : deepLinks.region === "japan"
                  ? "日本實時查車深連"
                  : "GOOGLE MAPS · 即時路線"}
            </span>
            <div className="inline-flex items-center rounded-sm border border-border bg-card p-0.5 text-[11px]">
              <button
                type="button"
                data-testid="lookup-departure-now"
                onClick={() => setDepartureOption("now")}
                className={cn(
                  "min-h-[36px] rounded-sm px-2 font-medium transition-colors",
                  departureOption === "now"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                現在出發
              </button>
              <button
                type="button"
                data-testid="lookup-departure-planned"
                onClick={() => setDepartureOption("planned")}
                className={cn(
                  "min-h-[36px] rounded-sm px-2 font-medium transition-colors",
                  departureOption === "planned"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                依行程預定時間
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {deepLinks.region === "south_korea" && deepLinks.naverWebUrl ? (
              <Button
                asChild
                size="sm"
                className="min-h-[44px] gap-1 px-3 text-xs"
              >
                <a
                  data-testid="transit-link-naver"
                  href={deepLinks.naverWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Naver Map 網頁路線</span>
                </a>
              </Button>
            ) : null}

            {deepLinks.googleMapsUrl ? (
              <Button
                asChild
                variant={
                  deepLinks.region === "south_korea" ? "outline" : "default"
                }
                size="sm"
                className="min-h-[44px] gap-1 px-3 text-xs"
              >
                <a
                  data-testid="transit-link-google"
                  href={deepLinks.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Google Maps 即時路線</span>
                </a>
              </Button>
            ) : null}

            {deepLinks.yahooTransitUrl ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="min-h-[44px] gap-1 bg-card px-3 text-xs"
              >
                <a
                  data-testid="transit-link-yahoo"
                  href={deepLinks.yahooTransitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Yahoo! 乘換案內</span>
                </a>
              </Button>
            ) : null}

            {deepLinks.copyPairText ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="transit-copy-route-btn"
                onClick={handleCopyPair}
                className="min-h-[44px] gap-1 bg-card px-3 text-xs"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>複製起終點</span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
