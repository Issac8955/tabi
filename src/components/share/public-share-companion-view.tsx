"use client";

import { useState } from "react";
import { Clock, ExternalLink, MapPin, Maximize2, Ticket } from "lucide-react";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { PublicShareEmergencyTickets } from "@/components/share/public-share-emergency-tickets";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { buildGoogleMapsUrl } from "@/lib/maps";
import type { PublicSharedTripData } from "@/services/public-share";

interface PublicShareCompanionViewProps {
  data: PublicSharedTripData;
}

export function PublicShareCompanionView({
  data,
}: PublicShareCompanionViewProps) {
  const [activeCardItem, setActiveCardItem] = useState<
    PublicSharedTripData["items"][number] | null
  >(null);

  const { trip, days, items, sharedTickets, shareConfig } = data;

  const mainItemsByDay = new Map<number, PublicSharedTripData["items"]>();
  for (const day of days) {
    mainItemsByDay.set(day.dayNumber, []);
  }
  for (const item of items) {
    if (item.isPlanB) continue;
    const list = mainItemsByDay.get(item.dayNumber) ?? [];
    list.push(item);
    mainItemsByDay.set(item.dayNumber, list);
  }

  return (
    <div data-testid="companion-share-view" className="space-y-6">
      <div className="rounded-md border border-border bg-card px-4 py-3 text-sm leading-relaxed text-foreground">
        <p className="font-semibold">同行者精簡大字模式</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          高對比單欄排程：專注顯示每日集合時間與當地問路／的士卡；點擊任一地點的「問路／的士全屏卡」即可以高對比白底出示給當地司機或店員。
        </p>
      </div>

      {shareConfig.showSharedTickets && sharedTickets.length > 0 ? (
        <PublicShareEmergencyTickets
          destination={trip.destination}
          emergencyInfo={trip.emergencyInfo}
          quickLinks={trip.quickLinks}
          sharedTickets={sharedTickets}
        />
      ) : null}

      {days.length > 1 ? (
        <nav aria-label="快速跳轉天數" className="flex flex-wrap gap-2">
          {days.map((day) => (
            <a
              key={day.dayNumber}
              href={`#companion-day-${day.dayNumber}`}
              className="rounded-sm border border-border bg-surface px-3 py-1.5 font-mono text-sm font-semibold text-foreground tabular-nums hover:border-foreground"
            >
              DAY {String(day.dayNumber).padStart(2, "0")}
            </a>
          ))}
        </nav>
      ) : null}

      <div className="space-y-6">
        {days.map((day) => {
          const dayItems = mainItemsByDay.get(day.dayNumber) ?? [];
          return (
            <section
              key={day.dayNumber}
              id={`companion-day-${day.dayNumber}`}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/50 px-4 py-3">
                <div className="space-y-0.5">
                  <span className="font-mono text-sm font-bold tracking-wider text-foreground tabular-nums">
                    DAY {String(day.dayNumber).padStart(2, "0")}
                  </span>
                  {day.title ? (
                    <h2 className="text-lg font-bold text-foreground">
                      {day.title}
                    </h2>
                  ) : null}
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {dayItems.length} 個站點
                </span>
              </div>

              {dayItems.length === 0 ? (
                <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
                  此日暫無已排程地點。
                </div>
              ) : (
                <div className="space-y-3">
                  {dayItems.map((item, idx) => {
                    const mapsHref = buildGoogleMapsUrl({
                      mapUrl: item.mapUrl,
                      localAddress: item.localAddress,
                      address: item.address,
                      locationName: item.locationName,
                      lat: item.lat,
                      lng: item.lng,
                    });
                    const displayAddr =
                      item.localAddress?.trim() ||
                      item.address?.trim() ||
                      item.locationName?.trim() ||
                      null;

                    return (
                      <Card
                        key={`${day.dayNumber}-${item.sortOrder}-${idx}`}
                        className="overflow-hidden border-border bg-surface"
                      >
                        <div className="space-y-3 p-4 sm:p-5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-base font-bold text-foreground tabular-nums">
                              <Clock className="h-4 w-4" aria-hidden="true" />
                              <span>
                                {item.startTime || "彈性"}
                                {item.endTime ? ` – ${item.endTime}` : ""}
                              </span>
                            </div>
                          </div>

                          <h3 className="break-words text-xl font-bold leading-snug text-foreground">
                            {item.title}
                          </h3>

                          {displayAddr ? (
                            <p className="flex items-start gap-2 break-words text-base text-muted-foreground">
                              <MapPin
                                className="mt-1 h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{displayAddr}</span>
                            </p>
                          ) : null}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setActiveCardItem(item)}
                              className="h-10 gap-1.5 px-4 text-sm font-semibold"
                            >
                              <Maximize2 className="h-4 w-4" aria-hidden="true" />
                              <span>問路／的士全屏卡</span>
                            </Button>

                            {mapsHref ? (
                              <Button
                                asChild
                                variant="outline"
                                size="sm"
                                className="h-10 bg-card px-4 text-sm"
                              >
                                <a
                                  href={mapsHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <ExternalLink
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                  <span>開啟地圖導航</span>
                                </a>
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {!shareConfig.showSharedTickets ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>此同行者分享模式預設隱藏所有團隊與個人票證憑證。</span>
        </div>
      ) : null}

      <LocalAddressDialog
        open={Boolean(activeCardItem)}
        onOpenChange={(next) => {
          if (!next) {
            setActiveCardItem(null);
          }
        }}
        title={activeCardItem?.title ?? ""}
        destination={trip.destination}
        localName={activeCardItem?.localName ?? null}
        localAddress={activeCardItem?.localAddress ?? null}
        localPhone={activeCardItem?.localPhone ?? null}
        address={activeCardItem?.address ?? null}
        locationName={activeCardItem?.locationName ?? null}
        lat={activeCardItem?.lat ?? null}
        lng={activeCardItem?.lng ?? null}
      />
    </div>
  );
}
