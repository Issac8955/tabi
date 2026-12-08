import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Globe, MapPin, Ticket } from "lucide-react";
import { PlanBDrawer } from "@/components/itinerary/plan-b-drawer";
import {
  SpanBannerStrip,
  type SpanBannerDisplayItem,
} from "@/components/itinerary/span-banner-strip";
import { PublicShareCloneBar } from "@/components/share/public-share-clone-bar";
import { PublicShareEmergencyTickets } from "@/components/share/public-share-emergency-tickets";
import { PublicShareItemCard } from "@/components/share/public-share-item-card";
import { PublicShareViewContainer } from "@/components/share/public-share-map-panel";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { computeSpanBannersByDayNumber } from "@/lib/itinerary-ops";
import { buildDefaultCloneTitle } from "@/lib/validations/share";
import { AppError } from "@/services/errors";
import { getPublicSharedTripByToken } from "@/services/public-share";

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
}

export default async function PublicSharePage({ params }: PublicSharePageProps) {
  const { token } = await params;

  let sharedData = null;
  try {
    sharedData = await getPublicSharedTripByToken(token);
  } catch (error) {
    if (!(error instanceof AppError && error.code === "NOT_FOUND")) {
      throw error;
    }
  }

  if (!sharedData) {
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
              UNAVAILABLE
            </span>
          </div>

          <div className="space-y-4 bg-surface p-6">
            <h1 className="text-xl font-bold text-foreground">
              此公開行程連結無效或已停用
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              連結可能已被旅程擁有者停用、重置為新網址，或連結字串不完整。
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

  const session = await getServerSession();
  const isSignedIn = Boolean(session);
  const { trip, days, items, pins, sharedTickets, cloneCount } = sharedData;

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
          <ThemeSwitcher compact />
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
                      {dayItems.map((item, idx) => (
                        <PublicShareItemCard
                          key={`${day.dayNumber}-${item.sortOrder}-${idx}`}
                          item={item}
                          destination={trip.destination}
                        />
                      ))}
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
    </main>
  );
}
