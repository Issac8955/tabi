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
  Maximize2,
  QrCode,
  Receipt,
  ShieldAlert,
  Ticket,
  Wifi,
} from "lucide-react";
import { LocalAddressDialog } from "@/components/itinerary/local-address-dialog";
import { SpanBannerStrip } from "@/components/itinerary/span-banner-strip";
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
import { computeSpanBannersByDayId } from "@/lib/itinerary-ops";
import { formatMinorAmount } from "@/lib/money";
import {
  formatOfflineSyncTime,
  listActiveUserSnapshots,
  type OfflineTripSnapshot,
} from "@/lib/offline-cache";
import { computeTodayViewState } from "@/lib/today-view";
import { cn } from "@/lib/utils";
import type { ItineraryItemRecord } from "@/services/itinerary";

export function OfflineViewer() {
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [snapshots, setSnapshots] = useState<OfflineTripSnapshot[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<
    "today" | "tickets" | "packing" | "expenses"
  >("today");
  const [checkinTicket, setCheckinTicket] =
    useState<TicketPassCardData | null>(null);
  const [addressTarget, setAddressTarget] =
    useState<ItineraryItemRecord | null>(null);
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
    const spanBannersByDayId = computeSpanBannersByDayId(
      selectedSnapshot.days,
      selectedSnapshot.items,
    );
    return selectedSnapshot.days.map((day) => ({
      day,
      date: addDaysToIsoDate(selectedSnapshot.trip.startDate, day.dayNumber - 1),
      spanBanners: spanBannersByDayId.get(day.id) ?? [],
      items: selectedSnapshot.items
        .filter(
          (item) =>
            item.status === "scheduled" &&
            item.tripDayId === day.id &&
            !item.isPlanB &&
            !item.spanEndDayId,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
      planBItems: selectedSnapshot.items
        .filter(
          (item) =>
            item.status === "scheduled" &&
            item.tripDayId === day.id &&
            item.isPlanB &&
            !item.spanEndDayId,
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
  const cachedExpensesSummary = selectedSnapshot?.expensesSummary ?? null;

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
            離線行程、票務、清單與分帳摘要備忘
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            僅供唯讀查閱已同步至本機之行程時間軸（含跨日橫幅與問路卡）、緊急小卡、多格式條碼票證、打包清單與分帳摘要。登出後本機離線資料與快取將徹底清除。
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
            <Button
              type="button"
              size="sm"
              variant={activeTab === "expenses" ? "default" : "ghost"}
              onClick={() => setActiveTab("expenses")}
              data-testid="offline-tab-expenses"
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              <span>分帳摘要</span>
            </Button>
          </div>

          {activeTab === "today" ? (
            todayState ? (
              <div className="space-y-6">
                <TodayViewPanel trip={selectedSnapshot.trip} state={todayState} />

                {scheduledDaysSummary.length > 0 ? (
                  <section className="space-y-3 border-t border-dashed border-border pt-4">
                    <h3 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      ALL CACHED DAYS · 全部已快取天數
                    </h3>
                    <div className="space-y-2.5">
                      {scheduledDaysSummary.map(
                        ({ day, date, spanBanners, items, planBItems }) => (
                          <Card
                            key={day.id}
                            data-testid={`offline-day-${day.dayNumber}`}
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

                            {spanBanners.length > 0 ? (
                              <div className="border-b border-dashed border-border bg-card/40 p-3">
                                <SpanBannerStrip
                                  banners={spanBanners}
                                  destination={selectedSnapshot.trip.destination}
                                />
                              </div>
                            ) : null}

                            {items.length === 0 ? (
                              <p className="px-4 py-3 text-xs text-muted-foreground">
                                當日未排程項目。
                              </p>
                            ) : (
                              <ul className="divide-y divide-dashed divide-border">
                                {items.map((item) => (
                                  <li
                                    key={item.id}
                                    className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-xs"
                                  >
                                    <div className="flex min-w-0 flex-1 items-start gap-3">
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
                                    </div>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setAddressTarget(item)}
                                      className="h-7 shrink-0 bg-card px-2 text-[11px]"
                                    >
                                      <Maximize2
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      <span>出示當地地址</span>
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            )}

                            {planBItems.length > 0 ? (
                              <div className="border-t border-dashed border-border bg-card/50 px-4 py-2.5 text-xs">
                                <p className="font-mono text-[10px] font-semibold text-muted-foreground uppercase">
                                  PLAN B · 備案（{planBItems.length}）
                                </p>
                                <p className="mt-1 break-words text-muted-foreground">
                                  {planBItems.map((p) => p.title).join(" · ")}
                                </p>
                              </div>
                            ) : null}
                          </Card>
                        ),
                      )}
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
          ) : activeTab === "packing" ? (
            cachedPackingItems.length === 0 ? (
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
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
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
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 font-mono text-[11px]">
                        <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {item.scope === "personal" ? "個人裝備" : "團隊共用"}
                        </span>
                        {item.isTodo ? (
                          <span
                            style={{
                              color: "var(--stamp-food)",
                              borderColor: "var(--stamp-food)",
                            }}
                            className="rounded-sm border px-1.5 py-0.5 text-[10px]"
                          >
                            待辦
                          </span>
                        ) : null}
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
            )
          ) : !cachedExpensesSummary ? (
            <Card
              data-testid="offline-expenses-empty"
              className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground"
            >
              尚未同步此旅程的分帳摘要（請於線上開啟「分帳」頁或按「更新離線快照」即可快取）。
            </Card>
          ) : (
            <div data-testid="offline-expenses-summary" className="space-y-4">
              <Card className="overflow-hidden border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5 font-mono text-xs">
                  <span className="font-semibold text-foreground">
                    EXPENSE LEDGER SNAPSHOT · {cachedExpensesSummary.baseCurrency}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    公帳 {cachedExpensesSummary.groupExpenseCount} 筆 · 個人{" "}
                    {cachedExpensesSummary.personalExpenseCount} 筆
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 bg-surface p-4 sm:grid-cols-3">
                  <div className="rounded-sm border border-border bg-card p-3">
                    <p className="font-mono text-[10px] text-muted-foreground uppercase">
                      團體總花費
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-foreground tabular-nums">
                      {formatMinorAmount(
                        cachedExpensesSummary.totalBaseMinor,
                        cachedExpensesSummary.baseCurrency,
                      )}
                    </p>
                    {cachedExpensesSummary.budgetLimitMinor !== null ? (
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                        預算上限{" "}
                        {formatMinorAmount(
                          cachedExpensesSummary.budgetLimitMinor,
                          cachedExpensesSummary.baseCurrency,
                        )}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-sm border border-border bg-card p-3">
                    <p className="font-mono text-[10px] text-muted-foreground uppercase">
                      我的旅費合計
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-foreground tabular-nums">
                      {formatMinorAmount(
                        cachedExpensesSummary.myTotalBaseMinor,
                        cachedExpensesSummary.baseCurrency,
                      )}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                      分攤{" "}
                      {formatMinorAmount(
                        cachedExpensesSummary.mySharedBaseMinor,
                        cachedExpensesSummary.baseCurrency,
                      )}{" "}
                      · 個人{" "}
                      {formatMinorAmount(
                        cachedExpensesSummary.myPersonalBaseMinor,
                        cachedExpensesSummary.baseCurrency,
                      )}
                    </p>
                  </div>

                  <div className="rounded-sm border border-border bg-card p-3">
                    <p className="font-mono text-[10px] text-muted-foreground uppercase">
                      原幣別小計
                    </p>
                    {cachedExpensesSummary.subtotalsByCurrency.length === 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        尚無團體支出
                      </p>
                    ) : (
                      <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-xs text-foreground tabular-nums">
                        {cachedExpensesSummary.subtotalsByCurrency.map((sub) => (
                          <span
                            key={sub.currency}
                            className="rounded-sm border border-border bg-surface px-1.5 py-0.5"
                          >
                            {formatMinorAmount(sub.totalMinor, sub.currency)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>

              <Card className="overflow-hidden border-border bg-card">
                <div className="border-b border-border bg-secondary/45 px-4 py-2.5 font-mono text-xs font-semibold text-foreground">
                  PER-CURRENCY SETTLEMENT · 分幣種結算建議
                </div>

                {cachedExpensesSummary.currencySettlements.length === 0 ? (
                  <p className="bg-surface px-4 py-5 text-center text-xs text-muted-foreground">
                    目前沒有待結算的跨成員欠款。
                  </p>
                ) : (
                  <div className="divide-y divide-dashed divide-border bg-surface">
                    {cachedExpensesSummary.currencySettlements.map((group) => (
                      <div key={group.currency} className="space-y-2 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-foreground tabular-nums">
                            {group.currency} · 合計{" "}
                            {formatMinorAmount(group.totalMinor, group.currency)}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                            <span className="text-muted-foreground">
                              已銷帳{" "}
                              {formatMinorAmount(
                                group.settledTotalMinor,
                                group.currency,
                              )}
                            </span>
                            {group.hasOverpayment ? (
                              <span
                                style={{
                                  color: "var(--stamp-attraction)",
                                  borderColor: "var(--stamp-attraction)",
                                }}
                                className="rounded-sm border px-1.5 py-0.5 text-[10px]"
                              >
                                已超額還款
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {group.transfers.length === 0 ? (
                          <p className="text-xs text-[color:var(--stamp-lodging)]">
                            此幣種已全部結清。
                          </p>
                        ) : (
                          <ul className="space-y-1.5">
                            {group.transfers.map((tr, idx) => (
                              <li
                                key={`${group.currency}-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs"
                              >
                                <span className="text-foreground">
                                  <strong className="font-semibold">
                                    {tr.fromUserName}
                                  </strong>{" "}
                                  應付給{" "}
                                  <strong className="font-semibold">
                                    {tr.toUserName}
                                  </strong>
                                </span>
                                <span className="font-mono font-semibold text-foreground tabular-nums">
                                  {formatMinorAmount(tr.amountMinor, group.currency)}
                                  {tr.approxBaseMinor !== null &&
                                  group.currency !==
                                    cachedExpensesSummary.baseCurrency
                                    ? `（約 ${formatMinorAmount(tr.approxBaseMinor, cachedExpensesSummary.baseCurrency)}）`
                                    : ""}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

      {selectedSnapshot ? (
        <LocalAddressDialog
          open={Boolean(addressTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setAddressTarget(null);
            }
          }}
          title={addressTarget?.title ?? ""}
          destination={selectedSnapshot.trip.destination}
          localName={addressTarget?.localName ?? null}
          localAddress={addressTarget?.localAddress ?? null}
          localPhone={addressTarget?.localPhone ?? null}
          address={addressTarget?.address ?? null}
          locationName={addressTarget?.locationName ?? null}
          lat={addressTarget?.lat ?? null}
          lng={addressTarget?.lng ?? null}
        />
      ) : null}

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
