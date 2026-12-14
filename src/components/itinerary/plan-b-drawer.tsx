"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  Maximize2,
  Navigation,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { BookingStatus } from "@/db/schema";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ItineraryCategory } from "@/lib/constants";
import { buildSmartNavigationLinks } from "@/lib/navigation-routing";
import {
  formatDistanceKm,
  sortItemsByDistanceFromCoords,
} from "@/lib/route-map";
import { cn } from "@/lib/utils";

export interface PlanBDisplayItem {
  id?: string;
  category: ItineraryCategory;
  bookingStatus: BookingStatus;
  title: string;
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
  notes?: string | null;
}

export interface MainSwapCandidate {
  id: string;
  title: string;
  startTime: string | null;
  category: ItineraryCategory;
}

interface PlanBDrawerProps<T extends PlanBDisplayItem> {
  dayNumber: number;
  destination: string;
  planBItems: T[];
  mainSwapCandidates?: MainSwapCandidate[];
  canEdit?: boolean;
  busyItemId?: string | null;
  defaultOpen?: boolean;
  expandTrigger?: number;
  userCoords?: { lat: number; lng: number } | null;
  onAddPlanB?: () => void;
  onPromote?: (item: T) => void;
  onSwapWithMain?: (planBItem: T, mainItemId: string) => Promise<void> | void;
  onEdit?: (item: T) => void;
  onDelete?: (item: T) => void;
}

export function PlanBDrawer<T extends PlanBDisplayItem>({
  dayNumber,
  destination,
  planBItems,
  mainSwapCandidates = [],
  canEdit = false,
  busyItemId = null,
  defaultOpen = false,
  expandTrigger = 0,
  userCoords = null,
  onAddPlanB,
  onPromote,
  onSwapWithMain,
  onEdit,
  onDelete,
}: PlanBDrawerProps<T>) {
  const [expanded, setExpanded] = useState(defaultOpen || planBItems.length > 0);
  const [sortByNearest, setSortByNearest] = useState(false);
  const prevCountRef = useRef(planBItems.length);

  const displayedEntries = useMemo(() => {
    if (sortByNearest && userCoords) {
      return sortItemsByDistanceFromCoords(planBItems, userCoords);
    }
    return sortItemsByDistanceFromCoords(planBItems, null);
  }, [planBItems, sortByNearest, userCoords]);
  const [localsTarget, setLocalsTarget] = useState<T | null>(null);
  const [swapTargetPlanB, setSwapTargetPlanB] = useState<T | null>(null);
  const [isSwapping, setIsSwapping] = useState(false);

  useEffect(() => {
    // Auto-expand drawer whenever a new Plan B item is added or demoted
    if (planBItems.length > prevCountRef.current) {
      setExpanded(true);
    }
    prevCountRef.current = planBItems.length;
  }, [planBItems.length]);

  useEffect(() => {
    if (expandTrigger > 0) {
      setExpanded(true);
    }
  }, [expandTrigger]);

  if (!canEdit && planBItems.length === 0) {
    return null;
  }

  async function handleSelectMainToSwap(mainItemId: string) {
    if (!swapTargetPlanB || !onSwapWithMain) {
      return;
    }
    setIsSwapping(true);
    try {
      await onSwapWithMain(swapTargetPlanB, mainItemId);
      setSwapTargetPlanB(null);
    } finally {
      setIsSwapping(false);
    }
  }

  return (
    <>
      <div
        data-testid={`plan-b-drawer-day-${dayNumber}`}
        className="overflow-hidden rounded-md border border-dashed border-border bg-card/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-left font-mono text-xs font-semibold text-foreground hover:text-foreground/80"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>當日 Plan B 備案（{planBItems.length}）</span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            {userCoords && planBItems.length > 0 ? (
              <Button
                type="button"
                variant={sortByNearest ? "default" : "outline"}
                size="sm"
                data-testid="planb-sort-nearest-btn"
                onClick={() => setSortByNearest((prev) => !prev)}
                className={cn(
                  "h-7 gap-1 px-2 text-[11px]",
                  !sortByNearest && "bg-surface",
                )}
              >
                <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                <span>{sortByNearest ? "已按距離排序" : "按離我最近排序"}</span>
              </Button>
            ) : null}

            {canEdit && onAddPlanB ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onAddPlanB}
                className="h-6 bg-surface px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>新增備案</span>
              </Button>
            ) : null}
          </div>
        </div>

        {expanded ? (
          <div className="space-y-2 border-t border-dashed border-border bg-card/40 p-3">
            {planBItems.length === 0 ? (
              <p className="py-1 text-center text-xs text-muted-foreground">
                尚無當日雨備或替換備案，可點擊「新增備案」或將主行程降為 Plan B。
              </p>
            ) : (
              displayedEntries.map(({ item, distanceKm }, idx) => {
                const isBusy = Boolean(item.id && busyItemId === item.id);
                const navLinks = buildSmartNavigationLinks({
                  mapUrl: item.mapUrl,
                  localName: item.localName,
                  localAddress: item.localAddress,
                  address: item.address,
                  locationName: item.locationName,
                  lat: item.lat,
                  lng: item.lng,
                });
                const mapsHref = navLinks.primaryUrl;
                const displayLocation =
                  item.localName?.trim() ||
                  item.locationName?.trim() ||
                  item.address?.trim() ||
                  item.localAddress?.trim() ||
                  null;

                return (
                  <article
                    key={item.id ?? `${dayNumber}-planb-${idx}`}
                    id={item.id ? `item-${item.id}` : undefined}
                    data-testid="plan-b-card"
                    className="scroll-mt-48 flex flex-col gap-2.5 rounded-md border border-border bg-surface p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                          PLAN B
                        </span>
                        <CategoryStamp category={item.category} />
                        <BookingStatusStamp status={item.bookingStatus} />
                        {distanceKm !== null ? (
                          <span
                            data-testid="planb-distance-badge"
                            style={{
                              color: "var(--stamp-transit)",
                              borderColor:
                                "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                              backgroundColor:
                                "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                            }}
                            className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                          >
                            <Navigation className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>{formatDistanceKm(distanceKm)}</span>
                          </span>
                        ) : null}
                        {item.startTime ? (
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {item.startTime}
                          </span>
                        ) : null}
                      </div>

                      <h4
                        className={cn(
                          "break-words text-sm font-semibold text-foreground",
                          item.bookingStatus === "cancelled" &&
                            "line-through text-muted-foreground",
                        )}
                      >
                        {item.title}
                      </h4>

                      {displayLocation ? (
                        <p className="flex items-start gap-1.5 break-words text-xs text-muted-foreground">
                          <MapPin
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{displayLocation}</span>
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canEdit && onPromote ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => onPromote(item)}
                          className="h-7 bg-card px-2.5 text-xs"
                        >
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          <span>轉正</span>
                        </Button>
                      ) : null}

                      {canEdit &&
                      onSwapWithMain &&
                      mainSwapCandidates.length > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => setSwapTargetPlanB(item)}
                          className="h-7 bg-card px-2.5 text-xs"
                        >
                          <ArrowLeftRight
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          <span>與主行程互換</span>
                        </Button>
                      ) : null}

                      {mapsHref ? (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 bg-card px-2 text-xs"
                        >
                          <a
                            href={mapsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <ExternalLink
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            <span>導航</span>
                          </a>
                        </Button>
                      ) : null}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setLocalsTarget(item)}
                        className="h-7 bg-card px-2 text-xs"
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
                  </article>
                );
              })
            )}
          </div>
        ) : null}
      </div>

      {/* Atomic Swap Selector Dialog */}
      <Dialog
        open={Boolean(swapTargetPlanB)}
        onOpenChange={(open) => {
          if (!open && !isSwapping) {
            setSwapTargetPlanB(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>與當日主行程原子互換</DialogTitle>
            <DialogDescription>
              選擇要替換的主行程項目。「{swapTargetPlanB?.title}」將排入該位置，原主行程會自動退回
              Plan B 備案池保留，不會被刪除。
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-72 space-y-2 overflow-y-auto py-1">
            {mainSwapCandidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                disabled={isSwapping}
                onClick={() => handleSelectMainToSwap(candidate.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-foreground/50 hover:bg-card disabled:opacity-50"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CategoryStamp category={candidate.category} />
                    {candidate.startTime ? (
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        {candidate.startTime}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {candidate.title}
                  </p>
                </div>
                {isSwapping ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowLeftRight
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </button>
            ))}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSwapping}
              onClick={() => setSwapTargetPlanB(null)}
            >
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LocalAddressDialog
        open={Boolean(localsTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setLocalsTarget(null);
          }
        }}
        title={localsTarget?.title ?? ""}
        destination={destination}
        localName={localsTarget?.localName ?? null}
        localAddress={localsTarget?.localAddress ?? null}
        localPhone={localsTarget?.localPhone ?? null}
        address={localsTarget?.address ?? null}
        locationName={localsTarget?.locationName ?? null}
        lat={localsTarget?.lat ?? null}
        lng={localsTarget?.lng ?? null}
      />
    </>
  );
}
