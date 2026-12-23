"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Lock,
  LockOpen,
  MapPin,
  Maximize2,
  Navigation,
  PlaneTakeoff,
  Stamp,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import { updateItineraryItemOpsAction } from "@/actions/itinerary";
import { updateTripTimezoneAction } from "@/actions/trips";
import { ApplyBackupTransitDialog } from "@/components/itinerary/apply-backup-transit-dialog";
import { BilingualStationCardDialog } from "@/components/itinerary/bilingual-station-card-dialog";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { DayWeatherStrip } from "@/components/itinerary/day-weather-strip";
import { ImmigrationCardDialog } from "@/components/itinerary/immigration-card-dialog";
import { ItemNotesSection } from "@/components/itinerary/item-notes-section";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import { RippleShiftDialog } from "@/components/itinerary/ripple-shift-dialog";
import { SpanBannerStrip } from "@/components/itinerary/span-banner-strip";
import { TempAnchorCard } from "@/components/itinerary/temp-anchor-card";
import { TransitLegConnectorCard } from "@/components/itinerary/transit-leg-connector-card";
import { TransitLegEditorDialog } from "@/components/itinerary/transit-leg-editor-dialog";
import { TransitMetaStrip } from "@/components/itinerary/transit-meta-strip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TripRole } from "@/db/schema";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { addDaysToIsoDate } from "@/lib/date";
import {
  extractImmigrationCardData,
  type ImmigrationCardData,
} from "@/lib/immigration-card";
import { isValidCoordinates } from "@/lib/maps";
import { buildSmartNavigationLinks } from "@/lib/navigation-routing";
import { formatDistanceKm, haversineDistanceKm } from "@/lib/route-map";
import { parseHhMmToMinutes } from "@/lib/schedule-shift";
import { getZonedDateAndTime, type TodayViewState } from "@/lib/today-view";
import { cn } from "@/lib/utils";
import type { DayWeatherForecast } from "@/lib/weather";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { ItineraryNoteDetail } from "@/services/itinerary-notes";
import type { TripTransitLegRecord } from "@/services/transit-legs";
import type { TripRecord } from "@/services/trips";

interface TodayViewPanelProps {
  trip: TripRecord;
  state: TodayViewState;
  role?: TripRole;
  currentUserId?: string;
  initialNotes?: ItineraryNoteDetail[];
  initialTransitLegs?: TripTransitLegRecord[];
  immigrationCardData?: ImmigrationCardData;
  isArchived?: boolean;
}

const COMMON_TIMEZONES = [
  { value: "Asia/Tokyo", label: "Asia/Tokyo (東京)" },
  { value: "Asia/Seoul", label: "Asia/Seoul (首爾)" },
  { value: "Asia/Taipei", label: "Asia/Taipei (台北)" },
  { value: "Asia/Hong_Kong", label: "Asia/Hong_Kong (香港)" },
  { value: "Asia/Bangkok", label: "Asia/Bangkok (曼谷)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (新加坡)" },
  { value: "Europe/London", label: "Europe/London (倫敦)" },
  { value: "Europe/Paris", label: "Europe/Paris (巴黎)" },
  { value: "America/New_York", label: "America/New_York (紐約)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (洛杉磯)" },
] as const;

function collectStateItems(state: TodayViewState): ItineraryItemRecord[] {
  if (state.phase === "before") {
    return state.dayOneItems;
  }
  if (state.phase === "during") {
    return state.todayItems;
  }
  return Object.values(state.itemsByDayId).flat();
}

function buildItemsMap(items: ItineraryItemRecord[]): Record<string, ItineraryItemRecord> {
  const map: Record<string, ItineraryItemRecord> = {};
  for (const item of items) {
    map[item.id] = item;
  }
  return map;
}

function formatArrivedTime(arrivedAt: Date | string, timeZone: string): string {
  const parsed = typeof arrivedAt === "string" ? new Date(arrivedAt) : arrivedAt;
  if (Number.isNaN(parsed.getTime())) {
    return "--:--";
  }
  try {
    return getZonedDateAndTime(timeZone, parsed).time;
  } catch {
    return getZonedDateAndTime("UTC", parsed).time;
  }
}

function SmartNavigationButtons({
  item,
  compact = true,
}: {
  item: ItineraryItemRecord;
  compact?: boolean;
}) {
  const nav = buildSmartNavigationLinks({
    mapUrl: item.mapUrl,
    localName: item.localName,
    localAddress: item.localAddress,
    address: item.address,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
  });

  async function handleCopyText() {
    if (!nav.copyText) return;
    try {
      await navigator.clipboard.writeText(nav.copyText);
      toast.success("已複製地址／座標，方便貼上導航");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製");
    }
  }

  if (nav.region === "south_korea") {
    return (
      <>
        {nav.naverWebUrl ? (
          <Button
            asChild
            variant={compact ? "outline" : "default"}
            size="sm"
            className={cn(
              "min-h-[44px] px-3 text-xs",
              compact && "bg-card",
            )}
          >
            <a
              data-testid={`nav-naver-${item.id}`}
              href={nav.naverWebUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Naver Map 網頁</span>
            </a>
          </Button>
        ) : null}

        {nav.copyText ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`nav-copy-${item.id}`}
            onClick={handleCopyText}
            className="min-h-[44px] bg-card px-3 text-xs"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>複製韓國地址</span>
          </Button>
        ) : null}

        {nav.googleMapsUrl ? (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="min-h-[44px] bg-card px-3 text-xs"
          >
            <a
              data-testid={`nav-google-${item.id}`}
              href={nav.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google Maps</span>
            </a>
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <>
      {nav.googleMapsUrl ? (
        <Button
          asChild
          variant={compact ? "outline" : "default"}
          size="sm"
          className={cn("min-h-[44px] px-3 text-xs", compact && "bg-card")}
        >
          <a
            data-testid={`nav-google-${item.id}`}
            href={nav.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Google Maps</span>
          </a>
        </Button>
      ) : null}

      {nav.appleMapsUrl ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="min-h-[44px] bg-card px-3 text-xs"
        >
          <a
            data-testid={`nav-apple-${item.id}`}
            href={nav.appleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Apple Maps</span>
          </a>
        </Button>
      ) : null}
    </>
  );
}

function TodayScheduleItemCard({
  tripId,
  item,
  destination,
  timeZone,
  currentUserId,
  isTripOwner,
  canEdit,
  isOnline,
  isBusyOps,
  notes,
  onShowAddress,
  onToggleArrived,
  onToggleTimeLock,
  onNoteCreated,
  onNoteDeleted,
}: {
  tripId: string;
  item: ItineraryItemRecord;
  destination: string;
  timeZone: string;
  currentUserId: string;
  isTripOwner: boolean;
  canEdit: boolean;
  isOnline: boolean;
  isBusyOps: boolean;
  notes: ItineraryNoteDetail[];
  onShowAddress: (item: ItineraryItemRecord) => void;
  onToggleArrived: (item: ItineraryItemRecord) => void;
  onToggleTimeLock: (item: ItineraryItemRecord) => void;
  onNoteCreated: (note: ItineraryNoteDetail) => void;
  onNoteDeleted: (noteId: string) => void;
}) {
  const displayLocation =
    item.localName?.trim() ||
    item.locationName?.trim() ||
    item.address?.trim() ||
    item.localAddress?.trim() ||
    null;

  return (
    <article
      data-testid={`today-item-card-${item.id}`}
      aria-label={`${item.title} (${destination})`}
      className="flex min-w-0 overflow-hidden rounded-md border border-border bg-surface"
    >
      <div className="flex w-[72px] shrink-0 flex-col justify-start bg-card px-2 py-3 text-center sm:w-20 sm:px-3">
        <span
          data-testid={`today-item-time-${item.id}`}
          className="font-mono text-xs font-semibold text-foreground tabular-nums"
        >
          {item.startTime || "彈性"}
        </span>
        {item.endTime ? (
          <span className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            {item.endTime}
          </span>
        ) : null}
      </div>

      <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <CategoryStamp category={item.category} />
          <BookingStatusStamp status={item.bookingStatus} />

          {item.isTimeLocked ? (
            <span
              data-testid={`locked-badge-${item.id}`}
              style={{
                color: "var(--stamp-transit)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
              }}
              className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            >
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              <span>時間鎖定</span>
            </span>
          ) : null}

          {item.arrivedAt ? (
            <span
              data-testid={`arrived-stamp-${item.id}`}
              style={{
                color: "var(--stamp-lodging)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-lodging) 55%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
              }}
              className="inline-flex -rotate-1 items-center gap-1 rounded-sm border-2 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase tabular-nums"
            >
              <Stamp className="h-3 w-3" aria-hidden="true" />
              <span>ARRIVED · {formatArrivedTime(item.arrivedAt, timeZone)}</span>
            </span>
          ) : null}
        </div>

        <h3
          className={cn(
            "break-words text-sm font-semibold text-foreground",
            item.bookingStatus === "cancelled" &&
              "line-through text-muted-foreground",
          )}
        >
          {item.title}
        </h3>

        {displayLocation ? (
          <p className="flex items-start gap-1.5 break-words text-xs text-muted-foreground">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{displayLocation}</span>
          </p>
        ) : null}

        {item.transitMeta ? (
          <TransitMetaStrip transitMeta={item.transitMeta} />
        ) : null}

        {item.notes ? (
          <p className="break-words text-xs text-muted-foreground">
            {item.notes}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {canEdit && isOnline ? (
            <>
              <Button
                type="button"
                variant={item.arrivedAt ? "secondary" : "default"}
                size="sm"
                disabled={isBusyOps}
                data-testid={`toggle-arrived-${item.id}`}
                onClick={() => onToggleArrived(item)}
                className="min-h-[44px] px-3 text-xs"
              >
                {isBusyOps ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Stamp className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{item.arrivedAt ? "已到達蓋章" : "到達蓋章"}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusyOps}
                data-testid={`toggle-lock-${item.id}`}
                onClick={() => onToggleTimeLock(item)}
                className="min-h-[44px] bg-card px-3 text-xs"
              >
                {item.isTimeLocked ? (
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{item.isTimeLocked ? "解除鎖定" : "鎖定時間"}</span>
              </Button>
            </>
          ) : null}

          <SmartNavigationButtons item={item} compact />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onShowAddress(item)}
            className="min-h-[44px] bg-card px-3 text-xs"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>出示當地地址</span>
          </Button>
        </div>

        <ItemNotesSection
          tripId={tripId}
          itemId={item.id}
          currentUserId={currentUserId}
          isTripOwner={isTripOwner}
          canEdit={canEdit}
          isOnline={isOnline}
          notes={notes}
          onNoteCreated={onNoteCreated}
          onNoteDeleted={onNoteDeleted}
        />
      </div>
    </article>
  );
}

export function TodayViewPanel({
  trip,
  state,
  role = "viewer",
  currentUserId = "",
  initialNotes = [],
  initialTransitLegs = [],
  immigrationCardData,
  isArchived = Boolean(trip.archivedAt),
}: TodayViewPanelProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const canEdit = (role === "owner" || role === "editor") && !isArchived;
  const isTripOwner = role === "owner";

  const [itemsById, setItemsById] = useState<Record<string, ItineraryItemRecord>>(
    () => buildItemsMap(collectStateItems(state)),
  );
  const [tripTimezone, setTripTimezone] = useState(trip.timezone);
  const [tripVersion, setTripVersion] = useState(trip.version);
  const [notes, setNotes] = useState<ItineraryNoteDetail[]>(initialNotes);
  const [transitLegs, setTransitLegs] =
    useState<TripTransitLegRecord[]>(initialTransitLegs);
  const [editingLegContext, setEditingLegContext] = useState<{
    fromItem: ItineraryItemRecord;
    toItem: ItineraryItemRecord;
    leg: TripTransitLegRecord | null;
  } | null>(null);
  const [stationCardLeg, setStationCardLeg] =
    useState<TripTransitLegRecord | null>(null);
  const [applyBackupContext, setApplyBackupContext] = useState<{
    leg: TripTransitLegRecord;
    dayItems: ItineraryItemRecord[];
  } | null>(null);

  const [mounted, setMounted] = useState(false);
  const [homeTimeZone, setHomeTimeZone] = useState<string>("UTC");
  const [homeClock, setHomeClock] = useState<string>("--:--");
  const [destClock, setDestClock] = useState<string>(state.currentTime);

  const [tzEditorOpen, setTzEditorOpen] = useState(false);
  const [tzDraft, setTzDraft] = useState(trip.timezone);
  const [isSavingTz, setIsSavingTz] = useState(false);

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [gpsStatus, setGpsStatus] = useState<
    "idle" | "locating" | "ready" | "unavailable"
  >("idle");

  const [immigrationOpen, setImmigrationOpen] = useState(false);
  const [addressTarget, setAddressTarget] = useState<ItineraryItemRecord | null>(
    null,
  );
  const [shiftTarget, setShiftTarget] = useState<{
    dayId: string;
    dayNumber: number;
    items: ItineraryItemRecord[];
  } | null>(null);
  const [busyOpsId, setBusyOpsId] = useState<string | null>(null);

  const [selectedDayId, setSelectedDayId] = useState<string>(
    state.phase === "after" ? (state.days[0]?.id ?? "") : "",
  );
  const [weatherByDayId, setWeatherByDayId] = useState<
    Record<string, DayWeatherForecast>
  >({});

  useEffect(() => {
    setItemsById(buildItemsMap(collectStateItems(state)));
  }, [state]);

  useEffect(() => {
    setTripTimezone(trip.timezone);
    setTzDraft(trip.timezone);
    setTripVersion(trip.version);
  }, [trip.timezone, trip.version]);

  useEffect(() => {
    setNotes(initialNotes);
  }, [initialNotes]);

  useEffect(() => {
    setTransitLegs(initialTransitLegs);
  }, [initialTransitLegs]);

  const transitLegByPairKey = useMemo(() => {
    const map = new Map<string, TripTransitLegRecord>();
    for (const leg of transitLegs) {
      map.set(`${leg.fromItemId}::${leg.toItemId}`, leg);
    }
    return map;
  }, [transitLegs]);

  useEffect(() => {
    setMounted(true);
    const localZone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setHomeTimeZone(localZone);

    const refreshClocks = () => {
      const now = new Date();
      try {
        setHomeClock(getZonedDateAndTime(localZone, now).time);
      } catch {
        setHomeClock(getZonedDateAndTime("UTC", now).time);
      }
      try {
        setDestClock(getZonedDateAndTime(tripTimezone, now).time);
      } catch {
        setDestClock(state.currentTime);
      }
    };

    refreshClocks();
    const intervalId = setInterval(refreshClocks, 30_000);
    return () => clearInterval(intervalId);
  }, [tripTimezone, state.currentTime]);

  const requestGeolocation = useCallback(() => {
    if (
      typeof navigator === "undefined" ||
      !("geolocation" in navigator) ||
      typeof navigator.geolocation?.getCurrentPosition !== "function"
    ) {
      setGpsStatus("unavailable");
      return;
    }

    setGpsStatus("locating");
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords?.latitude;
          const lng = pos.coords?.longitude;
          if (isValidCoordinates(lat, lng)) {
            setUserCoords({ lat, lng });
            setGpsStatus("ready");
          } else {
            setGpsStatus("unavailable");
          }
        },
        () => {
          // Silent degradation when user denies GPS permission or signal is unavailable.
          setGpsStatus("unavailable");
        },
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 },
      );
    } catch {
      setGpsStatus("unavailable");
    }
  }, []);

  useEffect(() => {
    requestGeolocation();
  }, [requestGeolocation]);

  useEffect(() => {
    if (!isOnline) {
      return;
    }

    const controller = new AbortController();
    fetch(`/api/trips/${trip.id}/weather`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { days?: DayWeatherForecast[] };
        };
        if (json.ok && Array.isArray(json.data?.days)) {
          const map: Record<string, DayWeatherForecast> = {};
          for (const d of json.data.days) {
            map[d.dayId] = d;
          }
          setWeatherByDayId(map);
        }
      })
      .catch(() => {
        // Silent degradation
      });

    return () => controller.abort();
  }, [trip.id, isOnline]);

  const mapItemsWithLiveOps = useCallback(
    (items: ItineraryItemRecord[]): ItineraryItemRecord[] =>
      items.map((item) => itemsById[item.id] ?? item),
    [itemsById],
  );

  const liveDayOneItems = useMemo(
    () =>
      state.phase === "before" ? mapItemsWithLiveOps(state.dayOneItems) : [],
    [state, mapItemsWithLiveOps],
  );

  const liveTodayItems = useMemo(
    () =>
      state.phase === "during" ? mapItemsWithLiveOps(state.todayItems) : [],
    [state, mapItemsWithLiveOps],
  );

  const liveNextUpItem = useMemo(() => {
    if (state.phase !== "during" || !state.nextUpItem) {
      return null;
    }
    return itemsById[state.nextUpItem.id] ?? state.nextUpItem;
  }, [state, itemsById]);

  const resolvedImmigrationData = useMemo(
    () =>
      immigrationCardData ??
      extractImmigrationCardData({
        trip: { ...trip, timezone: tripTimezone },
        days: [],
        items: collectStateItems(state).map((it) => itemsById[it.id] ?? it),
        tickets: [],
      }),
    [immigrationCardData, trip, tripTimezone, state, itemsById],
  );

  async function handleSaveTimezone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = tzDraft.trim();
    if (!trimmed) {
      toast.error("請選擇或輸入有效的 IANA 時區名稱");
      return;
    }
    setIsSavingTz(true);
    try {
      const result = await updateTripTimezoneAction(trip.id, {
        timezone: trimmed,
        expectedTripVersion: tripVersion,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setTripTimezone(result.data.trip.timezone);
      setTripVersion(result.data.trip.version);
      setTzEditorOpen(false);
      toast.success(`已切換當地時區為 ${result.data.trip.timezone}`);
      router.refresh();
    } catch {
      toast.error("更新旅程時區失敗，請稍後再試");
    } finally {
      setIsSavingTz(false);
    }
  }

  async function handleToggleArrived(item: ItineraryItemRecord) {
    setBusyOpsId(item.id);
    try {
      const result = await updateItineraryItemOpsAction(trip.id, item.id, {
        arrived: !item.arrivedAt,
        expectedVersion: item.version,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      const updated = result.data.item;
      setItemsById((prev) => ({ ...prev, [updated.id]: updated }));
      toast.success(
        updated.arrivedAt
          ? `已為「${updated.title}」蓋上到達打卡印章`
          : `已取消「${updated.title}」的到達打卡印章`,
      );
      router.refresh();
    } catch {
      toast.error("更新到達打卡狀態時發生異常");
    } finally {
      setBusyOpsId(null);
    }
  }

  async function handleToggleTimeLock(item: ItineraryItemRecord) {
    setBusyOpsId(item.id);
    try {
      const result = await updateItineraryItemOpsAction(trip.id, item.id, {
        isTimeLocked: !item.isTimeLocked,
        expectedVersion: item.version,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      const updated = result.data.item;
      setItemsById((prev) => ({ ...prev, [updated.id]: updated }));
      toast.success(
        updated.isTimeLocked
          ? `已鎖定「${updated.title}」時段（延誤順延將自動跳過）`
          : `已解除「${updated.title}」時段鎖定`,
      );
      router.refresh();
    } catch {
      toast.error("更新時間鎖定狀態時發生異常");
    } finally {
      setBusyOpsId(null);
    }
  }

  function handleDayShifted(
    updatedDayItems: ItineraryItemRecord[],
    newTripVersion: number,
  ) {
    setItemsById((prev) => {
      const next = { ...prev };
      for (const item of updatedDayItems) {
        next[item.id] = item;
      }
      return next;
    });
    setTripVersion(newTripVersion);
    router.refresh();
  }

  const nextUpCountdownLabel = useMemo(() => {
    if (!liveNextUpItem?.startTime) return null;
    const startMin = parseHhMmToMinutes(liveNextUpItem.startTime);
    const nowMin = parseHhMmToMinutes(destClock);
    if (startMin === null || nowMin === null) return null;
    const diff = startMin - nowMin;
    if (diff > 0) {
      if (diff >= 60) {
        const hrs = Math.floor(diff / 60);
        const mins = diff % 60;
        return mins > 0 ? `距離開始 ${hrs} 小時 ${mins} 分鐘` : `距離開始 ${hrs} 小時`;
      }
      return `距離開始 ${diff} 分鐘`;
    }
    const endMin = parseHhMmToMinutes(liveNextUpItem.endTime);
    if (endMin !== null && nowMin <= endMin) {
      return "時段進行中";
    }
    return null;
  }, [liveNextUpItem, destClock]);

  const nextUpDistanceLabel = useMemo(() => {
    if (
      !userCoords ||
      !liveNextUpItem ||
      typeof liveNextUpItem.lat !== "number" ||
      typeof liveNextUpItem.lng !== "number" ||
      !isValidCoordinates(liveNextUpItem.lat, liveNextUpItem.lng)
    ) {
      return null;
    }
    const km = haversineDistanceKm(
      userCoords.lat,
      userCoords.lng,
      liveNextUpItem.lat,
      liveNextUpItem.lng,
    );
    return `直線距離 ${formatDistanceKm(km)}`;
  }, [userCoords, liveNextUpItem]);

  const selectedArchiveDay =
    state.phase === "after"
      ? (state.days.find((d) => d.id === selectedDayId) ?? state.days[0] ?? null)
      : null;

  const selectedArchiveItems =
    state.phase === "after" && selectedArchiveDay
      ? mapItemsWithLiveOps(state.itemsByDayId[selectedArchiveDay.id] ?? [])
      : [];
  const selectedArchivePlanBItems =
    state.phase === "after" && selectedArchiveDay
      ? (state.planBByDayId[selectedArchiveDay.id] ?? [])
      : [];
  const selectedArchiveSpanBanners =
    state.phase === "after" && selectedArchiveDay
      ? (state.spanBannersByDayId[selectedArchiveDay.id] ?? [])
      : [];

  return (
    <div className="min-w-0 space-y-5">
      {/* Field-Ops Header: Dual Clocks + Immigration Card + GPS Radar */}
      <Card
        data-testid="today-field-ops-bar"
        className="overflow-hidden border-border bg-card"
      >
        <div className="space-y-3 bg-surface p-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0 rounded-sm border border-border bg-card px-3 py-2">
              <p className="truncate font-mono text-[10px] font-medium text-muted-foreground uppercase">
                HOME TIME · {mounted ? homeTimeZone : "—"}
              </p>
              <p
                data-testid="home-clock-value"
                className="mt-0.5 font-mono text-lg font-bold text-foreground tabular-nums"
              >
                {homeClock}
              </p>
            </div>

            <div className="min-w-0 rounded-sm border border-border bg-card px-3 py-2">
              <p className="truncate font-mono text-[10px] font-medium text-muted-foreground uppercase">
                LOCAL TIME · {tripTimezone}
              </p>
              <p
                data-testid="dest-clock-value"
                className="mt-0.5 font-mono text-lg font-bold text-foreground tabular-nums"
              >
                {destClock}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="open-immigration-card-btn"
              onClick={() => setImmigrationOpen(true)}
              className="min-h-[44px] bg-card px-3 text-xs"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>入境申報速查卡</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="gps-radar-btn"
              onClick={requestGeolocation}
              className="min-h-[44px] bg-card px-3 text-xs"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {gpsStatus === "ready" && userCoords
                  ? `GPS 已定位（${userCoords.lat.toFixed(2)}, ${userCoords.lng.toFixed(2)}）`
                  : gpsStatus === "locating"
                    ? "定位偵測中…"
                    : "更新 GPS 距離"}
              </span>
            </Button>

            {canEdit && isOnline ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="toggle-timezone-editor-btn"
                onClick={() => setTzEditorOpen((prev) => !prev)}
                className="min-h-[44px] bg-card px-3 text-xs"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>設定當地時區</span>
              </Button>
            ) : null}
          </div>

          {tzEditorOpen && canEdit ? (
            <form
              onSubmit={handleSaveTimezone}
              className="grid grid-cols-1 gap-2 border-t border-dashed border-border pt-3 sm:grid-cols-[1fr_1fr_auto]"
            >
              <Select
                disabled={isSavingTz}
                value={
                  COMMON_TIMEZONES.some((z) => z.value === tzDraft)
                    ? tzDraft
                    : "__custom__"
                }
                onValueChange={(val) => {
                  if (val !== "__custom__") {
                    setTzDraft(val);
                  }
                }}
              >
                <SelectTrigger className="h-10 bg-card text-xs">
                  <SelectValue placeholder="常用旅遊時區" />
                </SelectTrigger>
                <SelectContent>
                  {COMMON_TIMEZONES.map((zone) => (
                    <SelectItem key={zone.value} value={zone.value}>
                      {zone.label}
                    </SelectItem>
                  ))}
                  <SelectItem value="__custom__">手動輸入 IANA 時區</SelectItem>
                </SelectContent>
              </Select>

              <Input
                type="text"
                aria-label="IANA 時區名稱"
                placeholder="例如 Asia/Seoul"
                disabled={isSavingTz}
                value={tzDraft}
                onChange={(e) => setTzDraft(e.target.value)}
                className="h-10 bg-card font-mono text-xs"
              />

              <Button
                type="submit"
                size="sm"
                disabled={isSavingTz}
                className="min-h-[40px] px-4 text-xs"
              >
                {isSavingTz ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>套用時區</span>
              </Button>
            </form>
          ) : null}
        </div>
      </Card>

      {state.phase === "before" ? (
        <div className="space-y-5">
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/50 px-5 py-3">
              <div className="flex items-center gap-2">
                <PlaneTakeoff className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                  PRE-DEPARTURE COUNTDOWN
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {state.todayDate} · {destClock}
              </span>
            </div>

            <div className="flex flex-col gap-3 bg-surface p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  目的地當地時間（{tripTimezone}）
                </p>
                <h2 className="text-2xl font-bold tracking-tight text-foreground">
                  距離出發{" "}
                  <span className="font-mono tabular-nums">
                    {state.daysUntilDeparture}
                  </span>{" "}
                  日
                </h2>
              </div>

              <div className="rounded-sm border border-border bg-card px-3.5 py-2 font-mono text-xs tabular-nums">
                出發日：{trip.startDate}
              </div>
            </div>
          </Card>

          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  DAY 01 PREVIEW · {trip.startDate}
                </h3>
                {state.dayOne?.title ? (
                  <p className="text-xs text-muted-foreground">
                    {state.dayOne.title}
                  </p>
                ) : null}
              </div>

              {canEdit &&
              isOnline &&
              state.dayOne &&
              liveDayOneItems.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="open-ripple-shift-btn"
                  onClick={() =>
                    setShiftTarget({
                      dayId: state.dayOne!.id,
                      dayNumber: state.dayOne!.dayNumber,
                      items: liveDayOneItems,
                    })
                  }
                  className="min-h-[44px] bg-card px-3 text-xs"
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>延誤順延</span>
                </Button>
              ) : null}
            </div>

            <SpanBannerStrip
              banners={state.dayOneSpanBanners}
              destination={trip.destination}
            />

            {state.dayOne && (weatherByDayId[state.dayOne.id] || !isOnline) ? (
              <Card className="overflow-hidden border-border bg-card">
                <DayWeatherStrip
                  weather={weatherByDayId[state.dayOne.id]}
                  offline={!isOnline}
                  dayNumber={state.dayOne.dayNumber}
                  compact
                />
              </Card>
            ) : null}

            {liveDayOneItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                Day 1 尚未安排項目，返回行程本即可新增。
              </div>
            ) : (
              <div className="space-y-2">
                {liveDayOneItems.map((item, idx) => {
                  const prevItem = idx > 0 ? liveDayOneItems[idx - 1]! : null;
                  const structuredLeg = prevItem
                    ? (transitLegByPairKey.get(`${prevItem.id}::${item.id}`) ??
                      null)
                    : null;
                  return (
                    <div key={item.id} className="space-y-1.5">
                      {prevItem ? (
                        <TransitLegConnectorCard
                          fromItem={prevItem}
                          toItem={item}
                          leg={structuredLeg}
                          weather={
                            state.dayOne
                              ? (weatherByDayId[state.dayOne.id] ?? null)
                              : null
                          }
                          calendarDate={trip.startDate}
                          tripTimezone={tripTimezone}
                          isToday={false}
                          canEdit={canEdit && isOnline}
                          isArchived={isArchived}
                          onEditLeg={() =>
                            setEditingLegContext({
                              fromItem: prevItem,
                              toItem: item,
                              leg: structuredLeg,
                            })
                          }
                          onOpenStationCard={setStationCardLeg}
                          onOpenApplyBackup={(targetLeg) =>
                            setApplyBackupContext({
                              leg: targetLeg,
                              dayItems: liveDayOneItems,
                            })
                          }
                        />
                      ) : null}
                      <TodayScheduleItemCard
                        tripId={trip.id}
                        item={item}
                        destination={trip.destination}
                        timeZone={tripTimezone}
                        currentUserId={currentUserId}
                        isTripOwner={isTripOwner}
                        canEdit={canEdit}
                        isOnline={isOnline}
                        isBusyOps={busyOpsId === item.id}
                        notes={notes.filter(
                          (n) => n.itineraryItemId === item.id,
                        )}
                        onShowAddress={setAddressTarget}
                        onToggleArrived={handleToggleArrived}
                        onToggleTimeLock={handleToggleTimeLock}
                        onNoteCreated={(note) =>
                          setNotes((prev) => [...prev, note])
                        }
                        onNoteDeleted={(noteId) =>
                          setNotes((prev) =>
                            prev.filter((n) => n.id !== noteId),
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <PlanBDrawer
              dayNumber={1}
              destination={trip.destination}
              planBItems={state.dayOnePlanBItems}
              defaultOpen={false}
              userCoords={userCoords}
            />
          </section>
        </div>
      ) : null}

      {state.phase === "during" ? (
        <div className="space-y-5">
          {/* Pinned NEXT UP Card */}
          <Card className="overflow-hidden border-foreground/30 bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/60 px-5 py-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                  NEXT UP · DAY {String(state.currentDayNumber).padStart(2, "0")}
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {state.todayDate} · {destClock}
              </span>
            </div>

            {liveNextUpItem ? (
              <div className="space-y-4 bg-surface p-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CategoryStamp category={liveNextUpItem.category} />
                    <BookingStatusStamp status={liveNextUpItem.bookingStatus} />
                    {liveNextUpItem.startTime ? (
                      <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                        {liveNextUpItem.startTime}
                        {liveNextUpItem.endTime
                          ? `–${liveNextUpItem.endTime}`
                          : ""}
                      </span>
                    ) : null}
                    {nextUpCountdownLabel ? (
                      <span
                        data-testid="next-up-countdown"
                        className="inline-flex items-center gap-1 rounded-sm border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-foreground tabular-nums"
                      >
                        <Timer className="h-3 w-3" aria-hidden="true" />
                        <span>{nextUpCountdownLabel}</span>
                      </span>
                    ) : null}
                    {nextUpDistanceLabel ? (
                      <span
                        data-testid="next-up-distance"
                        style={{
                          color: "var(--stamp-transit)",
                          borderColor:
                            "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                          backgroundColor:
                            "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                        }}
                        className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                      >
                        <Compass className="h-3 w-3" aria-hidden="true" />
                        <span>{nextUpDistanceLabel}</span>
                      </span>
                    ) : null}
                  </div>
                  <h2 className="break-words text-xl font-bold tracking-tight text-foreground">
                    {liveNextUpItem.title}
                  </h2>
                  {liveNextUpItem.locationName ||
                  liveNextUpItem.address ||
                  liveNextUpItem.localAddress ? (
                    <p className="break-words text-xs text-muted-foreground">
                      {liveNextUpItem.localAddress ||
                        liveNextUpItem.address ||
                        liveNextUpItem.locationName}
                    </p>
                  ) : null}

                  {liveNextUpItem.transitMeta ? (
                    <TransitMetaStrip transitMeta={liveNextUpItem.transitMeta} />
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  <SmartNavigationButtons item={liveNextUpItem} compact={false} />

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAddressTarget(liveNextUpItem)}
                    className="min-h-[44px] bg-card px-3 text-xs"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>出示當地地址</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="bg-surface p-5 text-sm text-muted-foreground">
                今日預定時段行程已告一段落，或尚未安排項目。
              </div>
            )}
          </Card>

          {/* Today's Full Schedule */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  TODAY&apos;S SCHEDULE · DAY{" "}
                  {String(state.currentDayNumber).padStart(2, "0")}
                </h3>
                {state.currentDay?.title ? (
                  <p className="text-xs font-medium text-foreground">
                    {state.currentDay.title}
                  </p>
                ) : null}
              </div>

              {canEdit &&
              isOnline &&
              state.currentDay &&
              liveTodayItems.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="open-ripple-shift-btn"
                  onClick={() =>
                    setShiftTarget({
                      dayId: state.currentDay!.id,
                      dayNumber: state.currentDay!.dayNumber,
                      items: liveTodayItems,
                    })
                  }
                  className="min-h-[44px] bg-card px-3 text-xs"
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>延誤順延</span>
                </Button>
              ) : null}
            </div>

            <SpanBannerStrip
              banners={state.todaySpanBanners}
              destination={trip.destination}
            />

            {state.currentDay &&
            (weatherByDayId[state.currentDay.id] || !isOnline) ? (
              <Card className="overflow-hidden border-border bg-card">
                <DayWeatherStrip
                  weather={weatherByDayId[state.currentDay.id]}
                  offline={!isOnline}
                  dayNumber={state.currentDay.dayNumber}
                  compact
                />
              </Card>
            ) : null}

            {liveTodayItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                今日尚未安排行程項目。
              </div>
            ) : (
              <div className="space-y-2">
                {liveTodayItems.map((item, idx) => {
                  const prevItem = idx > 0 ? liveTodayItems[idx - 1]! : null;
                  const structuredLeg = prevItem
                    ? (transitLegByPairKey.get(`${prevItem.id}::${item.id}`) ??
                      null)
                    : null;
                  return (
                    <div key={item.id} className="space-y-1.5">
                      {prevItem ? (
                        <TransitLegConnectorCard
                          fromItem={prevItem}
                          toItem={item}
                          leg={structuredLeg}
                          weather={
                            state.currentDay
                              ? (weatherByDayId[state.currentDay.id] ?? null)
                              : null
                          }
                          calendarDate={state.todayDate}
                          tripTimezone={tripTimezone}
                          isToday={true}
                          canEdit={canEdit && isOnline}
                          isArchived={isArchived}
                          onEditLeg={() =>
                            setEditingLegContext({
                              fromItem: prevItem,
                              toItem: item,
                              leg: structuredLeg,
                            })
                          }
                          onOpenStationCard={setStationCardLeg}
                          onOpenApplyBackup={(targetLeg) =>
                            setApplyBackupContext({
                              leg: targetLeg,
                              dayItems: liveTodayItems,
                            })
                          }
                        />
                      ) : null}
                      <TodayScheduleItemCard
                        tripId={trip.id}
                        item={item}
                        destination={trip.destination}
                        timeZone={tripTimezone}
                        currentUserId={currentUserId}
                        isTripOwner={isTripOwner}
                        canEdit={canEdit}
                        isOnline={isOnline}
                        isBusyOps={busyOpsId === item.id}
                        notes={notes.filter(
                          (n) => n.itineraryItemId === item.id,
                        )}
                        onShowAddress={setAddressTarget}
                        onToggleArrived={handleToggleArrived}
                        onToggleTimeLock={handleToggleTimeLock}
                        onNoteCreated={(note) =>
                          setNotes((prev) => [...prev, note])
                        }
                        onNoteDeleted={(noteId) =>
                          setNotes((prev) =>
                            prev.filter((n) => n.id !== noteId),
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <PlanBDrawer
              dayNumber={state.currentDayNumber}
              destination={trip.destination}
              planBItems={state.todayPlanBItems}
              defaultOpen={false}
              userCoords={userCoords}
            />
          </section>
        </div>
      ) : null}

      {state.phase === "after" ? (
        <div className="space-y-5">
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/50 px-5 py-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                  TRIP COMPLETED
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                已回程 {state.daysSinceReturn} 日
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-surface p-6">
              <div className="space-y-1">
                <h2 className="text-xl font-bold tracking-tight text-foreground">
                  旅程已圓滿結束
                </h2>
                <p className="text-xs text-muted-foreground">
                  共 {state.days.length} 天 · 已排程 {state.scheduledCount}{" "}
                  項行程 · 靈感清單保留 {state.wishlistCount} 項
                </p>
              </div>
            </div>
          </Card>

          <section className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {state.days.map((day) => {
                const isSelected = selectedArchiveDay?.id === day.id;
                return (
                  <Button
                    key={day.id}
                    type="button"
                    size="sm"
                    variant={isSelected ? "default" : "outline"}
                    onClick={() => setSelectedDayId(day.id)}
                    className={
                      isSelected
                        ? "h-8 px-2.5 font-mono text-xs tabular-nums"
                        : "h-8 bg-surface px-2.5 font-mono text-xs tabular-nums"
                    }
                  >
                    DAY {String(day.dayNumber).padStart(2, "0")}
                  </Button>
                );
              })}
            </div>

            {selectedArchiveDay ? (
              <div className="space-y-2">
                <p className="font-mono text-xs text-muted-foreground tabular-nums">
                  DAY {String(selectedArchiveDay.dayNumber).padStart(2, "0")} ·{" "}
                  {addDaysToIsoDate(
                    trip.startDate,
                    selectedArchiveDay.dayNumber - 1,
                  )}
                  {selectedArchiveDay.title
                    ? ` · ${selectedArchiveDay.title}`
                    : ""}
                </p>

                <SpanBannerStrip
                  banners={selectedArchiveSpanBanners}
                  destination={trip.destination}
                />

                {weatherByDayId[selectedArchiveDay.id] || !isOnline ? (
                  <Card className="overflow-hidden border-border bg-card">
                    <DayWeatherStrip
                      weather={weatherByDayId[selectedArchiveDay.id]}
                      offline={!isOnline}
                      dayNumber={selectedArchiveDay.dayNumber}
                      compact
                    />
                  </Card>
                ) : null}

                {selectedArchiveItems.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border bg-card px-4 py-5 text-center text-xs text-muted-foreground">
                    當日無行程紀錄。
                  </div>
                ) : (
                  selectedArchiveItems.map((item) => (
                    <TodayScheduleItemCard
                      key={item.id}
                      tripId={trip.id}
                      item={item}
                      destination={trip.destination}
                      timeZone={tripTimezone}
                      currentUserId={currentUserId}
                      isTripOwner={isTripOwner}
                      canEdit={canEdit}
                      isOnline={isOnline}
                      isBusyOps={busyOpsId === item.id}
                      notes={notes.filter((n) => n.itineraryItemId === item.id)}
                      onShowAddress={setAddressTarget}
                      onToggleArrived={handleToggleArrived}
                      onToggleTimeLock={handleToggleTimeLock}
                      onNoteCreated={(note) => setNotes((prev) => [...prev, note])}
                      onNoteDeleted={(noteId) =>
                        setNotes((prev) => prev.filter((n) => n.id !== noteId))
                      }
                    />
                  ))
                )}

                <PlanBDrawer
                  dayNumber={selectedArchiveDay.dayNumber}
                  destination={trip.destination}
                  planBItems={selectedArchivePlanBItems}
                  defaultOpen={false}
                  userCoords={userCoords}
                />
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {currentUserId ? (
        <TempAnchorCard
          userId={currentUserId}
          tripId={trip.id}
          userCoords={userCoords}
        />
      ) : null}

      <ImmigrationCardDialog
        open={immigrationOpen}
        onOpenChange={setImmigrationOpen}
        data={resolvedImmigrationData}
      />

      {shiftTarget ? (
        <RippleShiftDialog
          key={`${shiftTarget.dayId}-${tripVersion}`}
          open={Boolean(shiftTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setShiftTarget(null);
            }
          }}
          tripId={trip.id}
          tripVersion={tripVersion}
          dayNumber={shiftTarget.dayNumber}
          dayId={shiftTarget.dayId}
          dayItems={shiftTarget.items}
          onShifted={handleDayShifted}
        />
      ) : null}

      <LocalAddressDialog
        open={Boolean(addressTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setAddressTarget(null);
          }
        }}
        title={addressTarget?.title ?? ""}
        destination={trip.destination}
        localName={addressTarget?.localName ?? null}
        localAddress={addressTarget?.localAddress ?? null}
        localPhone={addressTarget?.localPhone ?? null}
        address={addressTarget?.address ?? null}
        locationName={addressTarget?.locationName ?? null}
        lat={addressTarget?.lat ?? null}
        lng={addressTarget?.lng ?? null}
      />

      <TransitLegEditorDialog
        open={Boolean(editingLegContext)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingLegContext(null);
          }
        }}
        tripId={trip.id}
        fromItem={editingLegContext?.fromItem ?? null}
        toItem={editingLegContext?.toItem ?? null}
        existingLeg={editingLegContext?.leg ?? null}
        onSaved={(savedLeg) => {
          setTransitLegs((prev) => {
            const idx = prev.findIndex((l) => l.id === savedLeg.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = savedLeg;
              return next;
            }
            return [...prev, savedLeg];
          });
          router.refresh();
        }}
        onDeleted={(deletedLegId) => {
          setTransitLegs((prev) => prev.filter((l) => l.id !== deletedLegId));
          router.refresh();
        }}
      />

      <BilingualStationCardDialog
        open={Boolean(stationCardLeg)}
        onOpenChange={(open) => {
          if (!open) {
            setStationCardLeg(null);
          }
        }}
        leg={stationCardLeg}
        destination={trip.destination}
      />

      <ApplyBackupTransitDialog
        open={Boolean(applyBackupContext)}
        onOpenChange={(open) => {
          if (!open) {
            setApplyBackupContext(null);
          }
        }}
        tripId={trip.id}
        tripVersion={tripVersion}
        leg={applyBackupContext?.leg ?? null}
        dayItems={applyBackupContext?.dayItems ?? []}
        onApplied={(result) => {
          setTransitLegs((prev) =>
            prev.map((l) => (l.id === result.leg.id ? result.leg : l)),
          );
          if (result.items.length > 0) {
            handleDayShifted(result.items, result.trip.version);
          } else {
            setTripVersion(result.trip.version);
            router.refresh();
          }
        }}
      />
    </div>
  );
}
