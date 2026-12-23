import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Archive, ArrowLeft, Globe, MapPin, Ticket, TrainFront } from "lucide-react";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import {
  SpanBannerStrip,
  type SpanBannerDisplayItem,
} from "@/components/itinerary/span-banner-strip";
import { PublicShareCloneBar } from "@/components/share/public-share-clone-bar";
import { PublicShareCompanionView } from "@/components/share/public-share-companion-view";
import { PublicShareEmergencyTickets } from "@/components/share/public-share-emergency-tickets";
import { PublicShareItemCard } from "@/components/share/public-share-item-card";
import { PublicShareViewContainer } from "@/components/share/public-share-map-panel";
import { PublicSharePasswordGate } from "@/components/share/public-share-password-gate";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ShareViewMode } from "@/db/schema";
import { getServerSession } from "@/lib/auth-session";
import { computeSpanBannersByDayNumber } from "@/lib/itinerary-ops";
import { SHARE_UNLOCK_COOKIE_NAME } from "@/lib/share-auth";
import { TRANSIT_LEG_MODE_META } from "@/lib/transit-assistant";
import { cn } from "@/lib/utils";
import { buildDefaultCloneTitle } from "@/lib/validations/share";
import { AppError } from "@/services/errors";
import {
  getPublicSharedTripByToken,
  getPublicShareGateInfo,
} from "@/services/public-share";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "唯讀公開行程範本 | Tabi 旅本",
  robots: {
    index: false,
    follow: false,
  },
};

interface PublicSharePageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ mode?: string }>;
}

function renderShareErrorCard(params: {
  statusLabel: string;
  heading: string;
  description: string;
}) {
  return (
    <main className="tabi-page-enter mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
      <div className="mb-3 flex justify-end">
        <ThemeSwitcher compact />
      </div>
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · PUBLIC TEMPLATE
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {params.statusLabel}
          </span>
        </div>

        <div className="space-y-4 bg-surface p-6">
          <h1 className="text-xl font-bold text-foreground">{params.heading}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {params.description}
          </p>
          <Button asChild variant="outline" size="sm" className="bg-card">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回 Tabi 首頁</span>
            </Link>
          </Button>
        </div>
      </Card>
    </main>
  );
}

export default async function PublicSharePage({
  params,
  searchParams,
}: PublicSharePageProps) {
  const { token } = await params;
  const { mode } = await searchParams;
  const requestedViewMode: ShareViewMode | undefined =
    mode === "standard" || mode === "companion" ? mode : undefined;

  const cookieStore = await cookies();
  const unlockCookieValue =
    cookieStore.get(SHARE_UNLOCK_COOKIE_NAME)?.value ?? null;

  let gateInfo = null;
  let gateStatus: "ok" | "not_found" | "gone" = "ok";

  try {
    gateInfo = await getPublicShareGateInfo(token, unlockCookieValue);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      gateStatus = "not_found";
    } else if (error instanceof AppError && error.code === "GONE") {
      gateStatus = "gone";
    } else {
      throw error;
    }
  }

  if (gateStatus === "not_found" || !gateInfo) {
    return renderShareErrorCard({
      statusLabel: "UNAVAILABLE",
      heading: "此公開行程連結無效或已停用",
      description:
        "連結可能已被旅程擁有者停用、重置為新網址，或連結字串不完整。",
    });
  }

  if (gateStatus === "gone") {
    return renderShareErrorCard({
      statusLabel: "EXPIRED",
      heading: "此分享連結已過期",
      description:
        "旅程擁有者設定的公開存取期限已屆滿；如需繼續瀏覽，請聯繫擁有者延長期限或產生新連結。",
    });
  }

  if (gateInfo.requiresPassword && !gateInfo.isUnlocked) {
    return <PublicSharePasswordGate rawToken={token} />;
  }

  let sharedData = null;
  try {
    sharedData = await getPublicSharedTripByToken(token, {
      unlockCookieValue,
      viewMode: requestedViewMode,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      return renderShareErrorCard({
        statusLabel: "UNAVAILABLE",
        heading: "此公開行程連結無效或已停用",
        description:
          "連結可能已被旅程擁有者停用、重置為新網址，或連結字串不完整。",
      });
    }
    if (error instanceof AppError && error.code === "GONE") {
      return renderShareErrorCard({
        statusLabel: "EXPIRED",
        heading: "此分享連結已過期",
        description:
          "旅程擁有者設定的公開存取期限已屆滿；如需繼續瀏覽，請聯繫擁有者延長期限或產生新連結。",
      });
    }
    if (error instanceof AppError && error.code === "UNAUTHORIZED") {
      return <PublicSharePasswordGate rawToken={token} />;
    }
    throw error;
  }

  const session = await getServerSession();
  const isSignedIn = Boolean(session);
  const {
    trip,
    days,
    items,
    transitLegs,
    pins,
    sharedTickets,
    cloneCount,
    shareConfig,
  } = sharedData;
  const isCompanionMode = shareConfig.effectiveViewMode === "companion";

  const itemsByDayNumber = new Map<number, typeof items>();
  const planBByDayNumber = new Map<number, typeof items>();
  for (const day of days) {
    itemsByDayNumber.set(day.dayNumber, []);
    planBByDayNumber.set(day.dayNumber, []);
  }
  for (const item of items) {
    if (item.isPlanB) {
      const list = planBByDayNumber.get(item.dayNumber) ?? [];
      list.push(item);
      planBByDayNumber.set(item.dayNumber, list);
    } else if (!item.spanEndDayNumber) {
      const list = itemsByDayNumber.get(item.dayNumber) ?? [];
      list.push(item);
      itemsByDayNumber.set(item.dayNumber, list);
    }
  }

  const spanBannersByDayNumber = computeSpanBannersByDayNumber(
    days.map((d) => d.dayNumber),
    items,
  );

  return (
    <main className="tabi-page-enter mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-surface">
          <Link href={isSignedIn ? "/trips" : "/"}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSignedIn ? "前往我的旅程" : "前往 Tabi 首頁"}</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="切換閱讀模式"
            className="inline-flex items-center rounded-sm border border-border bg-card p-0.5 text-xs"
          >
            <Link
              href={`/share/${encodeURIComponent(token)}?mode=companion`}
              className={cn(
                "rounded-sm px-2 py-1 font-medium transition-colors",
                isCompanionMode
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              同行者大字版
            </Link>
            <Link
              href={`/share/${encodeURIComponent(token)}?mode=standard`}
              className={cn(
                "rounded-sm px-2 py-1 font-medium transition-colors",
                !isCompanionMode
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              標準版
            </Link>
          </div>

          <ThemeSwitcher compact />
          {trip.archivedAt ? (
            <span
              data-testid="share-archived-badge"
              style={{
                color: "var(--stamp-transit)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-transit) 55%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-transit) 10%, transparent)",
              }}
              className="inline-flex items-center gap-1.5 rounded-sm border-2 border-double px-2.5 py-1 font-mono text-xs font-semibold"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ARCHIVED · 唯讀紀念頁</span>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 py-1 font-mono text-xs text-muted-foreground">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>唯讀公開範本</span>
          </span>
        </div>
      </div>

      {/* Boarding Pass Public Template Header */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · PUBLIC TEMPLATE
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            已複製 {cloneCount} 次
          </span>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{trip.destination}</span>
              </div>
              <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
            </div>

            <div className="shrink-0 rounded-sm border border-border bg-surface px-3.5 py-2 text-left sm:text-right">
              <p className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                DURATION
              </p>
              <p className="font-mono text-sm font-semibold text-foreground tabular-nums">
                {trip.dayCount} 天
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-muted-foreground tabular-nums">
            <span>{trip.timezone}</span>
            <span>{trip.baseCurrency}</span>
            <span>共 {items.length} 個已排程站點</span>
          </div>
        </div>

        <div className="boarding-perforation" />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-surface px-6 py-3 font-mono text-xs text-muted-foreground">
          <span>公開範本僅展示已排程地點、團隊共享票證與緊急小卡，已隱藏私人憑證、個人裝備與帳務</span>
          <span>支援一鍵複製自訂出發日</span>
        </div>
      </Card>

      {isCompanionMode ? (
        <PublicShareCompanionView data={sharedData} />
      ) : (
        <>
          {/* One-Click Clone Bar */}
          <PublicShareCloneBar
            rawToken={token}
            defaultCloneTitle={buildDefaultCloneTitle(trip.title)}
            dayCount={trip.dayCount}
            isSignedIn={isSignedIn}
          />

          {/* Read-Only Shared Emergency Info, Quick Links & Shared Team Tickets */}
          <PublicShareEmergencyTickets
            destination={trip.destination}
            emergencyInfo={trip.emergencyInfo}
            quickLinks={trip.quickLinks}
            sharedTickets={sharedTickets}
          />

          {/* Day Jump Bar */}
          {days.length > 1 ? (
            <nav aria-label="快速跳轉天數" className="flex flex-wrap gap-1.5">
              {days.map((day) => (
                <a
                  key={day.dayNumber}
                  href={`#share-day-${day.dayNumber}`}
                  className="rounded-sm border border-border bg-surface px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums hover:border-foreground hover:text-foreground"
                >
                  DAY {String(day.dayNumber).padStart(2, "0")}
                </a>
              ))}
            </nav>
          ) : null}

          {/* Day-by-Day Read-Only Schedule & Multi-Day Map */}
          <PublicShareViewContainer
            trip={trip}
            days={days}
            items={items}
            pins={pins}
            listContent={
              <div className="space-y-5">
                {days.map((day) => {
                  const dayItems = itemsByDayNumber.get(day.dayNumber) ?? [];
                  const dayPlanBItems = planBByDayNumber.get(day.dayNumber) ?? [];
                  const rawSpanBanners =
                    spanBannersByDayNumber.get(day.dayNumber) ?? [];
                  const daySpanBanners = rawSpanBanners.map((entry) => ({
                    ...entry,
                    item: entry.item as typeof entry.item & SpanBannerDisplayItem,
                  }));

                  return (
                    <section
                      key={day.dayNumber}
                      id={`share-day-${day.dayNumber}`}
                      className="space-y-2.5"
                    >
                      <Card className="overflow-hidden border-border bg-card">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                          <span className="font-mono text-xs font-semibold tracking-wider text-foreground tabular-nums">
                            DAY {String(day.dayNumber).padStart(2, "0")}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {dayItems.length} 個行程
                          </span>
                        </div>

                        {day.title ? (
                          <div className="bg-surface px-4 py-2.5 text-sm font-medium text-foreground">
                            {day.title}
                          </div>
                        ) : null}
                      </Card>

                      <SpanBannerStrip
                        banners={daySpanBanners}
                        destination={trip.destination}
                      />

                      {dayItems.length === 0 ? (
                        <div className="rounded-md border border-dashed border-border bg-card/70 px-4 py-5 text-center text-xs text-muted-foreground">
                          此日尚未公開已排程項目。
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {dayItems.map((item, idx) => {
                            const prevItem = idx > 0 ? dayItems[idx - 1] : null;
                            const sharedLeg = prevItem
                              ? transitLegs.find(
                                  (leg) =>
                                    leg.dayNumber === day.dayNumber &&
                                    leg.fromSortOrder === prevItem.sortOrder &&
                                    leg.toSortOrder === item.sortOrder,
                                )
                              : null;

                            return (
                              <div
                                key={`${day.dayNumber}-${item.sortOrder}-${idx}`}
                                className="space-y-1.5"
                              >
                                {sharedLeg ? (
                                  <div
                                    data-testid="public-share-transit-leg"
                                    className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed border-border bg-card px-3 py-1.5 text-[11px] text-muted-foreground"
                                  >
                                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-foreground">
                                      <TrainFront
                                        className="h-3 w-3 shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {TRANSIT_LEG_MODE_META[sharedLeg.mode]
                                          ?.label ?? "交通"}
                                      </span>
                                    </span>
                                    {sharedLeg.lineName ? (
                                      <span className="font-medium text-foreground">
                                        {sharedLeg.lineName}
                                      </span>
                                    ) : null}
                                    {sharedLeg.platform ? (
                                      <span className="font-mono text-[10px]">
                                        {sharedLeg.platform}
                                      </span>
                                    ) : null}
                                    {sharedLeg.plannedDepartureTime ||
                                    sharedLeg.plannedArrivalTime ? (
                                      <span className="font-mono tabular-nums">
                                        {sharedLeg.plannedDepartureTime ?? "--:--"} →{" "}
                                        {sharedLeg.plannedArrivalTime ?? "--:--"}
                                      </span>
                                    ) : null}
                                    {sharedLeg.estimatedMinutes !== null ? (
                                      <span className="font-mono tabular-nums">
                                        約 {sharedLeg.estimatedMinutes} 分鐘
                                      </span>
                                    ) : null}
                                    {sharedLeg.fareNote ? (
                                      <span className="font-mono text-[10px] tabular-nums">
                                        {sharedLeg.fareNote}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                                <PublicShareItemCard
                                  item={item}
                                  destination={trip.destination}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <PlanBDrawer
                        dayNumber={day.dayNumber}
                        destination={trip.destination}
                        planBItems={dayPlanBItems}
                        defaultOpen={false}
                      />
                    </section>
                  );
                })}
              </div>
            }
          />
        </>
      )}
    </main>
  );
}
