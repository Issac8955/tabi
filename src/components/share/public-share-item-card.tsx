"use client";

import { useState } from "react";
import { ExternalLink, MapPin, Maximize2 } from "lucide-react";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { TransitMetaStrip } from "@/components/itinerary/transit-meta-strip";
import { Button } from "@/components/ui/button";
import { buildGoogleMapsUrl } from "@/lib/maps";
import { cn } from "@/lib/utils";
import type { PublicSharedItem } from "@/services/public-share";

interface PublicShareItemCardProps {
  item: PublicSharedItem;
  destination: string;
}

export function PublicShareItemCard({
  item,
  destination,
}: PublicShareItemCardProps) {
  const [showLocalAddress, setShowLocalAddress] = useState(false);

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
    <>
      <article className="flex overflow-hidden rounded-md border border-border bg-surface">
        {/* Left Fixed Monospace Time Column */}
        <div className="flex w-[68px] shrink-0 flex-col items-center justify-center bg-card px-1.5 py-3 text-center sm:w-20 sm:px-2.5">
          <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
            {item.startTime || "彈性"}
          </span>
          {item.endTime ? (
            <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground tabular-nums">
              {item.endTime}
            </span>
          ) : null}
        </div>

        {/* Right Stub Content */}
        <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3 sm:p-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryStamp category={item.category} />
              <BookingStatusStamp status={item.bookingStatus} />
              <h3
                className={cn(
                  "break-words text-sm font-semibold text-foreground sm:text-base",
                  item.bookingStatus === "cancelled" &&
                    "line-through text-muted-foreground",
                )}
              >
                {item.title}
              </h3>
            </div>

            {displayLocation ? (
              <p className="flex items-start gap-1.5 break-words text-xs text-muted-foreground">
                <MapPin
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{displayLocation}</span>
              </p>
            ) : null}

            {item.localAddress && item.localAddress !== displayLocation ? (
              <p className="break-words font-mono text-[11px] text-muted-foreground">
                當地：{item.localAddress}
              </p>
            ) : null}

            {item.transitMeta ? (
              <TransitMetaStrip transitMeta={item.transitMeta} />
            ) : null}
          </div>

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
              onClick={() => setShowLocalAddress(true)}
              className="h-7 bg-card px-2.5 text-xs"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>出示當地地址</span>
            </Button>
          </div>
        </div>
      </article>

      <LocalAddressDialog
        open={showLocalAddress}
        onOpenChange={setShowLocalAddress}
        title={item.title}
        destination={destination}
        localName={item.localName}
        localAddress={item.localAddress}
        localPhone={item.localPhone}
        address={item.address}
        locationName={item.locationName}
        lat={item.lat}
        lng={item.lng}
      />
    </>
  );
}
