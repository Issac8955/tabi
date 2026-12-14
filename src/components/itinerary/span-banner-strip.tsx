"use client";

import { useState } from "react";
import {
  BedDouble,
  ExternalLink,
  Maximize2,
  Pencil,
  Plane,
  Trash2,
} from "lucide-react";
import type { BookingStatus } from "@/db/schema";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { Button } from "@/components/ui/button";
import type { ItineraryCategory } from "@/lib/constants";
import type { SpanBannerEntry, SpanBannerSourceItem } from "@/lib/itinerary-ops";
import { buildGoogleMapsUrl } from "@/lib/maps";
import { cn } from "@/lib/utils";

export interface SpanBannerDisplayItem extends SpanBannerSourceItem {
  title: string;
  bookingStatus: BookingStatus;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  address: string | null;
  localName: string | null;
  localAddress: string | null;
  localPhone: string | null;
  mapUrl: string | null;
  lat: number | null;
  lng: number | null;
}

interface SpanBannerStripProps<T extends SpanBannerDisplayItem> {
  banners: Array<SpanBannerEntry<T>>;
  destination: string;
  canEdit?: boolean;
  isBusy?: boolean;
  onEdit?: (item: T) => void;
  onDelete?: (item: T) => void;
}

function BannerIcon({ category }: { category: ItineraryCategory }) {
  if (category === "flight" || category === "transit") {
    return <Plane className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <BedDouble className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function SpanBannerStrip<T extends SpanBannerDisplayItem>({
  banners,
  destination,
  canEdit = false,
  isBusy = false,
  onEdit,
  onDelete,
}: SpanBannerStripProps<T>) {
  const [activeLocalsItem, setActiveLocalsItem] = useState<T | null>(null);

  if (banners.length === 0) {
    return null;
  }

  return (
    <>
      <div className="space-y-1.5" data-testid="span-banners-strip">
        {banners.map((entry) => {
          const { item, positionLabel, startDayNumber, endDayNumber } = entry;
          const mapsHref = buildGoogleMapsUrl({
            mapUrl: item.mapUrl,
            localAddress: item.localAddress,
            address: item.address,
            locationName: item.locationName,
            lat: item.lat,
            lng: item.lng,
          });
          const subtitle =
            item.localName?.trim() ||
            item.locationName?.trim() ||
            item.localAddress?.trim() ||
            item.address?.trim() ||
            null;

          return (
            <div
              key={`${item.id}-${entry.position}`}
              id={entry.position === "start" ? `item-${item.id}` : undefined}
              data-testid="span-banner-item"
              className="scroll-mt-48 flex flex-col gap-2 rounded-md border border-border bg-card px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground tabular-nums">
                    <BannerIcon category={item.category} />
                    <span>{positionLabel}</span>
                    <span className="text-muted-foreground">
                      · D{String(startDayNumber).padStart(2, "0")}→D
                      {String(endDayNumber).padStart(2, "0")}
                    </span>
                  </span>
                  <CategoryStamp category={item.category} />
                  <BookingStatusStamp status={item.bookingStatus} />
                </div>

                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <p
                    className={cn(
                      "break-words text-sm font-semibold text-foreground",
                      item.bookingStatus === "cancelled" &&
                        "line-through text-muted-foreground",
                    )}
                  >
                    {item.title}
                  </p>
                  {subtitle && subtitle !== item.title ? (
                    <span className="truncate text-xs text-muted-foreground">
                      {subtitle}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {mapsHref ? (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-7 bg-surface px-2 text-xs"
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
                  onClick={() => setActiveLocalsItem(item)}
                  className="h-7 bg-surface px-2 text-xs"
                >
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  <span>出示當地地址</span>
                </Button>

                {canEdit && onEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onEdit(item)}
                    className="h-7 px-2 text-xs text-muted-foreground"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>編輯</span>
                  </Button>
                ) : null}

                {canEdit && onDelete ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onDelete(item)}
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>刪除</span>
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <LocalAddressDialog
        open={Boolean(activeLocalsItem)}
        onOpenChange={(open) => {
          if (!open) {
            setActiveLocalsItem(null);
          }
        }}
        title={activeLocalsItem?.title ?? ""}
        destination={destination}
        localName={activeLocalsItem?.localName ?? null}
        localAddress={activeLocalsItem?.localAddress ?? null}
        localPhone={activeLocalsItem?.localPhone ?? null}
        address={activeLocalsItem?.address ?? null}
        locationName={activeLocalsItem?.locationName ?? null}
        lat={activeLocalsItem?.lat ?? null}
        lng={activeLocalsItem?.lng ?? null}
      />
    </>
  );
}
