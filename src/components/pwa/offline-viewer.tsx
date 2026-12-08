"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Circle,
  CloudOff,
  Compass,
  Luggage,
  MapPin,
  QrCode,
  ShieldAlert,
  Ticket,
  Wifi,
} from "lucide-react";
import { TodayViewPanel } from "@/components/itinerary/today-view-panel";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { TicketCheckinDialog } from "@/components/tickets/ticket-checkin-dialog";
import {
  TicketPassCard,
  type TicketPassCardData,
} from "@/components/tickets/ticket-pass-card";
import { EmergencyCardDialog } from "@/components/trips/emergency-card-dialog";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { PACKING_CATEGORY_META } from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import {
  formatOfflineSyncTime,
  listActiveUserSnapshots,
  type OfflineTripSnapshot,
} from "@/lib/offline-cache";
import { computeTodayViewState } from "@/lib/today-view";
import { cn } from "@/lib/utils";

export function OfflineViewer() {
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [snapshots, setSnapshots] = useState<OfflineTripSnapshot[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"today" | "tickets" | "packing">(
    "today",
  );
  const [checkinTicket, setCheckinTicket] =
    useState<TicketPassCardData | null>(null);
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadSnapshots() {
      try {
        const result = await listActiveUserSnapshots();
        if (cancelled) {
          return;
        }
        setSnapshots(result.snapshots);
        if (result.snapshots[0]) {
          setSelectedTripId(result.snapshots[0].tripId);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadSnapshots();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedSnapshot = useMemo(
    () =>
      snapshots.find((s) => s.tripId === selectedTripId) ??
      snapshots[0] ??
      null,
    [snapshots, selectedTripId],
  );

  const todayState = useMemo(() => {
    if (!selectedSnapshot || !selectedSnapshot.hasItinerary) {
      return null;
    }
    return computeTodayViewState({
      trip: selectedSnapshot.trip,
      days: selectedSnapshot.days,
      items: selectedSnapshot.items,
    });
  }, [selectedSnapshot]);

  const scheduledDaysSummary = useMemo(() => {
    if (!selectedSnapshot || !selectedSnapshot.hasItinerary) {
      return [];
    }
    return selectedSnapshot.days.map((day) => ({
      day,
      date: addDaysToIsoDate(selectedSnapshot.trip.startDate, day.dayNumber - 1),
      items: selectedSnapshot.items
        .filter(
          (item) => item.status === "scheduled" && item.tripDayId === day.id,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }));
  }, [selectedSnapshot]);

  const cachedEmergencyInfo = selectedSnapshot?.trip.emergencyInfo ?? null;
  const cachedQuickLinks = useMemo(
    () => selectedSnapshot?.trip.quickLinks ?? [],
    [selectedSnapshot],
  );
  const cachedPackingItems = useMemo(
    () => selectedSnapshot?.packingItems ?? [],
    [selectedSnapshot],
  );

  return (
    <main className="tabi-page-enter mx-auto min-h-screen w-full max-w-3xl space-y-6 px-4 py-8">
      {/* Top Status & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          style={
            isOnline
              ? {
                  color: "var(--stamp-lodging)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-lodging) 40%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
                }
              : {
                  color: "var(--stamp-food)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-food) 40%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                }
          }
          className="inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 font-mono text-xs"
        >
          {isOnline ? (
            <>
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              <span>已恢復連線</span>
            </>
          ) : (
            <>
              <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>離線模式</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedSnapshot ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEmergencyOpen(true)}
              style={{
                borderColor:
                  "color-mix(in srgb, var(--stamp-food) 45%, var(--border))",
                color: "var(--stamp-food)",
              }}
              className="gap-1 bg-surface text-xs"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>緊急小卡</span>
            </Button>
          ) : null}

          <ThemeSwitcher compact />
          {selectedSnapshot && isOnline ? (
            <Button asChild variant="outline" size="sm" className="bg-surface">
              <Link href={`/trips/${selectedSnapshot.tripId}`}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>返回旅程</span>
              </Link>
            </Button>
          ) : null}

          <Button asChild variant="outline" size="sm" className="bg-surface">
            <Link href="/trips">我的旅程</Link>
          </Button>
        </div>
      </div>

      {/* Boarding Pass Header */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · OFFLINE PASS
            </span>
          </div>
          {selectedSnapshot ? (
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              最後同步：{formatOfflineSyncTime(selectedSnapshot.syncedAt)}
            </span>
          ) : null}
        </div>

        <div className="space-y-2 bg-surface px-5 py-4">
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            離線行程、票務與緊急小卡備忘
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            僅供唯讀查閱已同步至本機之今日行程、緊急小卡、多格式條碼票證與打包清單。登出後本機離線資料將立即清除。
          </p>
        </div>
      </Card>

      {loading ? (
        <Card className="border-border bg-card p-6 text-center text-xs text-muted-foreground">
          正在讀取本機離線快照...
        </Card>
      ) : snapshots.length === 0 || !selectedSnapshot ? (
        <Card className="border-dashed border-border bg-card p-8 text-center">
          <CloudOff
            className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-foreground">
            尚未儲存任何離線行程快照
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            請於有網路時開啟旅程的「今日視圖」、「票證庫」或「準備」頁，系統即會自動保存唯讀離線快照。
          </p>
          <div className="mt-4">
            <Button asChild size="sm">
              <Link href="/trips">前往我的旅程</Link>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Trip Selector when multiple trips cached */}
          {snapshots.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {snapshots.map((snap) => {
                const active = snap.tripId === selectedSnapshot.tripId;
                return (
                  <Button
                    key={snap.tripId}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    onClick={() => setSelectedTripId(snap.tripId)}
                    className={cn("h-8 text-xs", !active && "bg-surface")}
                  >
                    <span className="max-w-[180px] truncate">
                      {snap.trip.title}
                    </span>
                  </Button>
                );
              })}
            </div>
          ) : null}

          {/* Selected Trip Stub Summary */}
          <Card className="overflow-hidden border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-5 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{selectedSnapshot.trip.destination}</span>
              </div>
              <TripRoleBadge role={selectedSnapshot.role} />
            </div>

            <div className="flex flex-col gap-2 bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <h2 className="break-words text-lg font-bold tracking-tight text-foreground">
                  {selectedSnapshot.trip.title}
                </h2>
                <p className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  {selectedSnapshot.trip.startDate} →{" "}
                  {selectedSnapshot.trip.endDate} ·{" "}
                  {selectedSnapshot.trip.timezone}
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="rounded-sm border border-border bg-card px-2 py-1 text-muted-foreground">
                  行程 {selectedSnapshot.items.length} 項
                </span>
                <span className="rounded-sm border border-border bg-card px-2 py-1 text-muted-foreground">
                  票證 {selectedSnapshot.tickets.length} 張
                </span>
                <span className="rounded-sm border border-border bg-card px-2 py-1 text-muted-foreground">
                  準備 {cachedPackingItems.length} 項
                </span>
              </div>
            </div>
          </Card>

          {/* Module Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              variant={activeTab === "today" ? "default" : "ghost"}
              onClick={() => setActiveTab("today")}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>今日行程</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "tickets" ? "default" : "ghost"}
              onClick={() => setActiveTab("tickets")}
              className="h-8 gap-1.5 px-3 text-xs tabular-nums"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              <span>票務與 QR 碼／條碼（{selectedSnapshot.tickets.length}）</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "packing" ? "default" : "ghost"}
              onClick={() => setActiveTab("packing")}
              className="h-8 gap-1.5 px-3 text-xs tabular-nums"
            >
              <Luggage className="h-3.5 w-3.5" aria-hidden="true" />
              <span>準備清單（{cachedPackingItems.length}）</span>
            </Button>
          </div>

          {activeTab === "today" ? (
            todayState ? (
              <div className="space-y-6">
                <TodayViewPanel trip={selectedSnapshot.trip} state={todayState} />

                {scheduledDaysSummary.length > 0 && todayState.phase !== "after" ? (
                  <section className="space-y-3 border-t border-dashed border-border pt-4">
                    <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      ALL CACHED DAYS · 全部已快取天數
                    </h3>
                    <div className="space-y-2.5">
                      {scheduledDaysSummary.map(({ day, date, items }) => (
                        <Card
                          key={day.id}
                          className="overflow-hidden border-border bg-surface"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2">
                            <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                              DAY {String(day.dayNumber).padStart(2, "0")} · {date}
                            </span>
                            {day.title ? (
                              <span className="text-xs text-muted-foreground">
                                {day.title}
                              </span>
                            ) : null}
                          </div>
                          {items.length === 0 ? (
                            <p className="px-4 py-3 text-xs text-muted-foreground">
                              當日未排程項目。
                            </p>
                          ) : (
                            <ul className="divide-y divide-dashed divide-border">
                              {items.map((item) => (
                                <li
                                  key={item.id}
                                  className="flex items-start gap-3 px-4 py-2.5 text-xs"
                                >
                                  <span className="w-14 shrink-0 font-mono font-semibold text-foreground tabular-nums">
                                    {item.startTime || "彈性"}
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <p className="break-words font-medium text-foreground">
                                      {item.title}
                                    </p>
                                    {item.localAddress ||
                                    item.address ||
                                    item.locationName ? (
                                      <p className="break-words text-muted-foreground">
                                        {item.localAddress ||
                                          item.address ||
                                          item.locationName}
                                      </p>
                                    ) : null}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </Card>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            ) : (
              <Card className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
                此旅程尚未同步行程時間軸（可於線上開啟行程頁或「今日視圖」自動快取）。
              </Card>
            )
          ) : activeTab === "tickets" ? (
            selectedSnapshot.tickets.length === 0 ? (
              <Card className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
                {selectedSnapshot.hasTickets
                  ? "此旅程目前沒有票證紀錄。"
                  : "尚未同步此旅程的票證庫（請於線上打開票證庫頁面即可快取）。"}
              </Card>
            ) : (
              <div className="space-y-3">
                {selectedSnapshot.tickets.map((ticket) => (
                  <TicketPassCard
                    key={ticket.id}
                    ticket={ticket}
                    onShowCheckin={(t) => setCheckinTicket(t)}
                  />
                ))}
              </div>
            )
          ) : cachedPackingItems.length === 0 ? (
            <Card className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
              {selectedSnapshot.hasPacking
                ? "此旅程目前沒有準備清單項目。"
                : "尚未同步此旅程的打包與待辦清單（請於線上開啟「準備」頁即可快取）。"}
            </Card>
          ) : (
            <Card className="divide-y divide-dashed divide-border border-border bg-surface">
              {cachedPackingItems.map((item) => {
                const catMeta = PACKING_CATEGORY_META[item.category];
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.isChecked ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[color:var(--stamp-lodging)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={cn(
                          "break-words font-medium",
                          item.isChecked
                            ? "text-muted-foreground line-through"
                            : "text-foreground",
                        )}
                      >
                        {item.title}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                      <span
                        style={{
                          color: catMeta.cssVar,
                          borderColor: catMeta.cssVar,
                        }}
                        className="rounded-sm border px-1.5 py-0.5 text-[10px]"
                      >
                        {catMeta.label}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        x{item.quantity}
                      </span>
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {checkinTicket && selectedSnapshot ? (
        <TicketCheckinDialog
          open={Boolean(checkinTicket)}
          onOpenChange={(open) => {
            if (!open) {
              setCheckinTicket(null);
            }
          }}
          ticket={checkinTicket}
          destination={selectedSnapshot.trip.destination}
        />
      ) : null}

      {selectedSnapshot ? (
        <EmergencyCardDialog
          open={emergencyOpen}
          onOpenChange={setEmergencyOpen}
          tripTitle={selectedSnapshot.trip.title}
          destination={selectedSnapshot.trip.destination}
          canEdit={false}
          isOnline={false}
          emergencyInfo={cachedEmergencyInfo}
          quickLinks={cachedQuickLinks}
        />
      ) : null}
    </main>
  );
}
