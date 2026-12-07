"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  CloudOff,
  Compass,
  Copy,
  Lock,
  MapPin,
  QrCode,
  Ticket,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";
import { TodayViewPanel } from "@/components/itinerary/today-view-panel";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { TicketCheckinDialog } from "@/components/tickets/ticket-checkin-dialog";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { TICKET_TYPE_META } from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import {
  formatOfflineSyncTime,
  listActiveUserSnapshots,
  type OfflineTripSnapshot,
} from "@/lib/offline-cache";
import { resolveTicketCheckinCode } from "@/lib/qr-matrix";
import { computeTodayViewState } from "@/lib/today-view";
import { cn } from "@/lib/utils";
import type { TicketDetail } from "@/services/tickets";

export function OfflineViewer() {
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [snapshots, setSnapshots] = useState<OfflineTripSnapshot[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"today" | "tickets">("today");
  const [checkinTicket, setCheckinTicket] = useState<TicketDetail | null>(null);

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

  async function handleCopyPnr(pnr: string) {
    try {
      await navigator.clipboard.writeText(pnr);
      toast.success(`已複製訂位代號 ${pnr}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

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
            離線行程與票務備忘
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            僅供唯讀查閱已同步至本機之今日行程、當地地址放大卡與票務 QR 碼。登出後本機離線資料將立即清除。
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
            請於有網路時開啟旅程的「今日視圖」或「票證庫」，系統即會自動保存唯讀離線快照（或點擊「更新離線快照」）。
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
              </div>
            </div>
          </Card>

          {/* Module Tabs */}
          <div className="inline-flex items-center rounded-md border border-border bg-card p-0.5">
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
              <span>票務與 QR 碼（{selectedSnapshot.tickets.length}）</span>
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
          ) : selectedSnapshot.tickets.length === 0 ? (
            <Card className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
              {selectedSnapshot.hasTickets
                ? "此旅程目前沒有票證紀錄。"
                : "尚未同步此旅程的票證庫（請於線上打開票證庫頁面即可快取）。"}
            </Card>
          ) : (
            <div className="space-y-3">
              {selectedSnapshot.tickets.map((ticket) => {
                const typeMeta = TICKET_TYPE_META[ticket.ticketType];
                const checkinCode = resolveTicketCheckinCode({
                  qrPayload: ticket.qrPayload,
                  bookingReference: ticket.bookingReference,
                });

                return (
                  <article
                    key={ticket.id}
                    className="flex overflow-hidden rounded-md border border-border bg-surface"
                  >
                    <div className="flex w-[80px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
                      <div>
                        <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
                          {ticket.eventDate ? ticket.eventDate.slice(5) : "備用"}
                        </span>
                        <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground tabular-nums">
                          {ticket.eventTime ||
                            (ticket.eventDate
                              ? ticket.eventDate.slice(0, 4)
                              : "無時間")}
                        </span>
                      </div>
                      <div className="border-t border-dashed border-border pt-2">
                        <span className="block font-mono text-[10px] text-muted-foreground">
                          {ticket.visibility === "private" ? "僅自己" : "共享"}
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              style={{
                                color: typeMeta.cssVar,
                                borderColor: typeMeta.cssVar,
                                backgroundColor: `color-mix(in srgb, ${typeMeta.cssVar} 14%, transparent)`,
                              }}
                              className="inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-xs font-medium"
                            >
                              {typeMeta.label}
                            </span>
                            {ticket.visibility === "private" ? (
                              <span
                                style={{
                                  color: "var(--stamp-shopping)",
                                  borderColor:
                                    "color-mix(in srgb, var(--stamp-shopping) 50%, transparent)",
                                  backgroundColor:
                                    "color-mix(in srgb, var(--stamp-shopping) 12%, transparent)",
                                }}
                                className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                              >
                                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                私人
                              </span>
                            ) : null}
                            <h3 className="break-words text-sm font-semibold text-foreground">
                              {ticket.title}
                            </h3>
                          </div>

                          {ticket.provider ? (
                            <p className="text-xs text-muted-foreground">
                              供應商：{ticket.provider}
                            </p>
                          ) : null}
                        </div>

                        {ticket.bookingReference ? (
                          <div className="flex shrink-0 items-center gap-1 rounded-sm border border-border bg-card px-2 py-1">
                            <span className="font-mono text-xs font-bold tracking-wider text-foreground">
                              {ticket.bookingReference}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`複製 ${ticket.title} 訂位代號`}
                              onClick={() =>
                                handleCopyPnr(ticket.bookingReference!)
                              }
                              className="h-6 w-6"
                            >
                              <Copy className="h-3 w-3" aria-hidden="true" />
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      {ticket.holderName || ticket.seatOrRefDetail ? (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          {ticket.holderName ? (
                            <span>持有人：{ticket.holderName}</span>
                          ) : null}
                          {ticket.seatOrRefDetail ? (
                            <span className="font-mono text-[11px]">
                              明細：{ticket.seatOrRefDetail}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {checkinCode ? (
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setCheckinTicket(ticket)}
                            className="h-7 gap-1.5 bg-card px-2.5 text-xs"
                          >
                            <QrCode className="h-3 w-3" aria-hidden="true" />
                            <span>出示票證／QR</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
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
    </main>
  );
}
