"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lightbulb, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  deleteItineraryItemAction,
  reorderItineraryItemAction,
  updateItineraryItemAction,
} from "@/actions/itinerary";
import { DayHeaderEditor } from "@/components/itinerary/day-header-editor";
import { ItineraryItemDialog } from "@/components/itinerary/itinerary-item-dialog";
import { ItineraryStubCard } from "@/components/itinerary/itinerary-stub-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { addDaysToIsoDate } from "@/lib/date";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripDayRecord, TripRecord } from "@/services/trips";

interface TripItineraryWorkspaceProps {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemRecord[];
  canEdit: boolean;
}

export function TripItineraryWorkspace({
  trip,
  days,
  items,
  canEdit,
}: TripItineraryWorkspaceProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"timeline" | "wishlist">(
    "timeline",
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [defaultTripDayId, setDefaultTripDayId] = useState<string | null>(
    days[0]?.id ?? null,
  );
  const [editingItem, setEditingItem] = useState<ItineraryItemRecord | null>(
    null,
  );
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const scheduledByDayId = new Map<string, ItineraryItemRecord[]>();
  const wishlistItems: ItineraryItemRecord[] = [];

  for (const item of items) {
    if (item.status === "scheduled" && item.tripDayId) {
      const list = scheduledByDayId.get(item.tripDayId) ?? [];
      list.push(item);
      scheduledByDayId.set(item.tripDayId, list);
    } else {
      wishlistItems.push(item);
    }
  }

  function openCreateForDay(tripDayId: string | null) {
    setEditingItem(null);
    setDefaultTripDayId(tripDayId);
    setDialogOpen(true);
  }

  function openEdit(item: ItineraryItemRecord) {
    setEditingItem(item);
    setDefaultTripDayId(item.tripDayId);
    setDialogOpen(true);
  }

  async function handleReorder(itemId: string, direction: "up" | "down") {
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

  async function handleDelete(item: ItineraryItemRecord) {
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

  async function handleMoveToWishlist(item: ItineraryItemRecord) {
    setBusyItemId(item.id);
    try {
      const result = await updateItineraryItemAction(trip.id, item.id, {
        tripDayId: null,
        status: "wishlist",
        category: item.category,
        title: item.title,
        startTime: item.startTime,
        endTime: item.endTime,
        locationName: item.locationName,
        address: item.address,
        localAddress: item.localAddress,
        mapUrl: item.mapUrl,
        lat: item.lat,
        lng: item.lng,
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
    item: ItineraryItemRecord,
    tripDayId: string,
  ) {
    setBusyItemId(item.id);
    try {
      const result = await updateItineraryItemAction(trip.id, item.id, {
        tripDayId,
        status: "scheduled",
        category: item.category,
        title: item.title,
        startTime: item.startTime,
        endTime: item.endTime,
        locationName: item.locationName,
        address: item.address,
        localAddress: item.localAddress,
        mapUrl: item.mapUrl,
        lat: item.lat,
        lng: item.lng,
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
          : `已排入行程`,
      );
      router.refresh();
    } catch {
      toast.error("排入天數時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  return (
    <>
      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value === "wishlist" ? "wishlist" : "timeline")
        }
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="timeline">行程時間軸</TabsTrigger>
            <TabsTrigger value="wishlist">
              靈感清單（{wishlistItems.length}）
            </TabsTrigger>
          </TabsList>

          {canEdit ? (
            <Button
              type="button"
              size="sm"
              onClick={() =>
                openCreateForDay(
                  activeTab === "wishlist" ? null : (days[0]?.id ?? null),
                )
              }
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {activeTab === "wishlist" ? "新增靈感" : "新增行程項目"}
              </span>
            </Button>
          ) : null}
        </div>

        {/* Day-by-Day Timeline */}
        <TabsContent value="timeline" className="space-y-5">
          {days.length > 1 ? (
            <nav
              aria-label="快速跳轉天數"
              className="flex flex-wrap gap-1.5"
            >
              {days.map((day) => (
                <a
                  key={day.id}
                  href={`#day-${day.dayNumber}`}
                  className="rounded-sm border border-border bg-white px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums hover:border-foreground hover:text-foreground"
                >
                  DAY {String(day.dayNumber).padStart(2, "0")}
                </a>
              ))}
            </nav>
          ) : null}

          <div className="space-y-5">
            {days.map((day) => {
              const dayItems = scheduledByDayId.get(day.id) ?? [];
              const calendarDate = addDaysToIsoDate(
                trip.startDate,
                day.dayNumber - 1,
              );

              return (
                <section
                  key={day.id}
                  id={`day-${day.dayNumber}`}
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
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openCreateForDay(day.id)}
                          className="h-7 bg-white px-2.5 text-xs"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>加到此日</span>
                        </Button>
                      ) : null}
                    </div>

                    <div className="bg-white px-4 py-3">
                      <DayHeaderEditor
                        tripId={trip.id}
                        day={day}
                        canEdit={canEdit}
                        onUpdated={() => router.refresh()}
                      />
                    </div>
                  </Card>

                  {dayItems.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border bg-card/70 px-4 py-5 text-center text-xs text-muted-foreground">
                      此日尚未安排行程項目。
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {dayItems.map((item, index) => (
                        <ItineraryStubCard
                          key={item.id}
                          item={item}
                          destination={trip.destination}
                          tripStartDate={trip.startDate}
                          days={days}
                          canEdit={canEdit}
                          isFirst={index === 0}
                          isLast={index === dayItems.length - 1}
                          isBusy={busyItemId === item.id}
                          onEdit={openEdit}
                          onDelete={handleDelete}
                          onReorder={handleReorder}
                          onMoveToWishlist={handleMoveToWishlist}
                          onScheduleToDay={handleScheduleToDay}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </TabsContent>

        {/* Wishlist Pool */}
        <TabsContent value="wishlist" className="space-y-3">
          {wishlistItems.length === 0 ? (
            <Card className="border-dashed border-border bg-card p-6 text-center">
              <div className="mx-auto flex max-w-md flex-col items-center gap-2">
                <Lightbulb
                  className="h-5 w-5 text-muted-foreground"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-semibold text-foreground">
                  靈感清單目前為空
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  先把想去的餐廳、景點或備案存放在這裏，決定好日期後再一鍵排入指定天數。
                </p>
              </div>
            </Card>
          ) : (
            <div className="space-y-2">
              {wishlistItems.map((item, index) => (
                <ItineraryStubCard
                  key={item.id}
                  item={item}
                  destination={trip.destination}
                  tripStartDate={trip.startDate}
                  days={days}
                  canEdit={canEdit}
                  isFirst={index === 0}
                  isLast={index === wishlistItems.length - 1}
                  isBusy={busyItemId === item.id}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                  onReorder={handleReorder}
                  onMoveToWishlist={handleMoveToWishlist}
                  onScheduleToDay={handleScheduleToDay}
                />
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ItineraryItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tripId={trip.id}
        tripStartDate={trip.startDate}
        days={days}
        defaultTripDayId={defaultTripDayId}
        editingItem={editingItem}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
