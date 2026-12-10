"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Maximize2,
  PlaneTakeoff,
} from "lucide-react";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { DayWeatherStrip } from "@/components/itinerary/day-weather-strip";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import { SpanBannerStrip } from "@/components/itinerary/span-banner-strip";
import { TransitMetaStrip } from "@/components/itinerary/transit-meta-strip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { addDaysToIsoDate } from "@/lib/date";
import { buildGoogleMapsUrl } from "@/lib/maps";
import type { TodayViewState } from "@/lib/today-view";
import { cn } from "@/lib/utils";
import type { DayWeatherForecast } from "@/lib/weather";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripRecord } from "@/services/trips";

interface TodayViewPanelProps {
  trip: TripRecord;
  state: TodayViewState;
}

function ReadOnlyStubRow({
  item,
  destination,
  onShowAddress,
}: {
  item: ItineraryItemRecord;
  destination: string;
  onShowAddress: (item: ItineraryItemRecord) => void;
}) {
  const mapsHref = buildGoogleMapsUrl({
    mapUrl: item.mapUrl,
    localAddress: item.localAddress,
    address: item.address,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
  });

  const displayLocation =
    item.localName?.trim() ||
    item.locationName?.trim() ||
    item.address?.trim() ||
    item.localAddress?.trim() ||
    null;

  return (
    <article
      aria-label={`${item.title} (${destination})`}
      className="flex overflow-hidden rounded-md border border-border bg-surface"
    >
      <div className="flex w-[72px] shrink-0 flex-col justify-start bg-card px-2 py-3 text-center sm:w-20 sm:px-3">
        <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
          {item.startTime || "彈性"}
        </span>
        {item.endTime ? (
          <span className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            {item.endTime}
          </span>
        ) : null}
      </div>

      <div className="min-w-0 flex-1 space-y-2 border-l border-dashed border-border p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <CategoryStamp category={item.category} />
          <BookingStatusStamp status={item.bookingStatus} />
          <h3
            className={cn(
              "break-words text-sm font-semibold text-foreground",
              item.bookingStatus === "cancelled" &&
                "line-through text-muted-foreground",
            )}
          >
            {item.title}
          </h3>
        </div>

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
          {mapsHref ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 bg-card px-2.5 text-xs"
            >
              <a href={mapsHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>導航</span>
              </a>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onShowAddress(item)}
            className="h-7 bg-card px-2.5 text-xs"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            <span>出示當地地址</span>
          </Button>
        </div>
      </div>
    </article>
  );
}

export function TodayViewPanel({ trip, state }: TodayViewPanelProps) {
  const isOnline = useOnlineStatus();
  const [addressTarget, setAddressTarget] =
    useState<ItineraryItemRecord | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string>(
    state.phase === "after" ? (state.days[0]?.id ?? "") : "",
  );
  const [weatherByDayId, setWeatherByDayId] = useState<
    Record<string, DayWeatherForecast>
  >({});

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

  const selectedArchiveDay =
    state.phase === "after"
      ? (state.days.find((d) => d.id === selectedDayId) ?? state.days[0] ?? null)
      : null;

  const selectedArchiveItems =
    state.phase === "after" && selectedArchiveDay
      ? (state.itemsByDayId[selectedArchiveDay.id] ?? [])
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
    <>
      {state.phase === "before" ? (
        <div className="space-y-5">
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
              <div className="flex items-center gap-2">
                <PlaneTakeoff className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                  PRE-DEPARTURE COUNTDOWN
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {state.todayDate} · {state.currentTime}
              </span>
            </div>

            <div className="flex flex-col gap-3 bg-surface p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  目的地當地時間（{trip.timezone}）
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
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                DAY 01 PREVIEW · {trip.startDate}
              </h3>
              {state.dayOne?.title ? (
                <span className="text-xs text-muted-foreground">
                  {state.dayOne.title}
                </span>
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

            {state.dayOneItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                Day 1 尚未安排項目，返回行程本即可新增。
              </div>
            ) : (
              <div className="space-y-2">
                {state.dayOneItems.map((item) => (
                  <ReadOnlyStubRow
                    key={item.id}
                    item={item}
                    destination={trip.destination}
                    onShowAddress={setAddressTarget}
                  />
                ))}
              </div>
            )}

            <PlanBDrawer
              dayNumber={1}
              destination={trip.destination}
              planBItems={state.dayOnePlanBItems}
              defaultOpen={false}
            />
          </section>
        </div>
      ) : null}

      {state.phase === "during" ? (
        <div className="space-y-5">
          {/* Pinned NEXT UP Card */}
          <Card className="overflow-hidden border-foreground/30 bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/60 px-5 py-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                  NEXT UP · DAY {String(state.currentDayNumber).padStart(2, "0")}
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {state.todayDate} · {state.currentTime}
              </span>
            </div>

            {state.nextUpItem ? (
              <div className="space-y-4 bg-surface p-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CategoryStamp category={state.nextUpItem.category} />
                    <BookingStatusStamp status={state.nextUpItem.bookingStatus} />
                    {state.nextUpItem.startTime ? (
                      <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                        {state.nextUpItem.startTime}
                        {state.nextUpItem.endTime
                          ? `–${state.nextUpItem.endTime}`
                          : ""}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="break-words text-xl font-bold tracking-tight text-foreground">
                    {state.nextUpItem.title}
                  </h2>
                  {state.nextUpItem.locationName ||
                  state.nextUpItem.address ||
                  state.nextUpItem.localAddress ? (
                    <p className="break-words text-xs text-muted-foreground">
                      {state.nextUpItem.localAddress ||
                        state.nextUpItem.address ||
                        state.nextUpItem.locationName}
                    </p>
                  ) : null}

                  {state.nextUpItem.transitMeta ? (
                    <TransitMetaStrip transitMeta={state.nextUpItem.transitMeta} />
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {(() => {
                    const nextMapHref = buildGoogleMapsUrl({
                      mapUrl: state.nextUpItem.mapUrl,
                      localAddress: state.nextUpItem.localAddress,
                      address: state.nextUpItem.address,
                      locationName: state.nextUpItem.locationName,
                      lat: state.nextUpItem.lat,
                      lng: state.nextUpItem.lng,
                    });
                    return nextMapHref ? (
                      <Button asChild size="sm">
                        <a
                          href={nextMapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>立即導航</span>
                        </a>
                      </Button>
                    ) : null;
                  })()}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAddressTarget(state.nextUpItem)}
                    className="bg-card"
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
              <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                TODAY&apos;S SCHEDULE · DAY{" "}
                {String(state.currentDayNumber).padStart(2, "0")}
              </h3>
              {state.currentDay?.title ? (
                <span className="text-xs font-medium text-foreground">
                  {state.currentDay.title}
                </span>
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

            {state.todayItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                今日尚未安排行程項目。
              </div>
            ) : (
              <div className="space-y-2">
                {state.todayItems.map((item) => (
                  <ReadOnlyStubRow
                    key={item.id}
                    item={item}
                    destination={trip.destination}
                    onShowAddress={setAddressTarget}
                  />
                ))}
              </div>
            )}

            <PlanBDrawer
              dayNumber={state.currentDayNumber}
              destination={trip.destination}
              planBItems={state.todayPlanBItems}
              defaultOpen={false}
            />
          </section>
        </div>
      ) : null}

      {state.phase === "after" ? (
        <div className="space-y-5">
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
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
                        ? "h-7 px-2.5 font-mono text-xs tabular-nums"
                        : "h-7 bg-surface px-2.5 font-mono text-xs tabular-nums"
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
                    <ReadOnlyStubRow
                      key={item.id}
                      item={item}
                      destination={trip.destination}
                      onShowAddress={setAddressTarget}
                    />
                  ))
                )}

                <PlanBDrawer
                  dayNumber={selectedArchiveDay.dayNumber}
                  destination={trip.destination}
                  planBItems={selectedArchivePlanBItems}
                  defaultOpen={false}
                />
              </div>
            ) : null}
          </section>
        </div>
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
    </>
  );
}
