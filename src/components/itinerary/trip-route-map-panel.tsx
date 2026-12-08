"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import {
  ExternalLink,
  MapPin,
  Maximize2,
  Navigation,
  Pencil,
  Pin,
  Plus,
  Route,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { deleteTripPinAction } from "@/actions/pins";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { TripPinDialog } from "@/components/itinerary/trip-pin-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TRIP_PIN_CATEGORY_META } from "@/lib/constants";
import { buildGoogleMapsUrl, formatCoordinates } from "@/lib/maps";
import {
  buildDayRoutes,
  filterRouteViewByDayIds,
  formatDistanceKm,
  getInitialCenterForTrip,
  type PinnedRouteStop,
} from "@/lib/route-map";
import { cn } from "@/lib/utils";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripPinRecord } from "@/services/pins";
import type { TripDayRecord, TripRecord } from "@/services/trips";

import type { MapPinDisplay } from "@/components/itinerary/leaflet-route-canvas";
import type { DayRoute } from "@/lib/route-map";

interface TripLeafletRouteCanvasProps {
  routes: DayRoute<ItineraryItemWithVotes>[];
  boundsPoints: Array<[number, number]>;
  initialCenter: { lat: number; lng: number; zoom: number };
  isAllDays: boolean;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onOpenLocalAddress?: (item: ItineraryItemWithVotes) => void;
  pins?: MapPinDisplay[];
  showPins?: boolean;
  canEditPins?: boolean;
  onDeletePin?: (pinId: string) => void;
}

const DynamicLeafletRouteCanvas = dynamic<TripLeafletRouteCanvasProps>(
  () =>
    import("@/components/itinerary/leaflet-route-canvas").then(
      (mod) =>
        mod.LeafletRouteCanvas as ComponentType<TripLeafletRouteCanvasProps>,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[360px] w-full items-center justify-center rounded-md border border-border bg-card font-mono text-xs text-muted-foreground sm:h-[460px]">
        正在載入 OpenStreetMap 路線圖磚…
      </div>
    ),
  },
);

interface TripRouteMapPanelProps {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemWithVotes[];
  pins: TripPinRecord[];
  canEdit: boolean;
  onEditItem: (item: ItineraryItemWithVotes) => void;
  onPinCreated?: (pin: TripPinRecord) => void;
  onPinDeleted?: (pinId: string) => void;
}

export function TripRouteMapPanel({
  trip,
  days,
  items,
  pins,
  canEdit,
  onEditItem,
  onPinCreated,
  onPinDeleted,
}: TripRouteMapPanelProps) {
  const [visibleDayIds, setVisibleDayIds] = useState<Set<string>>(
    () => new Set(days.map((d) => d.id)),
  );
  const [showPins, setShowPins] = useState(true);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [deletingPinId, setDeletingPinId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [addressDialogItem, setAddressDialogItem] =
    useState<ItineraryItemWithVotes | null>(null);

  useEffect(() => {
    setVisibleDayIds((prev) => {
      const validIds = new Set(days.map((d) => d.id));
      const kept = new Set(Array.from(prev).filter((id) => validIds.has(id)));
      return kept.size > 0 ? kept : validIds;
    });
  }, [days]);

  const dayRoutes = useMemo(
    () => buildDayRoutes(days, items, trip.startDate),
    [days, items, trip.startDate],
  );

  const summary = useMemo(
    () => filterRouteViewByDayIds(dayRoutes, visibleDayIds),
    [dayRoutes, visibleDayIds],
  );

  const allPinnedStops = useMemo(() => {
    const stops: PinnedRouteStop[] = [];
    for (const route of summary.visibleRoutes) {
      for (const stop of route.pinnedStops) {
        stops.push(stop);
      }
    }
    return stops;
  }, [summary.visibleRoutes]);

  useEffect(() => {
    if (allPinnedStops.length === 0) {
      setSelectedItemId(null);
      return;
    }

    const stillVisible = allPinnedStops.some(
      (stop) => stop.item.id === selectedItemId,
    );
    if (!stillVisible) {
      setSelectedItemId(allPinnedStops[0]!.item.id);
    }
  }, [allPinnedStops, selectedItemId]);

  const selectedStop = useMemo(
    () =>
      allPinnedStops.find((stop) => stop.item.id === selectedItemId) ??
      allPinnedStops[0] ??
      null,
    [allPinnedStops, selectedItemId],
  );

  const initialCenter = useMemo(
    () => getInitialCenterForTrip(trip),
    [trip],
  );

  const isAllDaysSelected =
    days.length > 0 && visibleDayIds.size === days.length;

  function handleSelectAllDays() {
    setVisibleDayIds(new Set(days.map((d) => d.id)));
  }

  function handleToggleDay(dayId: string) {
    setVisibleDayIds((prev) => {
      const next = new Set(prev);
      if (next.has(dayId)) {
        next.delete(dayId);
      } else {
        next.add(dayId);
      }
      return next;
    });
  }

  async function handleDeletePin(pinId: string) {
    if (!canEdit || deletingPinId) {
      return;
    }
    setDeletingPinId(pinId);
    try {
      const result = await deleteTripPinAction(trip.id, pinId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已刪除常駐地標");
      onPinDeleted?.(pinId);
    } catch {
      toast.error("刪除常駐地標失敗，請稍後再試。");
    } finally {
      setDeletingPinId(null);
    }
  }

  const selectedStopMapsHref = selectedStop
    ? buildGoogleMapsUrl({
        mapUrl: selectedStop.item.mapUrl,
        localAddress: selectedStop.item.localAddress,
        address: selectedStop.item.address,
        locationName: selectedStop.item.locationName,
        lat: selectedStop.lat,
        lng: selectedStop.lng,
      })
    : null;

  const selectedStopHasAddressCard = selectedStop
    ? Boolean(
        selectedStop.item.localAddress?.trim() ||
          selectedStop.item.address?.trim() ||
          selectedStop.item.locationName?.trim(),
      )
    : false;

  return (
    <>
      <div className="space-y-4">
        {/* Multi-Day Overview Layer Switcher + Persistent Pins Bar */}
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Route className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                ROUTE MAP · OPENSTREETMAP
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground tabular-nums">
              <span>已定位 {summary.totalPinnedCount} 站</span>
              <span>·</span>
              <span>直線總距約 {formatDistanceKm(summary.totalDistanceKm)}</span>
              {pins.length > 0 ? (
                <>
                  <span>·</span>
                  <span>常駐地標 {pins.length}</span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="map-overview-all"
                variant={isAllDaysSelected ? "default" : "outline"}
                onClick={handleSelectAllDays}
                className={cn(
                  "h-7 px-2.5 font-mono text-xs tabular-nums",
                  !isAllDaysSelected && "bg-card",
                )}
              >
                全旅程總覽
              </Button>

              {dayRoutes.map((route) => {
                const isActive = visibleDayIds.has(route.day.id);
                return (
                  <Button
                    key={route.day.id}
                    type="button"
                    size="sm"
                    data-testid={`map-day-toggle-${route.day.dayNumber}`}
                    aria-pressed={isActive}
                    variant={isActive ? "default" : "outline"}
                    onClick={() => handleToggleDay(route.day.id)}
                    className={cn(
                      "h-7 gap-1.5 px-2.5 font-mono text-xs tabular-nums",
                      !isActive && "bg-card opacity-75",
                    )}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: route.color }}
                      aria-hidden="true"
                    />
                    <span>DAY {String(route.day.dayNumber).padStart(2, "0")}</span>
                    <span className="opacity-75">({route.pinnedStops.length})</span>
                  </Button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="map-pins-toggle"
                aria-pressed={showPins}
                variant={showPins ? "secondary" : "outline"}
                onClick={() => setShowPins((prev) => !prev)}
                className="h-7 gap-1.5 px-2.5 font-mono text-xs tabular-nums"
              >
                <Pin className="h-3 w-3" aria-hidden="true" />
                <span>常駐地標（{pins.length}）</span>
              </Button>

              {canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="map-add-pin-btn"
                  variant="outline"
                  onClick={() => setPinDialogOpen(true)}
                  className="h-7 gap-1 bg-card px-2.5 text-xs"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>新增常駐地標</span>
                </Button>
              ) : null}
            </div>
          </div>
        </Card>

        {/* Main 2-Column Map + Stop Sequence Layout */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          {/* Left Column: Map Canvas + Selected Stop Card */}
          <div className="min-w-0 space-y-4">
            <DynamicLeafletRouteCanvas
              routes={summary.visibleRoutes}
              boundsPoints={summary.boundsPoints}
              initialCenter={initialCenter}
              isAllDays={visibleDayIds.size > 1}
              selectedItemId={selectedStop?.item.id ?? null}
              onSelectItem={setSelectedItemId}
              onOpenLocalAddress={(item) => setAddressDialogItem(item)}
              pins={pins}
              showPins={showPins}
              canEditPins={canEdit}
              onDeletePin={handleDeletePin}
            />

            {selectedStop ? (
              <Card className="overflow-hidden border-border bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center rounded-sm px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums"
                      style={{ backgroundColor: selectedStop.dayColor }}
                    >
                      DAY {String(selectedStop.dayNumber).padStart(2, "0")} · 第{" "}
                      {selectedStop.stopNumber} 站
                    </span>
                    <CategoryStamp category={selectedStop.item.category} />
                    {selectedStop.item.startTime ? (
                      <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                        {selectedStop.item.startTime}
                        {selectedStop.item.endTime
                          ? ` - ${selectedStop.item.endTime}`
                          : ""}
                      </span>
                    ) : null}
                  </div>

                  {selectedStop.distanceFromPrevKm !== null ? (
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      距前一站約 {formatDistanceKm(selectedStop.distanceFromPrevKm)}
                    </span>
                  ) : null}
                </div>

                <div className="space-y-3 p-4">
                  <div className="space-y-1">
                    <h3 className="break-words text-base font-semibold text-foreground">
                      {selectedStop.item.title}
                    </h3>
                    {selectedStop.item.locationName ||
                    selectedStop.item.address ||
                    selectedStop.item.localAddress ? (
                      <p className="flex items-start gap-1.5 break-words text-xs text-muted-foreground">
                        <MapPin
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {selectedStop.item.locationName ||
                            selectedStop.item.address ||
                            selectedStop.item.localAddress}
                        </span>
                      </p>
                    ) : null}
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      座標：{formatCoordinates(selectedStop.lat, selectedStop.lng)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedStopMapsHref ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8 bg-card px-3 text-xs"
                      >
                        <a
                          href={selectedStopMapsHref}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Google Maps 導航</span>
                        </a>
                      </Button>
                    ) : null}

                    {selectedStopHasAddressCard ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setAddressDialogItem(selectedStop.item)}
                        className="h-8 bg-card px-3 text-xs"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>出示當地地址</span>
                      </Button>
                    ) : null}

                    {canEdit ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEditItem(selectedStop.item)}
                        className="h-8 bg-card px-3 text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>編輯／調整座標</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            ) : (
              <Card className="border-dashed border-border bg-card p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  此檢視範圍尚無已定位的行程項目
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {canEdit
                    ? "可調整上方天數圖層開關、於右側「未設定座標項目」補充座標，或新增常駐地標。"
                    : "目前尚未設定任何地點座標，請待擁有者或編輯者補充地點座標。"}
                </p>
              </Card>
            )}
          </div>

          {/* Right Column: Persistent Pins, Sequential Stops & Unpinned Items */}
          <aside className="min-w-0 space-y-4">
            {pins.length > 0 ? (
              <Card
                data-testid="trip-pins-card"
                className="overflow-hidden border-border bg-card"
              >
                <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
                  <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
                    PINS · {pins.length}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    常駐參考點
                  </span>
                </div>
                <div className="divide-y divide-border bg-surface">
                  {pins.map((pin) => {
                    const meta =
                      TRIP_PIN_CATEGORY_META[pin.category] ??
                      TRIP_PIN_CATEGORY_META.other;
                    return (
                      <div
                        key={pin.id}
                        className="flex items-start justify-between gap-2 px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              style={{
                                color: meta.cssVar,
                                borderColor: meta.cssVar,
                                backgroundColor: `color-mix(in srgb, ${meta.cssVar} 14%, transparent)`,
                              }}
                              className="inline-flex rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                            >
                              {meta.label}
                            </span>
                            <span className="truncate text-xs font-semibold text-foreground">
                              {pin.label}
                            </span>
                          </div>
                          {pin.note ? (
                            <p className="break-words text-[11px] text-muted-foreground">
                              {pin.note}
                            </p>
                          ) : null}
                        </div>

                        {canEdit ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`刪除常駐地標 ${pin.label}`}
                            disabled={deletingPinId === pin.id}
                            onClick={() => handleDeletePin(pin.id)}
                            className="h-7 w-7 shrink-0 text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </Card>
            ) : null}

            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
                <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
                  STOPS · {summary.totalPinnedCount}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  依當日行程順序連線
                </span>
              </div>

              {summary.totalPinnedCount === 0 ? (
                <div className="bg-surface px-4 py-5 text-center text-xs text-muted-foreground">
                  尚無已標記座標的站點。
                </div>
              ) : (
                <div className="divide-y divide-border bg-surface">
                  {summary.visibleRoutes.map((route) => {
                    if (route.pinnedStops.length === 0) {
                      return null;
                    }
                    return (
                      <div key={route.day.id} className="space-y-2 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                            <span
                              className="h-2.5 w-2.5 rounded-sm"
                              style={{ backgroundColor: route.color }}
                              aria-hidden="true"
                            />
                            <span>
                              DAY {String(route.day.dayNumber).padStart(2, "0")}
                            </span>
                            {route.day.title ? (
                              <span className="truncate font-sans font-medium text-muted-foreground">
                                · {route.day.title}
                              </span>
                            ) : null}
                          </div>
                          {route.pinnedStops.length >= 2 ? (
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              約 {formatDistanceKm(route.totalDistanceKm)}
                            </span>
                          ) : null}
                        </div>

                        <div className="space-y-1.5">
                          {route.pinnedStops.map((stop) => {
                            const isSelected = selectedStop?.item.id === stop.item.id;
                            return (
                              <div key={stop.item.id} className="space-y-1">
                                {stop.distanceFromPrevKm !== null ? (
                                  <div className="pl-3 font-mono text-[11px] text-muted-foreground tabular-nums">
                                    ↓ 直線約 {formatDistanceKm(stop.distanceFromPrevKm)}
                                  </div>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setSelectedItemId(stop.item.id)}
                                  className={cn(
                                    "flex w-full items-start gap-2.5 rounded-sm border px-2.5 py-2 text-left transition-colors",
                                    isSelected
                                      ? "border-foreground bg-card"
                                      : "border-border bg-surface hover:bg-card/60",
                                  )}
                                >
                                  <span
                                    className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-sm px-1 font-mono text-[11px] font-bold text-white tabular-nums"
                                    style={{ backgroundColor: route.color }}
                                  >
                                    {stop.stopNumber}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold text-foreground">
                                      {stop.item.title}
                                    </p>
                                    <p className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                                      {stop.item.startTime || "彈性"}
                                      {stop.item.locationName
                                        ? ` · ${stop.item.locationName}`
                                        : ""}
                                    </p>
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {summary.totalUnpinnedCount > 0 ? (
              <Card className="overflow-hidden border-border bg-card">
                <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-4 py-2.5">
                  <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
                    UNPINNED · {summary.totalUnpinnedCount}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    尚未設定座標
                  </span>
                </div>

                <div className="divide-y divide-border bg-surface">
                  {summary.visibleRoutes.flatMap((route) =>
                    route.unpinnedItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-foreground">
                            {item.title}
                          </p>
                          <p className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                            DAY {String(route.day.dayNumber).padStart(2, "0")}
                            {item.startTime ? ` · ${item.startTime}` : ""}
                          </p>
                        </div>

                        {canEdit ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onEditItem(item)}
                            className="h-7 shrink-0 bg-card px-2 text-xs"
                          >
                            <Navigation className="h-3 w-3" aria-hidden="true" />
                            <span>設定座標</span>
                          </Button>
                        ) : null}
                      </div>
                    )),
                  )}
                </div>
              </Card>
            ) : null}
          </aside>
        </div>
      </div>

      {addressDialogItem ? (
        <LocalAddressDialog
          open={Boolean(addressDialogItem)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setAddressDialogItem(null);
            }
          }}
          title={addressDialogItem.title}
          destination={trip.destination}
          localName={addressDialogItem.localName}
          localAddress={addressDialogItem.localAddress}
          localPhone={addressDialogItem.localPhone}
          address={addressDialogItem.address}
          locationName={addressDialogItem.locationName}
          lat={addressDialogItem.lat}
          lng={addressDialogItem.lng}
        />
      ) : null}

      <TripPinDialog
        open={pinDialogOpen}
        onOpenChange={setPinDialogOpen}
        tripId={trip.id}
        defaultCenter={initialCenter}
        onCreated={(pin) => {
          onPinCreated?.(pin);
        }}
      />
    </>
  );
}
