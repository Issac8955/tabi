"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { List, Map as MapIcon, Pin, Route } from "lucide-react";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TRIP_PIN_CATEGORY_META } from "@/lib/constants";
import {
  buildPublicDayRoutes,
  filterRouteViewByDayIds,
  formatDistanceKm,
  getInitialCenterForTrip,
  type PublicMapRouteItem,
} from "@/lib/route-map";
import { cn } from "@/lib/utils";
import type {
  PublicSharedDay,
  PublicSharedItem,
  PublicSharedPin,
} from "@/services/public-share";

const DynamicPublicLeafletCanvas = dynamic(
  () =>
    import("@/components/itinerary/leaflet-route-canvas").then(
      (mod) => mod.LeafletRouteCanvas<PublicMapRouteItem>,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[340px] w-full items-center justify-center rounded-md border border-border bg-card font-mono text-xs text-muted-foreground sm:h-[420px]">
        正在載入 OpenStreetMap 路線圖磚…
      </div>
    ),
  },
);

interface PublicShareViewContainerProps {
  trip: {
    destination: string;
    timezone: string;
    centerLat: number | null;
    centerLng: number | null;
  };
  days: PublicSharedDay[];
  items: PublicSharedItem[];
  pins: PublicSharedPin[];
  listContent: React.ReactNode;
}

export function PublicShareViewContainer({
  trip,
  days,
  items,
  pins,
  listContent,
}: PublicShareViewContainerProps) {
  const [view, setView] = useState<"list" | "map">("list");
  const [visibleDayIds, setVisibleDayIds] = useState<Set<string>>(
    () => new Set(days.map((d) => `share-day-${d.dayNumber}`)),
  );
  const [showPins, setShowPins] = useState(true);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [addressTarget, setAddressTarget] = useState<PublicMapRouteItem | null>(
    null,
  );

  const dayRoutes = useMemo(
    () => buildPublicDayRoutes(days, items),
    [days, items],
  );
  const summary = useMemo(
    () => filterRouteViewByDayIds(dayRoutes, visibleDayIds),
    [dayRoutes, visibleDayIds],
  );

  const totalPinnedCount = useMemo(
    () => dayRoutes.reduce((acc, route) => acc + route.pinnedStops.length, 0),
    [dayRoutes],
  );

  const initialCenter = useMemo(() => getInitialCenterForTrip(trip), [trip]);
  const isAllDays = days.length > 0 && visibleDayIds.size === days.length;

  function handleSelectAllDays() {
    setVisibleDayIds(new Set(days.map((d) => `share-day-${d.dayNumber}`)));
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-md border border-border bg-card p-0.5">
          <Button
            type="button"
            size="sm"
            variant={view === "list" ? "default" : "ghost"}
            onClick={() => setView("list")}
            className="h-7 gap-1.5 px-2.5 text-xs"
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>行程列表</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view === "map" ? "default" : "ghost"}
            onClick={() => setView("map")}
            className="h-7 gap-1.5 px-2.5 text-xs tabular-nums"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>分日路線地圖（{totalPinnedCount} 站）</span>
          </Button>
        </div>
      </div>

      {view === "list" ? (
        listContent
      ) : (
        <div className="space-y-4">
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Route className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                  PUBLIC ROUTE MAP · READ ONLY
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                已定位 {summary.totalPinnedCount} 站 · 約{" "}
                {formatDistanceKm(summary.totalDistanceKm)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={isAllDays ? "default" : "outline"}
                  onClick={handleSelectAllDays}
                  className={cn(
                    "h-7 px-2.5 font-mono text-xs tabular-nums",
                    !isAllDays && "bg-card",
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
                      <span>
                        DAY {String(route.day.dayNumber).padStart(2, "0")}
                      </span>
                    </Button>
                  );
                })}
              </div>

              {pins.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant={showPins ? "secondary" : "outline"}
                  onClick={() => setShowPins((prev) => !prev)}
                  className="h-7 gap-1.5 px-2.5 font-mono text-xs tabular-nums"
                >
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  <span>常駐地標（{pins.length}）</span>
                </Button>
              ) : null}
            </div>
          </Card>

          <DynamicPublicLeafletCanvas
            routes={summary.visibleRoutes}
            boundsPoints={summary.boundsPoints}
            initialCenter={initialCenter}
            isAllDays={visibleDayIds.size > 1}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
            onOpenLocalAddress={(item) => setAddressTarget(item)}
            pins={pins}
            showPins={showPins}
            canEditPins={false}
          />

          {pins.length > 0 ? (
            <Card className="overflow-hidden border-border bg-card">
              <div className="border-b border-border bg-secondary/45 px-4 py-2 font-mono text-xs font-semibold text-foreground uppercase">
                常駐參考地標（{pins.length}）
              </div>
              <div className="divide-y divide-border bg-surface">
                {pins.map((pin) => {
                  const meta =
                    TRIP_PIN_CATEGORY_META[pin.category] ??
                    TRIP_PIN_CATEGORY_META.other;
                  return (
                    <div
                      key={pin.id}
                      className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs"
                    >
                      <span
                        style={{
                          color: meta.cssVar,
                          borderColor: meta.cssVar,
                        }}
                        className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                      >
                        {meta.label}
                      </span>
                      <span className="font-semibold text-foreground">
                        {pin.label}
                      </span>
                      {pin.note ? (
                        <span className="text-muted-foreground">
                          · {pin.note}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}
        </div>
      )}

      <LocalAddressDialog
        open={Boolean(addressTarget)}
        onOpenChange={(open) => {
          if (!open) setAddressTarget(null);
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
    </div>
  );
}
