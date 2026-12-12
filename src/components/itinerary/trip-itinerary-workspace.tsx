"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Copy,
  Lightbulb,
  List,
  Map as MapIcon,
  Plus,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteItineraryItemAction,
  demoteToPlanBItemAction,
  moveItineraryItemAction,
  promotePlanBItemAction,
  reorderItineraryItemAction,
  swapWithPlanBItemAction,
  toggleWishlistVoteAction,
  updateItineraryItemAction,
} from "@/actions/itinerary";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { DayHeaderEditor } from "@/components/itinerary/day-header-editor";
import { DayWeatherStrip } from "@/components/itinerary/day-weather-strip";
import {
  DayOpsDialog,
  type DayOpsMode,
} from "@/components/itinerary/day-ops-dialog";
import { DroppableContainer } from "@/components/itinerary/droppable-container";
import { ItineraryItemDialog } from "@/components/itinerary/itinerary-item-dialog";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import { QuickImportDialog } from "@/components/itinerary/quick-import-dialog";
import { SortableStubCard } from "@/components/itinerary/sortable-stub-card";
import { SpanBannerStrip } from "@/components/itinerary/span-banner-strip";
import { TripRouteMapPanel } from "@/components/itinerary/trip-route-map-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { addDaysToIsoDate } from "@/lib/date";
import {
  calculateDayLegDistances,
  detectDayTimeOverlaps,
} from "@/lib/itinerary-analysis";
import { computeSpanBannersByDayId } from "@/lib/itinerary-ops";
import { isValidCoordinates } from "@/lib/maps";
import {
  formatDistanceKm,
  getInitialCenterForTrip,
} from "@/lib/route-map";
import { cn } from "@/lib/utils";
import type { DayWeatherForecast } from "@/lib/weather";
import {
  sortWishlistItems,
  type WishlistSortMode,
} from "@/lib/wishlist-sort";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripPinRecord } from "@/services/pins";
import type { TripDayRecord, TripRecord } from "@/services/trips";

interface TripItineraryWorkspaceProps {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemWithVotes[];
  initialPins?: TripPinRecord[];
  canEdit: boolean;
}

const WISHLIST_CONTAINER_ID = "wishlist";

function getContainerId(item: {
  status: string;
  tripDayId: string | null;
  isPlanB?: boolean;
  spanEndDayId?: string | null;
}): string {
  return item.status === "scheduled" &&
    item.tripDayId &&
    !item.isPlanB &&
    !item.spanEndDayId
    ? item.tripDayId
    : WISHLIST_CONTAINER_ID;
}

export function TripItineraryWorkspace({
  trip,
  days,
  items,
  initialPins = [],
  canEdit,
}: TripItineraryWorkspaceProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const isArchived = Boolean(trip.archivedAt);
  const effectiveCanEdit = canEdit && isOnline && !isArchived;
  const [itemsState, setItemsState] = useState<ItineraryItemWithVotes[]>(items);
  const [pinsState, setPinsState] = useState<TripPinRecord[]>(initialPins);
  const [weatherByDayId, setWeatherByDayId] = useState<
    Record<string, DayWeatherForecast>
  >({});
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [quickImportDay, setQuickImportDay] = useState<TripDayRecord | null>(
    null,
  );
  const [planBExpandTriggers, setPlanBExpandTriggers] = useState<
    Record<string, number>
  >({});
  const [activeView, setActiveView] = useState<"list" | "map">("list");
  const [mobileFilter, setMobileFilter] = useState<
    "all" | "timeline" | "wishlist"
  >("all");
  const [wishlistSort, setWishlistSort] = useState<WishlistSortMode>("manual");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [defaultTripDayId, setDefaultTripDayId] = useState<string | null>(
    days[0]?.id ?? null,
  );
  const [defaultIsPlanB, setDefaultIsPlanB] = useState(false);
  const [editingItem, setEditingItem] = useState<ItineraryItemWithVotes | null>(
    null,
  );
  const [dayOpsState, setDayOpsState] = useState<{
    open: boolean;
    mode: DayOpsMode;
    sourceDay: TripDayRecord | null;
  }>({
    open: false,
    mode: "swap",
    sourceDay: null,
  });
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  useEffect(() => {
    setItemsState(items);
  }, [items]);

  useEffect(() => {
    setPinsState(initialPins);
  }, [initialPins]);

  useEffect(() => {
    if (!isOnline) {
      return;
    }

    const controller = new AbortController();
    setWeatherLoading(true);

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
        // Silent degradation on abort or network failure
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setWeatherLoading(false);
        }
      });

    return () => controller.abort();
  }, [trip.id, trip.centerLat, trip.centerLng, items, isOnline]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const dayIdSet = useMemo(() => new Set(days.map((d) => d.id)), [days]);

  const {
    scheduledByDayId,
    planBByDayId,
    spanBannersByDayId,
    rawWishlistItems,
  } = useMemo(() => {
    const byDay = new Map<string, ItineraryItemWithVotes[]>();
    const planB = new Map<string, ItineraryItemWithVotes[]>();
    const wishlist: ItineraryItemWithVotes[] = [];

    for (const day of days) {
      byDay.set(day.id, []);
      planB.set(day.id, []);
    }

    for (const item of itemsState) {
      if (item.status === "scheduled" && item.tripDayId) {
        if (item.isPlanB) {
          const list = planB.get(item.tripDayId) ?? [];
          list.push(item);
          planB.set(item.tripDayId, list);
        } else if (!item.spanEndDayId) {
          const list = byDay.get(item.tripDayId) ?? [];
          list.push(item);
          byDay.set(item.tripDayId, list);
        }
      } else {
        wishlist.push(item);
      }
    }

    return {
      scheduledByDayId: byDay,
      planBByDayId: planB,
      spanBannersByDayId: computeSpanBannersByDayId(days, itemsState),
      rawWishlistItems: wishlist,
    };
  }, [days, itemsState]);

  const displayedWishlistItems = useMemo(
    () => sortWishlistItems(rawWishlistItems, wishlistSort),
    [rawWishlistItems, wishlistSort],
  );

  const activeDragItem = useMemo(
    () => itemsState.find((i) => i.id === activeDragId) ?? null,
    [itemsState, activeDragId],
  );

  const pinnedScheduledCount = useMemo(
    () =>
      itemsState.filter(
        (item) =>
          item.status === "scheduled" &&
          !item.isPlanB &&
          isValidCoordinates(item.lat, item.lng),
      ).length,
    [itemsState],
  );

  const defaultMapCenter = useMemo(() => {
    const firstPinned = itemsState.find((item) =>
      isValidCoordinates(item.lat, item.lng),
    );
    if (firstPinned && firstPinned.lat !== null && firstPinned.lng !== null) {
      return {
        lat: firstPinned.lat,
        lng: firstPinned.lng,
        zoom: 13,
      };
    }
    return getInitialCenterForTrip(trip);
  }, [itemsState, trip]);

  function resolveContainerForOverId(overId: string): string | null {
    if (overId === WISHLIST_CONTAINER_ID || dayIdSet.has(overId)) {
      return overId;
    }
    const overItem = itemsState.find((item) => item.id === overId);
    return overItem ? getContainerId(overItem) : null;
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id));
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over || !effectiveCanEdit) {
      return;
    }

    const activeId = String(active.id);
    const overId = String(over.id);

    const activeItem = itemsState.find((i) => i.id === activeId);
    if (!activeItem) {
      return;
    }

    const sourceContainer = getContainerId(activeItem);
    const targetContainer = resolveContainerForOverId(overId);

    if (!targetContainer || sourceContainer === targetContainer) {
      return;
    }

    if (
      targetContainer === WISHLIST_CONTAINER_ID &&
      wishlistSort === "votes"
    ) {
      return;
    }

    setItemsState((prev) => {
      const moving = prev.find((i) => i.id === activeId);
      if (!moving) {
        return prev;
      }

      const nextStatus =
        targetContainer === WISHLIST_CONTAINER_ID ? "wishlist" : "scheduled";
      const nextDayId =
        targetContainer === WISHLIST_CONTAINER_ID ? null : targetContainer;

      const withoutMoving = prev.filter((i) => i.id !== activeId);
      const targetItems = withoutMoving.filter(
        (i) => getContainerId(i) === targetContainer,
      );
      const overIndex = targetItems.findIndex((i) => i.id === overId);
      const insertIndex = overIndex >= 0 ? overIndex : targetItems.length;

      const updatedItem: ItineraryItemWithVotes = {
        ...moving,
        status: nextStatus,
        tripDayId: nextDayId,
      };

      const targetIdsBefore = targetItems.map((i) => i.id);
      const otherItems = withoutMoving.filter(
        (i) => getContainerId(i) !== targetContainer,
      );
      const rebuiltTarget = [...targetItems];
      rebuiltTarget.splice(insertIndex, 0, updatedItem);

      void targetIdsBefore;
      return [...otherItems, ...rebuiltTarget];
    });
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveDragId(null);

    if (!over || !effectiveCanEdit) {
      setItemsState(items);
      return;
    }

    const activeId = String(active.id);
    const overId = String(over.id);

    const activeItem = itemsState.find((i) => i.id === activeId);
    if (!activeItem) {
      setItemsState(items);
      return;
    }

    const currentContainer = getContainerId(activeItem);
    const targetContainer = resolveContainerForOverId(overId) ?? currentContainer;

    if (
      targetContainer === WISHLIST_CONTAINER_ID &&
      wishlistSort === "votes"
    ) {
      setItemsState(items);
      toast.error("請先切回「手動排序」再拖拉靈感清單項目");
      return;
    }

    const containerItems = itemsState.filter(
      (i) => getContainerId(i) === targetContainer,
    );
    const oldIndex = containerItems.findIndex((i) => i.id === activeId);
    const overItemIndex = containerItems.findIndex((i) => i.id === overId);

    let nextContainerItems = containerItems;
    let targetIndex = oldIndex >= 0 ? oldIndex : containerItems.length;

    if (oldIndex >= 0 && overItemIndex >= 0 && oldIndex !== overItemIndex) {
      nextContainerItems = arrayMove(containerItems, oldIndex, overItemIndex);
      targetIndex = overItemIndex;

      setItemsState((prev) => {
        const others = prev.filter(
          (i) => getContainerId(i) !== targetContainer,
        );
        return [...others, ...nextContainerItems];
      });
    }

    const targetTripDayId =
      targetContainer === WISHLIST_CONTAINER_ID ? null : targetContainer;

    const originalItem = items.find((i) => i.id === activeId);
    const originalContainer = originalItem
      ? getContainerId(originalItem)
      : null;
    const originalSiblings = items.filter(
      (i) => getContainerId(i) === originalContainer,
    );
    const originalIndex = originalSiblings.findIndex((i) => i.id === activeId);

    if (
      originalContainer === targetContainer &&
      originalIndex === targetIndex
    ) {
      return;
    }

    setBusyItemId(activeId);
    try {
      const result = await moveItineraryItemAction(trip.id, {
        itemId: activeId,
        targetTripDayId,
        targetIndex: Math.max(0, targetIndex),
        expectedTripVersion: trip.version,
      });

      if (!result.ok) {
        setItemsState(items);
        toast.error(result.message);
        if (result.code === "CONFLICT") {
          router.refresh();
        }
        return;
      }

      router.refresh();
    } catch {
      setItemsState(items);
      toast.error("拖拉排序未能儲存，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  function handleDragCancel() {
    setActiveDragId(null);
    setItemsState(items);
  }

  function openCreateForDay(tripDayId: string | null, asPlanB: boolean = false) {
    if (!effectiveCanEdit) {
      toast.error("目前為離線模式，無法新增行程項目。");
      return;
    }
    setEditingItem(null);
    setDefaultTripDayId(tripDayId);
    setDefaultIsPlanB(asPlanB);
    setDialogOpen(true);
  }

  function openEdit(item: ItineraryItemWithVotes) {
    if (!effectiveCanEdit) {
      toast.error("目前為離線模式，無法編輯行程項目。");
      return;
    }
    setEditingItem(item);
    setDefaultTripDayId(item.tripDayId);
    setDefaultIsPlanB(Boolean(item.isPlanB));
    setDialogOpen(true);
  }

  function openDayOps(mode: DayOpsMode, sourceDay: TripDayRecord) {
    if (!effectiveCanEdit) {
      toast.error("目前為離線模式，無法執行天數調整。");
      return;
    }
    setDayOpsState({ open: true, mode, sourceDay });
  }

  async function handlePromotePlanB(item: ItineraryItemWithVotes) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(item.id);
    try {
      const result = await promotePlanBItemAction(trip.id, item.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已將「${item.title}」轉正至主時間軸`);
      router.refresh();
    } catch {
      toast.error("轉正備案時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleDemoteToPlanB(item: ItineraryItemWithVotes) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(item.id);
    try {
      const result = await demoteToPlanBItemAction(trip.id, item.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已將「${item.title}」移入當日 Plan B 備案`);
      router.refresh();
    } catch {
      toast.error("移入 Plan B 時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleSwapWithMain(
    planBItem: ItineraryItemWithVotes,
    mainItemId: string,
  ) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(planBItem.id);
    try {
      const result = await swapWithPlanBItemAction(
        trip.id,
        planBItem.id,
        mainItemId,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(
        `已互換：「${result.data.promotedItem.title}」轉正，「${result.data.demotedItem.title}」保留於 Plan B`,
      );
      router.refresh();
    } catch {
      toast.error("互換 Plan B 時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleReorder(itemId: string, direction: "up" | "down") {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(itemId);
    try {
      const result = await reorderItineraryItemAction(trip.id, {
        itemId,
        direction,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      router.refresh();
    } catch {
      toast.error("調整排序時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleDelete(item: ItineraryItemWithVotes) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(item.id);
    try {
      const result = await deleteItineraryItemAction(trip.id, item.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已刪除「${item.title}」`);
      router.refresh();
    } catch {
      toast.error("刪除項目時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleMoveToWishlist(item: ItineraryItemWithVotes) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(item.id);
    try {
      const result = await updateItineraryItemAction(trip.id, item.id, {
        tripDayId: null,
        spanEndDayId: null,
        status: "wishlist",
        bookingStatus: item.bookingStatus,
        isPlanB: false,
        category: item.category,
        title: item.title,
        startTime: item.startTime,
        endTime: item.endTime,
        locationName: item.locationName,
        address: item.address,
        localName: item.localName,
        localAddress: item.localAddress,
        localPhone: item.localPhone,
        mapUrl: item.mapUrl,
        lat: item.lat,
        lng: item.lng,
        transitMeta: item.transitMeta,
        notes: item.notes,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已將「${item.title}」移至靈感清單`);
      router.refresh();
    } catch {
      toast.error("移動項目時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleScheduleToDay(
    item: ItineraryItemWithVotes,
    tripDayId: string,
  ) {
    if (!effectiveCanEdit) {
      return;
    }
    setBusyItemId(item.id);
    try {
      const result = await updateItineraryItemAction(trip.id, item.id, {
        tripDayId,
        spanEndDayId: null,
        status: "scheduled",
        bookingStatus: item.bookingStatus,
        isPlanB: false,
        category: item.category,
        title: item.title,
        startTime: item.startTime,
        endTime: item.endTime,
        locationName: item.locationName,
        address: item.address,
        localName: item.localName,
        localAddress: item.localAddress,
        localPhone: item.localPhone,
        mapUrl: item.mapUrl,
        lat: item.lat,
        lng: item.lng,
        transitMeta: item.transitMeta,
        notes: item.notes,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      const targetDay = days.find((d) => d.id === tripDayId);
      toast.success(
        targetDay
          ? `已將「${item.title}」排入 DAY ${String(targetDay.dayNumber).padStart(2, "0")}`
          : "已排入行程",
      );
      router.refresh();
    } catch {
      toast.error("排入天數時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleToggleVote(itemId: string) {
    if (isArchived) {
      toast.error("此旅程已歸檔鎖定為唯讀回憶冊，無法投票。");
      return;
    }
    if (!isOnline) {
      toast.error("離線狀態無法進行投票。");
      return;
    }
    const snapshot = itemsState;
    setItemsState((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) {
          return item;
        }
        const nextVoted = !item.hasVoted;
        return {
          ...item,
          hasVoted: nextVoted,
          voteCount: Math.max(0, item.voteCount + (nextVoted ? 1 : -1)),
        };
      }),
    );

    try {
      const result = await toggleWishlistVoteAction(trip.id, itemId);
      if (!result.ok) {
        setItemsState(snapshot);
        toast.error(result.message);
        return;
      }

      setItemsState((prev) =>
        prev.map((item) =>
          item.id === itemId
            ? {
                ...item,
                hasVoted: result.data.voted,
                voteCount: result.data.voteCount,
              }
            : item,
        ),
      );
      router.refresh();
    } catch {
      setItemsState(snapshot);
      toast.error("投票失敗，請稍後再試。");
    }
  }

  const showTimeline = mobileFilter === "all" || mobileFilter === "timeline";
  const showWishlist = mobileFilter === "all" || mobileFilter === "wishlist";

  return (
    <>
      <div className="space-y-4">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* List / Route Map Mode Switcher */}
            <div className="inline-flex items-center rounded-md border border-border bg-card p-0.5">
              <Button
                type="button"
                size="sm"
                variant={activeView === "list" ? "default" : "ghost"}
                onClick={() => setActiveView("list")}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>行程列表</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeView === "map" ? "default" : "ghost"}
                onClick={() => setActiveView("map")}
                className="h-7 gap-1.5 px-2.5 text-xs tabular-nums"
              >
                <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>路線地圖（{pinnedScheduledCount} 站）</span>
              </Button>
            </div>

            {activeView === "list" ? (
              <div className="flex flex-wrap items-center gap-1.5 lg:hidden">
                {(
                  [
                    { id: "all", label: "全部" },
                    { id: "timeline", label: "時間軸" },
                    {
                      id: "wishlist",
                      label: `靈感（${rawWishlistItems.length}）`,
                    },
                  ] as const
                ).map((option) => (
                  <Button
                    key={option.id}
                    type="button"
                    size="sm"
                    variant={mobileFilter === option.id ? "default" : "outline"}
                    onClick={() => setMobileFilter(option.id)}
                    className={cn(
                      "h-8 px-3 text-xs",
                      mobileFilter !== option.id && "bg-surface",
                    )}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <p className="hidden font-mono text-xs text-muted-foreground xl:block">
            {activeView === "map"
              ? "依行程順序顯示每日路線與直線距離，點擊標記檢視站點詳情"
              : !isOnline
                ? "離線模式：僅可唯讀檢視行程、當地地址與地圖"
                : effectiveCanEdit
                  ? "可拖拉左側卡片調整順序、跨日移動或拖入右側靈感清單"
                  : "唯讀檢視：可於右側靈感清單為心儀項目投票"}
          </p>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isOnline}
                onClick={() => openCreateForDay(null)}
                className="bg-surface"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>新增靈感</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!isOnline}
                onClick={() => openCreateForDay(days[0]?.id ?? null)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>新增行程項目</span>
              </Button>
            </div>
          ) : null}
        </div>

        {activeView === "map" ? (
          <TripRouteMapPanel
            trip={trip}
            days={days}
            items={itemsState}
            pins={pinsState}
            canEdit={effectiveCanEdit}
            onEditItem={openEdit}
            onPinCreated={(pin) => {
              setPinsState((prev) => [...prev, pin]);
              router.refresh();
            }}
            onPinDeleted={(pinId) => {
              setPinsState((prev) => prev.filter((p) => p.id !== pinId));
              router.refresh();
            }}
          />
        ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
            {/* Left Column: Day-by-Day Timeline */}
            <div
              className={cn(
                "min-w-0 space-y-5",
                !showTimeline && "hidden lg:block",
              )}
            >
              {days.length > 1 ? (
                <nav
                  aria-label="快速跳轉天數"
                  className="flex flex-wrap gap-1.5"
                >
                  {days.map((day) => (
                    <a
                      key={day.id}
                      href={`#day-${day.dayNumber}`}
                      className="rounded-sm border border-border bg-surface px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums hover:border-foreground hover:text-foreground"
                    >
                      DAY {String(day.dayNumber).padStart(2, "0")}
                    </a>
                  ))}
                </nav>
              ) : null}

              <div className="space-y-5">
                {days.map((day) => {
                  const dayItems = scheduledByDayId.get(day.id) ?? [];
                  const dayPlanBItems = planBByDayId.get(day.id) ?? [];
                  const daySpanBanners = spanBannersByDayId.get(day.id) ?? [];
                  const calendarDate = addDaysToIsoDate(
                    trip.startDate,
                    day.dayNumber - 1,
                  );
                  const dayWeather = weatherByDayId[day.id] ?? null;
                  const distanceAnalysis = calculateDayLegDistances(dayItems);
                  const overlapAnalysis = detectDayTimeOverlaps(dayItems);
                  const overlappingIdSet = new Set(
                    overlapAnalysis.overlappingItemIds,
                  );

                  return (
                    <section
                      key={day.id}
                      id={`day-${day.dayNumber}`}
                      data-testid={`day-section-${day.dayNumber}`}
                      className="space-y-2.5"
                    >
                      <Card className="overflow-hidden border-border bg-card">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-xs font-semibold tracking-wider text-foreground tabular-nums">
                              DAY {String(day.dayNumber).padStart(2, "0")}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              {calendarDate}
                            </span>
                          </div>

                          {canEdit ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {days.length > 1 ? (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={!isOnline}
                                    onClick={() => openDayOps("swap", day)}
                                    className="h-7 bg-surface px-2 text-xs"
                                  >
                                    <ArrowLeftRight
                                      className="h-3 w-3"
                                      aria-hidden="true"
                                    />
                                    <span>對調</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={!isOnline}
                                    onClick={() => openDayOps("copy", day)}
                                    className="h-7 bg-surface px-2 text-xs"
                                  >
                                    <Copy
                                      className="h-3 w-3"
                                      aria-hidden="true"
                                    />
                                    <span>複製</span>
                                  </Button>
                                </>
                              ) : null}

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-testid={`day-quick-import-btn-${day.dayNumber}`}
                                disabled={!isOnline}
                                onClick={() => setQuickImportDay(day)}
                                className="h-7 bg-surface px-2 text-xs"
                              >
                                <Sparkles className="h-3 w-3" aria-hidden="true" />
                                <span>快速匯入</span>
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!isOnline}
                                onClick={() => openCreateForDay(day.id)}
                                className="h-7 bg-surface px-2.5 text-xs"
                              >
                                <Plus className="h-3 w-3" aria-hidden="true" />
                                <span>加到此日</span>
                              </Button>
                            </div>
                          ) : null}
                        </div>

                        <div className="bg-surface px-4 py-3">
                          <DayHeaderEditor
                            tripId={trip.id}
                            day={day}
                            canEdit={effectiveCanEdit}
                            onUpdated={() => router.refresh()}
                          />
                        </div>

                        <DayWeatherStrip
                          weather={dayWeather}
                          loading={weatherLoading}
                          offline={!isOnline}
                          dayNumber={day.dayNumber}
                          onJumpToPlanB={() => {
                            setPlanBExpandTriggers((prev) => ({
                              ...prev,
                              [day.id]: (prev[day.id] ?? 0) + 1,
                            }));
                            const target = document.querySelector(
                              `[data-testid="plan-b-drawer-day-${day.dayNumber}"]`,
                            );
                            target?.scrollIntoView({
                              behavior: "smooth",
                              block: "nearest",
                            });
                          }}
                        />
                      </Card>

                      <SpanBannerStrip
                        banners={daySpanBanners}
                        destination={trip.destination}
                        canEdit={effectiveCanEdit}
                        isBusy={Boolean(busyItemId)}
                        onEdit={openEdit}
                        onDelete={handleDelete}
                      />

                      {overlapAnalysis.overlaps.length > 0 ? (
                        <div
                          role="status"
                          data-testid={`day-overlap-warning-${day.dayNumber}`}
                          style={{
                            borderColor:
                              "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                            backgroundColor:
                              "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
                          }}
                          className="flex items-start gap-2 rounded-md border px-3 py-2 text-xs text-foreground"
                        >
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--stamp-attraction)]"
                            aria-hidden="true"
                          />
                          <div className="space-y-0.5">
                            <p className="font-semibold">
                              偵測到 {overlapAnalysis.overlaps.length} 處時間重疊提醒
                            </p>
                            <p className="text-muted-foreground">
                              {overlapAnalysis.overlaps
                                .map((o) => o.message)
                                .join("；")}
                            </p>
                          </div>
                        </div>
                      ) : null}

                      <DroppableContainer containerId={day.id}>
                        <SortableContext
                          id={day.id}
                          items={dayItems.map((i) => i.id)}
                          strategy={verticalListSortingStrategy}
                        >
                          {dayItems.length === 0 ? (
                            <div className="rounded-md border border-dashed border-border bg-card/70 px-4 py-5 text-center text-xs text-muted-foreground">
                              此日尚未安排行程項目
                              {canEdit ? "（可新增或拖拉項目到此處）" : ""}。
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {dayItems.map((item, index) => {
                                const legFromPrev =
                                  distanceAnalysis.legByToItemId[item.id];
                                return (
                                  <div key={item.id} className="space-y-1.5">
                                    {legFromPrev ? (
                                      <div
                                        data-testid="day-leg-distance"
                                        className="flex flex-wrap items-center gap-2 pl-3 font-mono text-[11px] text-muted-foreground tabular-nums"
                                      >
                                        <span>
                                          ↓ 直線約{" "}
                                          {formatDistanceKm(
                                            legFromPrev.distanceKm,
                                          )}
                                        </span>
                                        {legFromPrev.hint ? (
                                          <span
                                            style={{
                                              color: "var(--stamp-attraction)",
                                              borderColor:
                                                "color-mix(in srgb, var(--stamp-attraction) 40%, transparent)",
                                              backgroundColor:
                                                "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
                                            }}
                                            className="rounded-sm border px-1.5 py-0.5 font-sans text-[10px] font-medium"
                                          >
                                            {legFromPrev.hint}
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                    <SortableStubCard
                                      item={item}
                                      destination={trip.destination}
                                      tripStartDate={trip.startDate}
                                      days={days}
                                      canEdit={effectiveCanEdit}
                                      canDrag={effectiveCanEdit}
                                      isOffline={!isOnline}
                                      isFirst={index === 0}
                                      isLast={index === dayItems.length - 1}
                                      isBusy={busyItemId === item.id}
                                      hasTimeOverlap={overlappingIdSet.has(
                                        item.id,
                                      )}
                                      onEdit={openEdit}
                                      onDelete={handleDelete}
                                      onReorder={handleReorder}
                                      onMoveToWishlist={handleMoveToWishlist}
                                      onDemoteToPlanB={handleDemoteToPlanB}
                                      onScheduleToDay={handleScheduleToDay}
                                      onToggleVote={handleToggleVote}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </SortableContext>
                      </DroppableContainer>

                      <PlanBDrawer
                        dayNumber={day.dayNumber}
                        destination={trip.destination}
                        planBItems={dayPlanBItems}
                        mainSwapCandidates={dayItems.map((item) => ({
                          id: item.id,
                          title: item.title,
                          startTime: item.startTime,
                          category: item.category,
                        }))}
                        canEdit={effectiveCanEdit}
                        busyItemId={busyItemId}
                        expandTrigger={planBExpandTriggers[day.id] ?? 0}
                        onAddPlanB={() => openCreateForDay(day.id, true)}
                        onPromote={handlePromotePlanB}
                        onSwapWithMain={handleSwapWithMain}
                        onEdit={openEdit}
                        onDelete={handleDelete}
                      />
                    </section>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Wishlist Pool with Voting */}
            <aside
              className={cn(
                "min-w-0 space-y-3 lg:sticky lg:top-6",
                !showWishlist && "hidden lg:block",
              )}
            >
              <Card className="overflow-hidden border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Lightbulb
                      className="h-4 w-4 text-foreground"
                      aria-hidden="true"
                    />
                    <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
                      WISHLIST · {rawWishlistItems.length}
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setWishlistSort((prev) =>
                        prev === "manual" ? "votes" : "manual",
                      )
                    }
                    className="h-7 gap-1 bg-surface px-2.5 text-xs"
                  >
                    <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {wishlistSort === "votes" ? "按票數排序" : "手動排序"}
                    </span>
                  </Button>
                </div>

                <div className="bg-surface px-4 py-2.5 text-xs text-muted-foreground">
                  {wishlistSort === "votes"
                    ? "目前依旅伴投票數由高至低顯示（切回手動排序可拖拉）。"
                    : "所有旅伴皆可投票；可拖拉卡片排入左側天數或使用下拉選單。"}
                </div>
              </Card>

              <DroppableContainer containerId={WISHLIST_CONTAINER_ID}>
                <SortableContext
                  id={WISHLIST_CONTAINER_ID}
                  items={displayedWishlistItems.map((i) => i.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {displayedWishlistItems.length === 0 ? (
                    <Card className="border-dashed border-border bg-card p-6 text-center">
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        靈感清單目前為空。先把想去的餐廳或備案放進來，讓旅伴一起投票吧。
                      </p>
                    </Card>
                  ) : (
                    <div className="space-y-2">
                      {displayedWishlistItems.map((item, index) => (
                        <SortableStubCard
                          key={item.id}
                          item={item}
                          destination={trip.destination}
                          tripStartDate={trip.startDate}
                          days={days}
                          canEdit={effectiveCanEdit}
                          canDrag={effectiveCanEdit && wishlistSort === "manual"}
                          isOffline={!isOnline || isArchived}
                          isFirst={index === 0}
                          isLast={index === displayedWishlistItems.length - 1}
                          isBusy={busyItemId === item.id}
                          onEdit={openEdit}
                          onDelete={handleDelete}
                          onReorder={handleReorder}
                          onMoveToWishlist={handleMoveToWishlist}
                          onScheduleToDay={handleScheduleToDay}
                          onToggleVote={handleToggleVote}
                        />
                      ))}
                    </div>
                  )}
                </SortableContext>
              </DroppableContainer>
            </aside>
          </div>

          <DragOverlay>
            {activeDragItem ? (
              <div className="w-72 rounded-md border border-foreground/40 bg-surface px-4 py-3">
                <div className="flex items-center gap-2">
                  <CategoryStamp category={activeDragItem.category} />
                  <p className="truncate text-sm font-semibold text-foreground">
                    {activeDragItem.title}
                  </p>
                </div>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
        )}
      </div>

      <ItineraryItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tripId={trip.id}
        tripStartDate={trip.startDate}
        days={days}
        defaultTripDayId={defaultTripDayId}
        defaultIsPlanB={defaultIsPlanB}
        defaultMapCenter={defaultMapCenter}
        editingItem={editingItem}
        onSaved={() => router.refresh()}
      />

      <DayOpsDialog
        open={dayOpsState.open}
        mode={dayOpsState.mode}
        onOpenChange={(open) =>
          setDayOpsState((prev) => ({ ...prev, open }))
        }
        tripId={trip.id}
        tripVersion={trip.version}
        tripStartDate={trip.startDate}
        days={days}
        sourceDay={dayOpsState.sourceDay}
        onCompleted={() => router.refresh()}
      />

      <QuickImportDialog
        open={Boolean(quickImportDay)}
        onOpenChange={(open) => {
          if (!open) {
            setQuickImportDay(null);
          }
        }}
        tripId={trip.id}
        tripStartDate={trip.startDate}
        day={quickImportDay}
        onImported={() => router.refresh()}
      />
    </>
  );
}
