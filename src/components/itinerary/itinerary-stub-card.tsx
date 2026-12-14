"use client";

import { useState } from "react";
import type { DraggableAttributes } from "@dnd-kit/core";
import type { SyntheticListenerMap } from "@dnd-kit/core/dist/hooks/utilities";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  BookmarkPlus,
  CalendarPlus,
  ExternalLink,
  GripVertical,
  Lock,
  Maximize2,
  MapPin,
  MessageSquare,
  Pencil,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { TransitMetaStrip } from "@/components/itinerary/transit-meta-strip";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addDaysToIsoDate } from "@/lib/date";
import { buildGoogleMapsUrl, isValidCoordinates } from "@/lib/maps";
import { cn } from "@/lib/utils";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

interface ItineraryStubCardProps {
  item: ItineraryItemWithVotes;
  destination: string;
  tripStartDate: string;
  days: TripDayRecord[];
  canEdit: boolean;
  canDrag?: boolean;
  isOffline?: boolean;
  isDragging?: boolean;
  dragHandleAttributes?: DraggableAttributes;
  dragHandleListeners?: SyntheticListenerMap;
  isFirst: boolean;
  isLast: boolean;
  isBusy: boolean;
  hasTimeOverlap?: boolean;
  isHighlighted?: boolean;
  commentCount?: number;
  onEdit: (item: ItineraryItemWithVotes) => void;
  onDelete: (item: ItineraryItemWithVotes) => void;
  onReorder: (itemId: string, direction: "up" | "down") => void;
  onMoveToWishlist: (item: ItineraryItemWithVotes) => void;
  onDemoteToPlanB?: (item: ItineraryItemWithVotes) => void;
  onScheduleToDay: (item: ItineraryItemWithVotes, tripDayId: string) => void;
  onToggleVote: (itemId: string) => void;
  onOpenComments?: (item: ItineraryItemWithVotes) => void;
}

export function ItineraryStubCard({
  item,
  destination,
  tripStartDate,
  days,
  canEdit,
  canDrag = false,
  isOffline = false,
  isDragging = false,
  dragHandleAttributes,
  dragHandleListeners,
  isFirst,
  isLast,
  isBusy,
  hasTimeOverlap = false,
  isHighlighted = false,
  commentCount = 0,
  onEdit,
  onDelete,
  onReorder,
  onMoveToWishlist,
  onDemoteToPlanB,
  onScheduleToDay,
  onToggleVote,
  onOpenComments,
}: ItineraryStubCardProps) {
  const [showLocalAddress, setShowLocalAddress] = useState(false);

  const mapsHref = buildGoogleMapsUrl({
    mapUrl: item.mapUrl,
    localAddress: item.localAddress,
    address: item.address,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
  });

  const hasPinnedCoords = isValidCoordinates(item.lat, item.lng);

  const displayLocation =
    item.localName?.trim() ||
    item.locationName?.trim() ||
    item.address?.trim() ||
    item.localAddress?.trim() ||
    null;

  return (
    <>
      <article
        id={`item-${item.id}`}
        data-testid="itinerary-stub-card"
        className={cn(
          "scroll-mt-48 flex overflow-hidden rounded-md border border-border bg-surface transition-colors",
          isDragging && "border-dashed border-foreground/60 opacity-50",
          isHighlighted && "border-foreground bg-card ring-1 ring-foreground/30",
        )}
      >
        {/* Left Fixed Monospace Time Column + Drag Handle */}
        <div className="flex w-[68px] shrink-0 flex-col items-center justify-between gap-2 bg-card px-1.5 py-3 text-center sm:w-20 sm:px-2.5">
          <div>
            <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
              {item.startTime || "彈性"}
            </span>
            {item.endTime ? (
              <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground tabular-nums">
                {item.endTime}
              </span>
            ) : null}
            {hasTimeOverlap ? (
              <span
                style={{
                  color: "var(--stamp-attraction)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
                }}
                className="mt-1 inline-block rounded-sm border px-1 py-0.5 font-mono text-[9px] font-semibold"
              >
                時段重疊
              </span>
            ) : null}
          </div>

          {canEdit && canDrag ? (
            <button
              type="button"
              data-testid="itinerary-drag-handle"
              aria-label={`拖拉調整 ${item.title} 順序`}
              className="inline-flex h-7 w-7 touch-none cursor-grab items-center justify-center rounded-sm border border-transparent text-muted-foreground hover:border-border hover:bg-surface hover:text-foreground active:cursor-grabbing"
              {...dragHandleAttributes}
              {...dragHandleListeners}
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Right Stub Content */}
        <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CategoryStamp category={item.category} />
                <BookingStatusStamp status={item.bookingStatus} />
                {item.isTimeLocked ? (
                  <span
                    style={{
                      color: "var(--stamp-transit)",
                      borderColor:
                        "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                      backgroundColor:
                        "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                    }}
                    className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                  >
                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>鎖定</span>
                  </span>
                ) : null}
                {item.arrivedAt ? (
                  <span
                    style={{
                      color: "var(--stamp-lodging)",
                      borderColor:
                        "color-mix(in srgb, var(--stamp-lodging) 50%, transparent)",
                      backgroundColor:
                        "color-mix(in srgb, var(--stamp-lodging) 14%, transparent)",
                    }}
                    className="inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                  >
                    ARRIVED
                  </span>
                ) : null}
                {hasPinnedCoords ? (
                  <span
                    style={{
                      color: "var(--stamp-lodging)",
                      borderColor: "color-mix(in srgb, var(--stamp-lodging) 40%, transparent)",
                      backgroundColor: "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
                    }}
                    className="inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                  >
                    已定位
                  </span>
                ) : null}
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
            </div>

            {canEdit && item.status === "scheduled" ? (
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`上移 ${item.title}`}
                  disabled={isFirst || isBusy}
                  onClick={() => onReorder(item.id, "up")}
                  className="h-7 w-7 bg-card"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`下移 ${item.title}`}
                  disabled={isLast || isBusy}
                  onClick={() => onReorder(item.id, "down")}
                  className="h-7 w-7 bg-card"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </div>

          {item.transitMeta ? (
            <TransitMetaStrip transitMeta={item.transitMeta} />
          ) : null}

          {item.notes ? (
            <p className="break-words rounded-sm border border-border/70 bg-card px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
              {item.notes}
            </p>
          ) : null}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {item.status === "wishlist" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={item.hasVoted}
                aria-label={`為 ${item.title} 投票（目前 ${item.voteCount} 票）`}
                disabled={isBusy || isOffline}
                onClick={() => onToggleVote(item.id)}
                style={
                  item.hasVoted
                    ? {
                        color: "var(--stamp-flight)",
                        borderColor: "var(--stamp-flight)",
                        backgroundColor:
                          "color-mix(in srgb, var(--stamp-flight) 12%, transparent)",
                      }
                    : undefined
                }
                className={cn(
                  "h-7 gap-1.5 px-2.5 font-mono text-xs tabular-nums",
                  !item.hasVoted && "bg-card text-foreground",
                )}
              >
                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                <span>{item.voteCount}</span>
              </Button>
            ) : null}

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

            {onOpenComments ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`item-comments-btn-${item.id}`}
                onClick={() => onOpenComments(item)}
                className="h-7 gap-1 bg-card px-2.5 font-mono text-xs tabular-nums"
              >
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                <span>
                  留言{commentCount > 0 ? ` · ${commentCount}` : ""}
                </span>
              </Button>
            ) : null}

            {canEdit ? (
              <>
                {item.status === "scheduled" ? (
                  <>
                    {!item.isPlanB && !item.spanEndDayId && onDemoteToPlanB ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => onDemoteToPlanB(item)}
                        className="h-7 px-2 text-xs text-muted-foreground"
                      >
                        <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
                        <span>移入 Plan B</span>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => onMoveToWishlist(item)}
                      className="h-7 px-2 text-xs text-muted-foreground"
                    >
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                      <span>移至靈感</span>
                    </Button>
                  </>
                ) : days.length > 0 ? (
                  <Select
                    disabled={isBusy}
                    onValueChange={(dayId) => onScheduleToDay(item, dayId)}
                  >
                    <SelectTrigger className="h-7 w-auto gap-1.5 bg-card px-2.5 text-xs">
                      <CalendarPlus className="h-3 w-3" aria-hidden="true" />
                      <SelectValue placeholder="排入天數" />
                    </SelectTrigger>
                    <SelectContent>
                      {days.map((day) => (
                        <SelectItem key={day.id} value={day.id}>
                          DAY {String(day.dayNumber).padStart(2, "0")}（
                          {addDaysToIsoDate(tripStartDate, day.dayNumber - 1)}）
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}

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
              </>
            ) : null}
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
