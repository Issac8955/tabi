"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Download,
  Lock,
  Luggage,
  MapPin,
  Receipt,
  ShieldAlert,
  Ticket,
} from "lucide-react";
import { BookingStatusStamp } from "@/components/itinerary/booking-status-stamp";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { PrintToolbarButton } from "@/components/itinerary/print-toolbar-button";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PACKING_CATEGORY_META, TICKET_TYPE_META } from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import { computeSpanBannersByDayId } from "@/lib/itinerary-ops";
import { formatMinorAmount } from "@/lib/money";
import {
  serializePrintOptionsToQuery,
  type PrintSheetOptions,
} from "@/lib/print-options";
import {
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
} from "@/lib/validations/trip";
import type { CurrencySettlementGroup } from "@/lib/settlement";
import type { ExpenseDetail, SettlementDetail } from "@/services/expenses";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { PackingItemDetail } from "@/services/packing";
import type { TicketDetail } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

interface TripPrintWorkspaceProps {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemWithVotes[];
  sharedTickets: TicketDetail[];
  myPrivateTickets: TicketDetail[];
  sharedPacking: PackingItemDetail[];
  groupExpenses: ExpenseDetail[];
  myPersonalExpenses: ExpenseDetail[];
  currencySettlements: CurrencySettlementGroup[];
  settlements: SettlementDetail[];
  totalGroupBaseMinor: number;
  initialOptions: PrintSheetOptions;
}

const STANDARD_TOGGLES: Array<{
  key: keyof PrintSheetOptions;
  label: string;
  testId: string;
}> = [
  {
    key: "showTimeline",
    label: "每日主時間軸",
    testId: "print-toggle-timeline",
  },
  {
    key: "showSpanBanners",
    label: "跨日住宿／過夜航班",
    testId: "print-toggle-spans",
  },
  {
    key: "showEmergency",
    label: "緊急資訊小卡",
    testId: "print-toggle-emergency",
  },
  {
    key: "showSharedTickets",
    label: "團隊共用票證摘要",
    testId: "print-toggle-shared-tickets",
  },
  {
    key: "showPlanB",
    label: "當日 Plan B 備案池",
    testId: "print-toggle-plan-b",
  },
  {
    key: "showSharedPacking",
    label: "團隊共用打包清單",
    testId: "print-toggle-shared-packing",
  },
  {
    key: "showGroupSettlement",
    label: "團體分帳結算總表",
    testId: "print-toggle-group-settlement",
  },
];

export function TripPrintWorkspace({
  trip,
  days,
  items,
  sharedTickets,
  myPrivateTickets,
  sharedPacking,
  groupExpenses,
  myPersonalExpenses,
  currencySettlements,
  settlements,
  totalGroupBaseMinor,
  initialOptions,
}: TripPrintWorkspaceProps) {
  const [options, setOptions] = useState<PrintSheetOptions>(initialOptions);

  function toggleOption(key: keyof PrintSheetOptions) {
    setOptions((prev) => {
      const next: PrintSheetOptions = {
        ...prev,
        [key]: !prev[key],
      };
      if (typeof window !== "undefined") {
        const qs = serializePrintOptionsToQuery(next);
        const nextUrl = qs
          ? `${window.location.pathname}?${qs}`
          : window.location.pathname;
        window.history.replaceState(null, "", nextUrl);
      }
      return next;
    });
  }

  const itemsByDayId = new Map<string, ItineraryItemWithVotes[]>();
  const planBByDayId = new Map<string, ItineraryItemWithVotes[]>();
  for (const day of days) {
    itemsByDayId.set(day.id, []);
    planBByDayId.set(day.id, []);
  }
  for (const item of items) {
    if (item.status === "scheduled" && item.tripDayId) {
      if (item.isPlanB) {
        planBByDayId.get(item.tripDayId)?.push(item);
      } else if (!item.spanEndDayId) {
        itemsByDayId.get(item.tripDayId)?.push(item);
      }
    }
  }

  const spanBannersByDayId = computeSpanBannersByDayId(days, items);
  const scheduledCount = items.filter(
    (item) => item.status === "scheduled" && !item.isPlanB,
  ).length;
  const emergency = sanitizeEmergencyInfo(trip.emergencyInfo);
  const quickLinks = sanitizeQuickLinks(trip.quickLinks);

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:bg-white print:px-0 print:py-0 print:text-[#181715]">
      {/* Screen-Only Toolbar & Modular Print Controls */}
      <div
        data-testid="print-controls-bar"
        className="space-y-3 print:hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button asChild variant="outline" size="sm" className="bg-surface">
            <Link href={`/trips/${trip.id}`}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回行程本</span>
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeSwitcher compact />
            <Button asChild variant="outline" size="sm" className="bg-surface">
              <a href={`/api/trips/${trip.id}/export/ics`}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>下載 .ics 行事曆</span>
              </a>
            </Button>
            <PrintToolbarButton />
          </div>
        </div>

        <Card className="overflow-hidden border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/50 px-4 py-2.5">
            <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              CUSTOMIZE PRINT SECTIONS · 自訂列印模組開關
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              列印時會自動隱藏此控制列並強制套用日間白底黑字
            </span>
          </div>

          <div className="space-y-3 bg-surface p-4">
            <div className="flex flex-wrap gap-2">
              {STANDARD_TOGGLES.map((toggle) => {
                const checked = options[toggle.key];
                return (
                  <label
                    key={toggle.key}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <input
                      type="checkbox"
                      data-testid={toggle.testId}
                      checked={checked}
                      onChange={() => toggleOption(toggle.key)}
                      className="h-3.5 w-3.5 accent-foreground"
                    />
                    <span>{toggle.label}</span>
                  </label>
                );
              })}
            </div>

            {/* Decision 8.2: Private / Personal Print Guard (forced OFF by default) */}
            <div
              style={{
                borderColor:
                  "color-mix(in srgb, var(--stamp-food) 40%, var(--border))",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-food) 6%, transparent)",
              }}
              className="space-y-2 rounded-sm border p-3"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-[color:var(--stamp-food)]"
                  aria-hidden="true"
                />
                <span>
                  私人項目選印保護（預設強制關閉；僅含當前登入者本人私有資料，絕不印出旅伴隱私）
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground">
                  <input
                    type="checkbox"
                    data-testid="print-toggle-private-tickets"
                    checked={options.showPrivateTickets}
                    onChange={() => toggleOption("showPrivateTickets")}
                    className="h-3.5 w-3.5 accent-foreground"
                  />
                  <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                  <span>我的私人票證（僅含本人私有項目 · {myPrivateTickets.length}）</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground">
                  <input
                    type="checkbox"
                    data-testid="print-toggle-personal-expenses"
                    checked={options.showPersonalExpenses}
                    onChange={() => toggleOption("showPersonalExpenses")}
                    className="h-3.5 w-3.5 accent-foreground"
                  />
                  <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                  <span>我的純個人記帳（僅含本人私有項目 · {myPersonalExpenses.length}）</span>
                </label>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Printable Boarding Pass Container */}
      <div
        data-testid="trip-print-sheet"
        className="space-y-6 print:bg-white print:text-[#181715]"
      >
        {/* Boarding Pass Itinerary Sheet Header */}
        <Card className="overflow-hidden border-border bg-card print:border-foreground/30 print:bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3 print:bg-white">
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                TABI · ITINERARY SHEET
              </span>
            </div>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {days.length} 天 · {scheduledCount} 項已排程行程
            </span>
          </div>

          <div className="space-y-3 bg-surface p-6 print:bg-white">
            <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{trip.destination}</span>
            </div>
            <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
              {trip.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {trip.startDate} → {trip.endDate}
              </span>
              <span>{trip.timezone}</span>
              <span>{trip.baseCurrency}</span>
            </div>
          </div>
        </Card>

        {/* Emergency Info Card */}
        {options.showEmergency && (emergency || quickLinks.length > 0) ? (
          <Card
            data-testid="print-section-emergency"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex items-center gap-2 border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <ShieldAlert className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                EMERGENCY CARD · 緊急連絡與常用資訊
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 p-4 text-xs sm:grid-cols-2">
              {emergency?.insurancePolicyNumber ? (
                <p>
                  <span className="text-muted-foreground">保險單號：</span>
                  <span className="font-mono font-semibold text-foreground">
                    {emergency.insurancePolicyNumber}
                  </span>
                </p>
              ) : null}
              {emergency?.insurance24hHotline ? (
                <p>
                  <span className="text-muted-foreground">24H 保險熱線：</span>
                  <span className="font-mono font-semibold text-foreground">
                    {emergency.insurance24hHotline}
                  </span>
                </p>
              ) : null}
              {emergency?.localPolicePhone ? (
                <p>
                  <span className="text-muted-foreground">當地報警電話：</span>
                  <span className="font-mono font-semibold text-foreground">
                    {emergency.localPolicePhone}
                  </span>
                </p>
              ) : null}
              {emergency?.localMedicalPhone ? (
                <p>
                  <span className="text-muted-foreground">當地醫療急診：</span>
                  <span className="font-mono font-semibold text-foreground">
                    {emergency.localMedicalPhone}
                  </span>
                </p>
              ) : null}
              {emergency?.consulatePhone ? (
                <p>
                  <span className="text-muted-foreground">領事館／代表處：</span>
                  <span className="font-mono font-semibold text-foreground">
                    {emergency.consulatePhone}
                  </span>
                </p>
              ) : null}
              {emergency?.dietaryRestrictionsNote ? (
                <p className="sm:col-span-2">
                  <span className="text-muted-foreground">飲食忌口／過敏備註：</span>
                  <span className="text-foreground">
                    {emergency.dietaryRestrictionsNote}
                  </span>
                </p>
              ) : null}
              {quickLinks.length > 0 ? (
                <div className="sm:col-span-2">
                  <p className="font-mono text-[11px] text-muted-foreground">
                    常用連結：{quickLinks.map((q) => `${q.title} (${q.url})`).join(" · ")}
                  </p>
                </div>
              ) : null}
            </div>
          </Card>
        ) : null}

        {/* Shared Tickets Summary */}
        {options.showSharedTickets && sharedTickets.length > 0 ? (
          <Card
            data-testid="print-section-shared-tickets"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  SHARED TICKETS · 團隊共用票證摘要
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {sharedTickets.length} 張
              </span>
            </div>
            <div className="divide-y divide-dashed divide-border">
              {sharedTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="print-avoid-break flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px]">
                        {TICKET_TYPE_META[ticket.ticketType].label}
                      </span>
                      <span className="font-semibold text-foreground">
                        {ticket.title}
                      </span>
                      {ticket.provider ? (
                        <span className="text-muted-foreground">
                          · {ticket.provider}
                        </span>
                      ) : null}
                    </div>
                    {ticket.seatOrRefDetail ? (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {ticket.seatOrRefDetail}
                      </p>
                    ) : null}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {ticket.eventDate ?? "彈性日期"}
                    {ticket.eventTime ? ` ${ticket.eventTime}` : ""}
                    {ticket.bookingReference
                      ? ` · PNR ${ticket.bookingReference}`
                      : ""}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        {/* Opt-In Private Tickets (Owner's Own Only) */}
        {options.showPrivateTickets && myPrivateTickets.length > 0 ? (
          <Card
            data-testid="print-section-private-tickets"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  PRIVATE TICKETS · 我的私人票證（僅含本人）
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {myPrivateTickets.length} 張
              </span>
            </div>
            <div className="divide-y divide-dashed divide-border">
              {myPrivateTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="print-avoid-break flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <span className="font-semibold text-foreground">
                    {ticket.title}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {ticket.eventDate ?? "彈性日期"}
                    {ticket.bookingReference
                      ? ` · PNR ${ticket.bookingReference}`
                      : ""}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        {/* Day-by-Day Timeline (+ Span Banners + Optional Plan B) */}
        {options.showTimeline ? (
          <div data-testid="print-section-timeline" className="space-y-5">
            {days.map((day) => {
              const dayItems = itemsByDayId.get(day.id) ?? [];
              const dayPlanBItems = planBByDayId.get(day.id) ?? [];
              const daySpanBanners = spanBannersByDayId.get(day.id) ?? [];
              const calendarDate = addDaysToIsoDate(
                trip.startDate,
                day.dayNumber - 1,
              );

              return (
                <section key={day.id} className="space-y-2">
                  <div className="print-avoid-break rounded-md border border-border bg-surface print:border-foreground/30 print:bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
                      <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums">
                        <span className="font-semibold text-foreground">
                          DAY {String(day.dayNumber).padStart(2, "0")}
                        </span>
                        <span className="text-muted-foreground">{calendarDate}</span>
                        {day.title ? (
                          <span className="font-sans font-semibold text-foreground">
                            · {day.title}
                          </span>
                        ) : null}
                      </div>
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        {dayItems.length} 項
                      </span>
                    </div>

                    {day.notes ? (
                      <p className="border-b border-dashed border-border px-4 py-2 text-xs text-muted-foreground">
                        {day.notes}
                      </p>
                    ) : null}

                    {options.showSpanBanners && daySpanBanners.length > 0 ? (
                      <div className="space-y-1 border-b border-dashed border-border bg-card/50 px-4 py-2 print:bg-white">
                        {daySpanBanners.map((banner) => (
                          <div
                            key={`${banner.item.id}-${banner.position}`}
                            className="flex flex-wrap items-center gap-2 text-xs"
                          >
                            <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                              {banner.positionLabel} · D
                              {String(banner.startDayNumber).padStart(2, "0")}→D
                              {String(banner.endDayNumber).padStart(2, "0")}
                            </span>
                            <CategoryStamp category={banner.item.category} />
                            <BookingStatusStamp status={banner.item.bookingStatus} />
                            <span className="font-semibold text-foreground">
                              {banner.item.title}
                            </span>
                            {banner.item.localAddress ? (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                （{banner.item.localAddress}）
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {dayItems.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-muted-foreground">
                        此日尚未安排行程項目。
                      </p>
                    ) : (
                      <div className="divide-y divide-dashed divide-border">
                        {dayItems.map((item) => {
                          const displayLocation =
                            item.localName?.trim() ||
                            item.locationName?.trim() ||
                            item.address?.trim() ||
                            null;

                          return (
                            <div
                              key={item.id}
                              className="print-avoid-break flex gap-3 px-4 py-3"
                            >
                              <div className="w-16 shrink-0 font-mono text-xs tabular-nums">
                                <span className="block font-semibold text-foreground">
                                  {item.startTime || "彈性"}
                                </span>
                                {item.endTime ? (
                                  <span className="block text-[11px] text-muted-foreground">
                                    {item.endTime}
                                  </span>
                                ) : null}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1 border-l border-dashed border-border pl-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <CategoryStamp category={item.category} />
                                  <BookingStatusStamp status={item.bookingStatus} />
                                  <span className="text-sm font-semibold text-foreground">
                                    {item.title}
                                  </span>
                                </div>

                                {displayLocation ? (
                                  <p className="text-xs text-muted-foreground">
                                    地點：{displayLocation}
                                  </p>
                                ) : null}

                                {item.localAddress ? (
                                  <p className="font-mono text-xs font-medium text-foreground">
                                    當地地址：{item.localAddress}
                                  </p>
                                ) : null}

                                {item.localPhone ? (
                                  <p className="font-mono text-xs text-muted-foreground tabular-nums">
                                    電話：{item.localPhone}
                                  </p>
                                ) : null}

                                {item.notes ? (
                                  <p className="text-xs leading-relaxed text-muted-foreground">
                                    備註：{item.notes}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {options.showPlanB && dayPlanBItems.length > 0 ? (
                      <div
                        data-testid={`print-section-plan-b-day-${day.dayNumber}`}
                        className="border-t border-dashed border-border bg-card/40 px-4 py-2.5 print:bg-white"
                      >
                        <p className="mb-1.5 font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          PLAN B 備案（{dayPlanBItems.length}）
                        </p>
                        <div className="space-y-1">
                          {dayPlanBItems.map((planB) => (
                            <div
                              key={planB.id}
                              className="flex flex-wrap items-center gap-2 text-xs"
                            >
                              <CategoryStamp category={planB.category} />
                              <BookingStatusStamp status={planB.bookingStatus} />
                              <span className="font-medium text-foreground">
                                {planB.title}
                              </span>
                              {planB.localAddress ? (
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  · {planB.localAddress}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}

        {/* Shared Packing Checklist */}
        {options.showSharedPacking ? (
          <Card
            data-testid="print-section-shared-packing"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <div className="flex items-center gap-2">
                <Luggage className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  SHARED PACKING · 團隊共用打包清單
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {sharedPacking.length} 項
              </span>
            </div>
            {sharedPacking.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted-foreground">
                尚無團隊共用打包項目。
              </p>
            ) : (
              <div className="grid grid-cols-1 divide-y divide-dashed divide-border text-xs sm:grid-cols-2 sm:divide-y-0">
                {sharedPacking.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 border-b border-dashed border-border px-4 py-2"
                  >
                    <span className="text-foreground">
                      {item.isChecked ? "[x]" : "[ ]"} {item.title} ×{" "}
                      {item.quantity}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {PACKING_CATEGORY_META[item.category]?.label ?? item.category}
                      {item.assigneeName ? ` · ${item.assigneeName}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : null}

        {/* Group Settlement Summary */}
        {options.showGroupSettlement ? (
          <Card
            data-testid="print-section-group-settlement"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  GROUP SETTLEMENT · 團體分帳結算總表
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {groupExpenses.length} 筆團體公帳 · 約{" "}
                {formatMinorAmount(totalGroupBaseMinor, trip.baseCurrency)}
              </span>
            </div>
            <div className="space-y-3 p-4 text-xs">
              {currencySettlements.length === 0 ? (
                <p className="text-muted-foreground">尚無團體分帳與結算項目。</p>
              ) : (
                currencySettlements.map((group) => (
                  <div key={group.currency} className="space-y-1.5">
                    <p className="font-mono font-semibold text-foreground">
                      {group.currency} 結算建議（總額{" "}
                      {formatMinorAmount(group.totalMinor, group.currency)}）
                    </p>
                    {group.transfers.length === 0 ? (
                      <p className="text-muted-foreground">此幣種已結清。</p>
                    ) : (
                      group.transfers.map((t, idx) => (
                        <div
                          key={`${t.fromUserId}-${t.toUserId}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-sm border border-border px-3 py-1.5"
                        >
                          <span className="inline-flex items-center gap-1.5 text-foreground">
                            {t.fromUserName}
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            {t.toUserName}
                          </span>
                          <span className="font-mono font-semibold text-foreground tabular-nums">
                            {formatMinorAmount(t.amountMinor, group.currency)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                ))
              )}
              {settlements.length > 0 ? (
                <p className="font-mono text-[11px] text-muted-foreground">
                  已登錄還款銷帳 {settlements.length} 筆。
                </p>
              ) : null}
            </div>
          </Card>
        ) : null}

        {/* Opt-In Personal Expenses (Owner's Own Only) */}
        {options.showPersonalExpenses && myPersonalExpenses.length > 0 ? (
          <Card
            data-testid="print-section-personal-expenses"
            className="print-avoid-break overflow-hidden border-border bg-surface print:border-foreground/30 print:bg-white"
          >
            <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  PERSONAL EXPENSES · 我的純個人記帳（僅含本人）
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {myPersonalExpenses.length} 筆
              </span>
            </div>
            <div className="divide-y divide-dashed divide-border text-xs">
              {myPersonalExpenses.map((expense) => (
                <div
                  key={expense.id}
                  className="flex items-center justify-between gap-2 px-4 py-2"
                >
                  <span className="text-foreground">
                    {expense.expenseDate} · {expense.title}
                  </span>
                  <span className="font-mono font-semibold text-foreground tabular-nums">
                    {formatMinorAmount(expense.grandTotalMinor, expense.currency)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
