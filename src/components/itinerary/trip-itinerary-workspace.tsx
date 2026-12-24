"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  History,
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
import { ApplyBackupTransitDialog } from "@/components/itinerary/apply-backup-transit-dialog";
import { BilingualStationCardDialog } from "@/components/itinerary/bilingual-station-card-dialog";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { CollapsedDaySummaryCard } from "@/components/itinerary/collapsed-day-summary-card";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { DayHeaderEditor } from "@/components/itinerary/day-header-editor";
import { DayWeatherStrip } from "@/components/itinerary/day-weather-strip";
import { DayOpsDialog, type DayOpsMode } from "@/components/itinerary/day-ops-dialog";
import { DaySnapshotsDialog } from "@/components/itinerary/day-snapshots-dialog";
import { DroppableContainer } from "@/components/itinerary/droppable-container";
import { ItemCommentsDialog } from "@/components/itinerary/item-comments-dialog";
import { ItineraryItemDialog } from "@/components/itinerary/itinerary-item-dialog";
import { ItineraryNavBar } from "@/components/itinerary/itinerary-nav-bar";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import { QuickImportDialog } from "@/components/itinerary/quick-import-dialog";
import { RippleShiftDialog } from "@/components/itinerary/ripple-shift-dialog";
import { SortableStubCard } from "@/components/itinerary/sortable-stub-card";
import { SpanBannerStrip } from "@/components/itinerary/span-banner-strip";
import { TransitLegConnectorCard } from "@/components/itinerary/transit-leg-connector-card";
import { TransitLegEditorDialog } from "@/components/itinerary/transit-leg-editor-dialog";
import { TripRouteMapPanel } from "@/components/itinerary/trip-route-map-panel";
import { WishlistPollsBox } from "@/components/itinerary/wishlist-polls-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { addDaysToIsoDate } from "@/lib/date";
import {
  calculateDayLegDistances,
  detectDayTimeOverlaps,
} from "@/lib/itinerary-analysis";
import {
  buildItineraryNavUrl,
  detectOngoingTripDayNumber,
  formatCollapsedDaySummary,
  parseItineraryNavQuery,
  resolveHighlightItemTarget,
  type ItineraryTopView,
} from "@/lib/itinerary-nav";
import { computeSpanBannersByDayId } from "@/lib/itinerary-ops";
import { isValidCoordinates } from "@/lib/maps";
import { getInitialCenterForTrip } from "@/lib/route-map";
import type { DayWeatherForecast } from "@/lib/weather";
import {
  sortWishlistItems,
  type WishlistSortMode,
} from "@/lib/wishlist-sort";
import type { TripMemberSummary } from "@/services/collaboration";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripPinRecord } from "@/services/pins";
import type { TripPollDetail } from "@/services/trip-polls";
import type { TripTransitLegRecord } from "@/services/transit-legs";
import type { TripDayRecord, TripRecord } from "@/services/trips";

interface TripItineraryWorkspaceProps {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemWithVotes[];
  initialPins?: TripPinRecord[];
  canEdit: boolean;
  members?: TripMemberSummary[];
  currentUserId?: string;
  isTripOwner?: boolean;
  initialPolls?: TripPollDetail[];
  initialCommentCounts?: Record<string, number>;
  initialTransitLegs?: TripTransitLegRecord[];
  initialSearchParams?: {
    view?: string | string[];
    day?: string | string[];
    highlightItem?: string | string[];
    highlightPin?: string | string[];
  };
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
  members = [],
  currentUserId = "",
  isTripOwner = false,
  initialPolls = [],
  initialCommentCounts = {},
  initialTransitLegs = [],
  initialSearchParams,
}: TripItineraryWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isOnline = useOnlineStatus();
  const isArchived = Boolean(trip.archivedAt);
  const effectiveCanEdit = canEdit && isOnline && !isArchived;

  const dayNumbers = useMemo(() => days.map((d) => d.dayNumber), [days]);
  const todayDayNumber = useMemo(
    () =>
      detectOngoingTripDayNumber({
        startDate: trip.startDate,
        endDate: trip.endDate,
        timezone: trip.timezone,
        dayNumbers,
      }),
    [trip.startDate, trip.endDate, trip.timezone, dayNumbers],
  );

  const initialNavState = useMemo(
    () =>
      parseItineraryNavQuery({
        viewParam: initialSearchParams?.view ?? searchParams.get("view"),
        dayParam: initialSearchParams?.day ?? searchParams.get("day"),
        highlightItemParam:
          initialSearchParams?.highlightItem ??
          searchParams.get("highlightItem"),
        highlightPinParam:
          initialSearchParams?.highlightPin ?? searchParams.get("highlightPin"),
        validDayNumbers: dayNumbers,
        defaultTodayDayNumber: todayDayNumber,
      }),
    // Only evaluate initial URL state once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [itemsState, setItemsState] = useState<ItineraryItemWithVotes[]>(items);
  const [tripVersionState, setTripVersionState] = useState<number>(trip.version);
  const [transitLegsState, setTransitLegsState] =
    useState<TripTransitLegRecord[]>(initialTransitLegs);
  const [pinsState, setPinsState] = useState<TripPinRecord[]>(initialPins);
  const [weatherByDayId, setWeatherByDayId] = useState<
    Record<string, DayWeatherForecast>
  >({});
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [quickImportDay, setQuickImportDay] = useState<TripDayRecord | null>(
    null,
  );
  const [rippleShiftDay, setRippleShiftDay] = useState<TripDayRecord | null>(
    null,
  );
  const [planBExpandTriggers, setPlanBExpandTriggers] = useState<
    Record<string, number>
  >({});
  const [topView, setTopView] = useState<ItineraryTopView>(
    initialNavState.view,
  );
  const [focusedDayNumber, setFocusedDayNumber] = useState<number | null>(
    initialNavState.focusedDayNumber,
  );
  const [collapsedDayIds, setCollapsedDayIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(
    null,
  );
  const [pendingScrollTarget, setPendingScrollTarget] = useState<{
    itemId: string;
    fallbackDayNumber: number | null;
  } | null>(null);
  const navStateRef = useRef({
    topView: initialNavState.view,
    focusedDayNumber: initialNavState.focusedDayNumber,
  });
  const lastConsumedHighlightRef = useRef<string | null>(null);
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
  const [commentCountsByItemId, setCommentCountsByItemId] = useState<
    Record<string, number>
  >(initialCommentCounts);
  const [commentsItem, setCommentsItem] =
    useState<ItineraryItemWithVotes | null>(null);
  const [snapshotsDay, setSnapshotsDay] = useState<TripDayRecord | null>(null);
  const [editingLegContext, setEditingLegContext] = useState<{
    fromItem: ItineraryItemWithVotes;
    toItem: ItineraryItemWithVotes;
    leg: TripTransitLegRecord | null;
  } | null>(null);
  const [stationCardLeg, setStationCardLeg] =
    useState<TripTransitLegRecord | null>(null);
  const [applyBackupContext, setApplyBackupContext] = useState<{
    leg: TripTransitLegRecord;
    dayItems: ItineraryItemWithVotes[];
  } | null>(null);

  useEffect(() => {
    setItemsState(items);
  }, [items]);

  useEffect(() => {
    setTripVersionState(trip.version);
  }, [trip.version]);

  useEffect(() => {
    setTransitLegsState(initialTransitLegs);
  }, [initialTransitLegs]);

  useEffect(() => {
    setCommentCountsByItemId(initialCommentCounts);
  }, [initialCommentCounts]);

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

  const transitLegByPairKey = useMemo(() => {
    const map = new Map<string, TripTransitLegRecord>();
    for (const leg of transitLegsState) {
      map.set(`${leg.fromItemId}::${leg.toItemId}`, leg);
    }
    return map;
  }, [transitLegsState]);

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

  const updateNavState = useCallback(
    (
      nextView: ItineraryTopView,
      nextDayNumber: number | null,
      options: { explicitAll?: boolean } = {},
    ) => {
      navStateRef.current = {
        topView: nextView,
        focusedDayNumber: nextDayNumber,
      };
      setTopView(nextView);
      setFocusedDayNumber(nextDayNumber);
      const nextUrl = buildItineraryNavUrl(pathname, {
        view: nextView,
        focusedDayNumber: nextDayNumber,
        isOngoingTrip: todayDayNumber !== null,
        explicitAll: options.explicitAll,
      });
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", nextUrl);
      } else {
        router.replace(nextUrl, { scroll: false });
      }
    },
    [pathname, router, todayDayNumber],
  );

  function toggleDayCollapsed(dayId: string) {
    setCollapsedDayIds((prev) => {
      const next = new Set(prev);
      if (next.has(dayId)) {
        next.delete(dayId);
      } else {
        next.add(dayId);
      }
      return next;
    });
  }

  function toggleAllDaysCollapsed() {
    setCollapsedDayIds((prev) => {
      const allCollapsed =
        days.length > 0 && days.every((day) => prev.has(day.id));
      if (allCollapsed) {
        return new Set();
      }
      return new Set(days.map((day) => day.id));
    });
  }

  const applyHighlightItemJump = useCallback(
    (highlightItemId: string) => {
      const target = resolveHighlightItemTarget({
        itemId: highlightItemId,
        items: itemsState,
        days,
      });

      if (!target) {
        return;
      }

      if (target.view === "wishlist") {
        navStateRef.current = {
          topView: "wishlist",
          focusedDayNumber: null,
        };
        setTopView("wishlist");
        setFocusedDayNumber(null);
        window.history.replaceState(
          null,
          "",
          buildItineraryNavUrl(pathname, {
            view: "wishlist",
            focusedDayNumber: null,
          }),
        );
      } else if (target.dayNumber !== null) {
        const currentNav = navStateRef.current;
        const stayingInAllDays =
          currentNav.topView === "timeline" &&
          currentNav.focusedDayNumber === null;
        const nextFocusedDay = stayingInAllDays ? null : target.dayNumber;

        navStateRef.current = {
          topView: "timeline",
          focusedDayNumber: nextFocusedDay,
        };
        setTopView("timeline");
        setFocusedDayNumber(nextFocusedDay);

        if (target.dayId) {
          setCollapsedDayIds((prev) => {
            if (!prev.has(target.dayId!)) {
              return prev;
            }
            const next = new Set(prev);
            next.delete(target.dayId!);
            return next;
          });
        }

        if (target.isPlanB && target.dayId) {
          setPlanBExpandTriggers((prev) => ({
            ...prev,
            [target.dayId!]: (prev[target.dayId!] ?? 0) + 1,
          }));
        }

        window.history.replaceState(
          null,
          "",
          buildItineraryNavUrl(pathname, {
            view: "timeline",
            focusedDayNumber: nextFocusedDay,
            isOngoingTrip: todayDayNumber !== null,
            explicitAll: stayingInAllDays,
          }),
        );
      }

      setPendingScrollTarget({
        itemId: highlightItemId,
        fallbackDayNumber: target.dayNumber,
      });
    },
    [days, itemsState, pathname, todayDayNumber],
  );

  useEffect(() => {
    function handleSamePageSearchJump(event: Event) {
      const detail = (event as CustomEvent<{ href?: string }>).detail;
      if (!detail?.href) {
        return;
      }

      try {
        const parsedUrl = new URL(detail.href, window.location.origin);
        const viewParam = parsedUrl.searchParams.get("view");
        const highlightItemParam =
          parsedUrl.searchParams.get("highlightItem");

        if (viewParam === "map") {
          updateNavState("map", null);
          return;
        }

        if (highlightItemParam) {
          applyHighlightItemJump(highlightItemParam);
        }
      } catch {
        // Ignore malformed jump href
      }
    }

    window.addEventListener("tabi:trip-search-jump", handleSamePageSearchJump);
    return () => {
      window.removeEventListener(
        "tabi:trip-search-jump",
        handleSamePageSearchJump,
      );
    };
  }, [applyHighlightItemJump, updateNavState]);

  useEffect(() => {
    const highlightItemParam = searchParams.get("highlightItem");
    const viewParam = searchParams.get("view");
    const dayParam = searchParams.get("day");

    if (highlightItemParam) {
      if (lastConsumedHighlightRef.current === highlightItemParam) {
        return;
      }

      lastConsumedHighlightRef.current = highlightItemParam;
      applyHighlightItemJump(highlightItemParam);
      return;
    }

    lastConsumedHighlightRef.current = null;

    if (viewParam === "map") {
      navStateRef.current = { topView: "map", focusedDayNumber: null };
      setTopView("map");
      setFocusedDayNumber(null);
      return;
    }

    if (viewParam === "wishlist") {
      navStateRef.current = { topView: "wishlist", focusedDayNumber: null };
      setTopView("wishlist");
      setFocusedDayNumber(null);
      return;
    }

    if (viewParam !== null || dayParam !== null) {
      const parsed = parseItineraryNavQuery({
        viewParam,
        dayParam,
        validDayNumbers: dayNumbers,
        defaultTodayDayNumber: todayDayNumber,
      });
      navStateRef.current = {
        topView: parsed.view,
        focusedDayNumber: parsed.focusedDayNumber,
      };
      setTopView(parsed.view);
      setFocusedDayNumber(parsed.focusedDayNumber);
    }
  }, [applyHighlightItemJump, dayNumbers, searchParams, todayDayNumber]);

  useEffect(() => {
    if (!pendingScrollTarget) {
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    let clearTimer: ReturnType<typeof setTimeout> | null = null;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const itemEl = document.getElementById(
          `item-${pendingScrollTarget.itemId}`,
        );
        const fallbackEl =
          !itemEl && pendingScrollTarget.fallbackDayNumber !== null
            ? document.getElementById(
                `day-${pendingScrollTarget.fallbackDayNumber}`,
              )
            : null;
        const targetEl = itemEl ?? fallbackEl;

        if (targetEl && typeof targetEl.scrollIntoView === "function") {
          const prefersReducedMotion =
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          targetEl.scrollIntoView({
            behavior: prefersReducedMotion ? "auto" : "smooth",
            block: "center",
          });
        }

        setHighlightedItemId(pendingScrollTarget.itemId);
        setPendingScrollTarget(null);

        clearTimer = setTimeout(() => {
          setHighlightedItemId((current) =>
            current === pendingScrollTarget.itemId ? null : current,
          );
        }, 2400);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (clearTimer) {
        clearTimeout(clearTimer);
      }
    };
  }, [
    collapsedDayIds,
    focusedDayNumber,
    pendingScrollTarget,
    topView,
  ]);

  const focusedDay = useMemo(
    () =>
      focusedDayNumber !== null
        ? (days.find((d) => d.dayNumber === focusedDayNumber) ?? null)
        : null,
    [days, focusedDayNumber],
  );

  const visibleDays = useMemo(
    () => (focusedDay ? [focusedDay] : days),
    [days, focusedDay],
  );

  const focusedDayIndex = focusedDay
    ? days.findIndex((d) => d.id === focusedDay.id)
    : -1;
  const prevFocusedDay =
    focusedDayIndex > 0 ? (days[focusedDayIndex - 1] ?? null) : null;
  const nextFocusedDay =
    focusedDayIndex >= 0 && focusedDayIndex < days.length - 1
      ? (days[focusedDayIndex + 1] ?? null)
      : null;

  const allDaysCollapsed =
    days.length > 0 && days.every((day) => collapsedDayIds.has(day.id));

  function renderWishlistPanel(isDedicatedView: boolean) {
    return (
      <div data-testid="wishlist-panel" className="min-w-0 space-y-3">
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
              className="min-h-[36px] gap-1 bg-surface px-2.5 text-xs"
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
              : isDedicatedView
                ? "點擊卡片投票或使用「排入天數」直接排進指定日期。"
                : "所有旅伴皆可投票；可拖拉卡片排入左側天數或使用下拉選單。"}
          </div>
        </Card>

        {/* PR #4 group poll slot */}
        <WishlistPollsBox
          tripId={trip.id}
          tripStartDate={trip.startDate}
          days={days}
          wishlistItems={rawWishlistItems}
          initialPolls={initialPolls}
          canEdit={canEdit && !isArchived}
          isOffline={!isOnline}
          onPromotedToDay={(dayNumber, promotedItem) => {
            setItemsState((prev) =>
              prev.some((existing) => existing.id === promotedItem.id)
                ? prev
                : [...prev, promotedItem],
            );
            updateNavState("timeline", dayNumber);
            setPendingScrollTarget({
              itemId: promotedItem.id,
              fallbackDayNumber: dayNumber,
            });
            router.refresh();
          }}
        />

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
                    isHighlighted={highlightedItemId === item.id}
                    commentCount={commentCountsByItemId[item.id] ?? 0}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                    onReorder={handleReorder}
                    onMoveToWishlist={handleMoveToWishlist}
                    onScheduleToDay={handleScheduleToDay}
                    onToggleVote={handleToggleVote}
                    onOpenComments={(target) => setCommentsItem(target)}
                  />
                ))}
              </div>
            )}
          </SortableContext>
        </DroppableContainer>
      </div>
    );
  }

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
                variant={topView !== "map" ? "default" : "ghost"}
                onClick={() => {
                  if (topView === "map") {
                    updateNavState("timeline", focusedDayNumber);
                  } else if (topView !== "timeline") {
                    updateNavState("timeline", focusedDayNumber);
                  }
                }}
                className="min-h-[36px] gap-1.5 px-2.5 text-xs"
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>行程列表</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={topView === "map" ? "default" : "ghost"}
                onClick={() => updateNavState("map", null)}
                className="min-h-[36px] gap-1.5 px-2.5 text-xs tabular-nums"
              >
                <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>路線地圖（{pinnedScheduledCount} 站）</span>
              </Button>
            </div>
          </div>

          <p className="hidden font-mono text-xs text-muted-foreground xl:block">
            {topView === "map"
              ? "依行程順序顯示每日路線與直線距離，點擊標記檢視站點詳情"
              : !isOnline
                ? "離線模式：僅可唯讀檢視行程、當地地址與地圖"
                : effectiveCanEdit
                  ? "可拖拉左側卡片調整順序、跨日移動或拖入右側靈感清單"
                  : "唯讀檢視：可於靈感清單為心儀項目投票"}
          </p>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isOnline}
                onClick={() => openCreateForDay(null)}
                className="min-h-[36px] bg-surface"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>新增靈感</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!isOnline}
                onClick={() =>
                  openCreateForDay(focusedDay?.id ?? days[0]?.id ?? null)
                }
                className="min-h-[36px]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>新增行程項目</span>
              </Button>
            </div>
          ) : null}
        </div>

        {/* Sticky Top View Switcher + Notebook Day Index Bar */}
        {topView !== "map" ? (
          <ItineraryNavBar
            topView={topView}
            focusedDayNumber={focusedDayNumber}
            days={days}
            tripStartDate={trip.startDate}
            todayDayNumber={todayDayNumber}
            wishlistCount={rawWishlistItems.length}
            onSelectView={(nextView) => {
              if (nextView === "wishlist") {
                updateNavState("wishlist", null);
              } else {
                updateNavState("timeline", focusedDayNumber);
              }
            }}
            onSelectDay={(nextDayNumber) => {
              updateNavState("timeline", nextDayNumber, {
                explicitAll: nextDayNumber === null,
              });
            }}
          />
        ) : null}

        {topView === "map" ? (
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
          {topView === "wishlist" ? (
            <div className="min-w-0">{renderWishlistPanel(true)}</div>
          ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
            {/* Left Column: Day-by-Day Timeline */}
            <div className="min-w-0 space-y-5">
              {/* All-Days Accordion Toolbar */}
              {focusedDayNumber === null && days.length > 0 ? (
                <div
                  data-testid="all-days-toolbar"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3.5 py-2 print:hidden"
                >
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground tabular-nums">
                    <span className="font-semibold text-foreground">
                      全覽模式 · 共 {days.length} 天
                    </span>
                    {collapsedDayIds.size > 0 ? (
                      <span>· 已收合 {collapsedDayIds.size} 天</span>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="toggle-all-days-collapse"
                    onClick={toggleAllDaysCollapsed}
                    className="min-h-[44px] gap-1.5 bg-surface px-3 text-xs"
                  >
                    {allDaysCollapsed ? (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>全部展開</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>全部收合</span>
                      </>
                    )}
                  </Button>
                </div>
              ) : null}

              <div className="space-y-5">
                {visibleDays.map((day) => {
                  const dayItems = scheduledByDayId.get(day.id) ?? [];
                  const dayPlanBItems = planBByDayId.get(day.id) ?? [];
                  const daySpanBanners = spanBannersByDayId.get(day.id) ?? [];
                  const calendarDate = addDaysToIsoDate(
                    trip.startDate,
                    day.dayNumber - 1,
                  );
                  const isToday = todayDayNumber === day.dayNumber;
                  const isFocusedSingleDay = focusedDayNumber !== null;
                  const isCollapsed =
                    !isFocusedSingleDay && collapsedDayIds.has(day.id);

                  if (isCollapsed) {
                    const summary = formatCollapsedDaySummary({
                      dayNumber: day.dayNumber,
                      calendarDate,
                      items: dayItems,
                      spanBannerCount: daySpanBanners.length,
                      planBCount: dayPlanBItems.length,
                    });

                    return (
                      <section
                        key={day.id}
                        id={`day-${day.dayNumber}`}
                        data-testid={`day-section-${day.dayNumber}`}
                        className="scroll-mt-48"
                      >
                        <CollapsedDaySummaryCard
                          day={day}
                          summary={summary}
                          isToday={isToday}
                          onExpand={() => toggleDayCollapsed(day.id)}
                          onFocusDay={() =>
                            updateNavState("timeline", day.dayNumber)
                          }
                        />
                      </section>
                    );
                  }

                  const dayWeather = weatherByDayId[day.id] ?? null;
                  const distanceAnalysis = calculateDayLegDistances(dayItems);
                  const overlapAnalysis = detectDayTimeOverlaps(dayItems);
                  const overlappingIdSet = new Set(
                    overlapAnalysis.overlappingItemIds,
                  );
                  const arrivedCount = dayItems.filter((item) =>
                    Boolean(item.arrivedAt),
                  ).length;

                  return (
                    <section
                      key={day.id}
                      id={`day-${day.dayNumber}`}
                      data-testid={`day-section-${day.dayNumber}`}
                      className="scroll-mt-48 space-y-2.5"
                    >
                      {isFocusedSingleDay ? (
                        <div
                          data-testid="single-day-ops-bar"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3.5 py-2 print:hidden"
                        >
                          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                            <span className="font-semibold text-foreground">
                              {isToday
                                ? `今日現場 · DAY ${String(day.dayNumber).padStart(2, "0")}`
                                : `DAY ${String(day.dayNumber).padStart(2, "0")} 單日專注`}
                            </span>
                            <span className="text-muted-foreground">
                              · {dayItems.length} 站
                              {arrivedCount > 0
                                ? ` · 已達 ${arrivedCount}`
                                : ""}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {effectiveCanEdit && dayItems.length > 0 ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-testid="single-day-ripple-shift-btn"
                                onClick={() => setRippleShiftDay(day)}
                                className="min-h-[44px] gap-1.5 bg-surface px-3 text-xs"
                              >
                                <Clock
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>延誤順延</span>
                              </Button>
                            ) : null}

                            {isToday ? (
                              <Button
                                asChild
                                variant="outline"
                                size="sm"
                                className="min-h-[44px] gap-1.5 bg-surface px-3 text-xs"
                              >
                                <Link href={`/trips/${trip.id}/today`}>
                                  <Compass
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>今日現場工具</span>
                                </Link>
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      <Card className="overflow-hidden border-border bg-card">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {!isFocusedSingleDay ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-testid={`day-collapse-toggle-${day.dayNumber}`}
                                aria-expanded={true}
                                aria-label={`收合 Day ${day.dayNumber}`}
                                onClick={() => toggleDayCollapsed(day.id)}
                                className="min-h-[44px] min-w-[44px] bg-surface px-2.5 text-xs print:hidden"
                              >
                                <ChevronDown
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              </Button>
                            ) : null}
                            <span className="font-mono text-xs font-semibold tracking-wider text-foreground tabular-nums">
                              DAY {String(day.dayNumber).padStart(2, "0")}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              {calendarDate}
                            </span>
                            {isToday ? (
                              <span
                                style={{
                                  color: "var(--stamp-food)",
                                  borderColor:
                                    "color-mix(in srgb, var(--stamp-food) 45%, transparent)",
                                  backgroundColor:
                                    "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                                }}
                                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold"
                              >
                                今日
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-testid={`day-snapshots-btn-${day.dayNumber}`}
                              disabled={!isOnline}
                              onClick={() => setSnapshotsDay(day)}
                              className="min-h-[44px] gap-1 bg-surface px-2.5 text-xs"
                            >
                              <History className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>版本快照</span>
                            </Button>
                            {canEdit ? (
                              <>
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
                              </>
                            ) : null}
                          </div>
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
                                const prevItem =
                                  index > 0 ? dayItems[index - 1]! : null;
                                const legFromPrev =
                                  distanceAnalysis.legByToItemId[item.id];
                                const structuredLeg = prevItem
                                  ? (transitLegByPairKey.get(
                                      `${prevItem.id}::${item.id}`,
                                    ) ?? null)
                                  : null;
                                return (
                                  <div key={item.id} className="space-y-1.5">
                                    {prevItem ? (
                                      <TransitLegConnectorCard
                                        fromItem={prevItem}
                                        toItem={item}
                                        leg={structuredLeg}
                                        weather={dayWeather}
                                        calendarDate={calendarDate}
                                        tripTimezone={trip.timezone}
                                        isToday={isToday}
                                        canEdit={effectiveCanEdit}
                                        isArchived={isArchived}
                                        legDistanceHint={legFromPrev?.hint ?? null}
                                        fallbackDistanceKm={
                                          legFromPrev?.distanceKm ?? null
                                        }
                                        onEditLeg={() =>
                                          setEditingLegContext({
                                            fromItem: prevItem,
                                            toItem: item,
                                            leg: structuredLeg,
                                          })
                                        }
                                        onOpenStationCard={(targetLeg) =>
                                          setStationCardLeg(targetLeg)
                                        }
                                        onOpenApplyBackup={(targetLeg) =>
                                          setApplyBackupContext({
                                            leg: targetLeg,
                                            dayItems,
                                          })
                                        }
                                      />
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
                                      isHighlighted={
                                        highlightedItemId === item.id
                                      }
                                      commentCount={
                                        commentCountsByItemId[item.id] ?? 0
                                      }
                                      onEdit={openEdit}
                                      onDelete={handleDelete}
                                      onReorder={handleReorder}
                                      onMoveToWishlist={handleMoveToWishlist}
                                      onDemoteToPlanB={handleDemoteToPlanB}
                                      onScheduleToDay={handleScheduleToDay}
                                      onToggleVote={handleToggleVote}
                                      onOpenComments={(target) =>
                                        setCommentsItem(target)
                                      }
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

                      {isFocusedSingleDay && days.length > 1 ? (
                        <div className="flex items-center justify-between gap-2 pt-2 print:hidden">
                          {prevFocusedDay ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                updateNavState(
                                  "timeline",
                                  prevFocusedDay.dayNumber,
                                )
                              }
                              className="min-h-[44px] gap-1 bg-surface px-3 font-mono text-xs tabular-nums"
                            >
                              <ChevronLeft
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>D{prevFocusedDay.dayNumber}</span>
                            </Button>
                          ) : (
                            <span />
                          )}

                          {nextFocusedDay ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                updateNavState(
                                  "timeline",
                                  nextFocusedDay.dayNumber,
                                )
                              }
                              className="min-h-[44px] gap-1 bg-surface px-3 font-mono text-xs tabular-nums"
                            >
                              <span>D{nextFocusedDay.dayNumber}</span>
                              <ChevronRight
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Button>
                          ) : (
                            <span />
                          )}
                        </div>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            </div>

            {/* Right Column (Desktop >= lg): Wishlist Pool with Voting */}
            <aside className="hidden min-w-0 space-y-3 lg:sticky lg:top-28 lg:block">
              {renderWishlistPanel(false)}
            </aside>
          </div>
          )}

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

      {rippleShiftDay ? (
        <RippleShiftDialog
          open={Boolean(rippleShiftDay)}
          onOpenChange={(open) => {
            if (!open) {
              setRippleShiftDay(null);
            }
          }}
          tripId={trip.id}
          tripVersion={tripVersionState}
          dayNumber={rippleShiftDay.dayNumber}
          dayId={rippleShiftDay.id}
          dayItems={scheduledByDayId.get(rippleShiftDay.id) ?? []}
          onShifted={(updatedItems, newTripVersion) => {
            const updatedById = new Map(
              updatedItems.map((updated) => [updated.id, updated]),
            );
            setItemsState((prev) =>
              prev.map((existing) => {
                const updated = updatedById.get(existing.id);
                return updated ? { ...existing, ...updated } : existing;
              }),
            );
            setTripVersionState(newTripVersion);
            router.refresh();
          }}
        />
      ) : null}

      <ItemCommentsDialog
        open={Boolean(commentsItem)}
        onOpenChange={(open) => {
          if (!open) {
            setCommentsItem(null);
          }
        }}
        tripId={trip.id}
        item={commentsItem}
        members={members}
        currentUserId={currentUserId}
        isTripOwner={isTripOwner}
        canEdit={canEdit && !isArchived}
        isOffline={!isOnline}
        onCommentCountChange={(targetItemId, nextCount) => {
          setCommentCountsByItemId((prev) => ({
            ...prev,
            [targetItemId]: nextCount,
          }));
        }}
      />

      <DaySnapshotsDialog
        open={Boolean(snapshotsDay)}
        onOpenChange={(open) => {
          if (!open) {
            setSnapshotsDay(null);
          }
        }}
        tripId={trip.id}
        day={snapshotsDay}
        canEdit={canEdit && !isArchived}
        isOffline={!isOnline}
        onRestored={(result) => {
          if (result.movedToPlanBItems.length > 0) {
            const movedIds = new Set(
              result.movedToPlanBItems.map((entry) => entry.id),
            );
            setItemsState((prev) =>
              prev.map((item) =>
                movedIds.has(item.id) ? { ...item, isPlanB: true } : item,
              ),
            );
            setPlanBExpandTriggers((prev) => ({
              ...prev,
              [result.restoredDayId]:
                (prev[result.restoredDayId] ?? 0) + 1,
            }));
          }
          router.refresh();
        }}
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
          setTransitLegsState((prev) => {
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
          setTransitLegsState((prev) =>
            prev.filter((l) => l.id !== deletedLegId),
          );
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
        tripVersion={tripVersionState}
        leg={applyBackupContext?.leg ?? null}
        dayItems={applyBackupContext?.dayItems ?? []}
        onApplied={(result) => {
          setTransitLegsState((prev) =>
            prev.map((l) => (l.id === result.leg.id ? result.leg : l)),
          );
          if (result.items.length > 0) {
            const updatedById = new Map(
              result.items.map((updated) => [updated.id, updated]),
            );
            setItemsState((prev) =>
              prev.map((existing) => {
                const updated = updatedById.get(existing.id);
                return updated ? { ...existing, ...updated } : existing;
              }),
            );
          }
          setTripVersionState(result.trip.version);
          router.refresh();
        }}
      />
    </>
  );
}
