import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Settings,
  Ticket,
} from "lucide-react";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { addDaysToIsoDate } from "@/lib/date";
import { AppError } from "@/services/errors";
import { getTripWithDays } from "@/services/trips";

export const dynamic = "force-dynamic";

interface TripDetailPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripDetailPage({ params }: TripDetailPageProps) {
  const session = await getServerSession();
  if (!session) {
    redirect("/");
  }

  const { tripId } = await params;

  let data;
  try {
    data = await getTripWithDays(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, days, role, stats, scheduledCountByDayNumber } = data;
  const canEdit = role === "owner" || role === "editor";

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href="/trips">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回我的旅程</span>
          </Link>
        </Button>

        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href={`/trips/${trip.id}/settings`}>
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{canEdit ? "旅程設定" : "旅程資訊"}</span>
          </Link>
        </Button>
      </div>

      {/* Boarding Pass Header */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · ITINERARY BOOK
            </span>
          </div>
          <TripRoleBadge role={role} />
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{trip.destination}</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
            </div>

            <div className="rounded-sm border border-border bg-white px-3 py-2 text-left sm:text-right">
              <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
                DURATION
              </p>
              <p className="font-mono text-sm font-semibold text-foreground tabular-nums">
                {days.length} 天
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-foreground">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {trip.startDate} → {trip.endDate}
            </span>
            <span className="font-mono tabular-nums">{trip.timezone}</span>
            <span className="font-mono tabular-nums">{trip.baseCurrency}</span>
          </div>
        </div>

        <div className="boarding-perforation" />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-6 py-3.5 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            已排程 {stats.scheduledCount} 項 · 靈感清單 {stats.wishlistCount} 項
          </span>
          <span>每日卡片與今日視圖將於 PR 4 啟用</span>
        </div>
      </Card>

      {/* Day-by-Day Structure */}
      <section className="space-y-3">
        <h2 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          DAY-BY-DAY SCHEDULE
        </h2>

        <div className="space-y-2.5">
          {days.map((day) => {
            const calendarDate = addDaysToIsoDate(
              trip.startDate,
              day.dayNumber - 1,
            );
            const itemCount = scheduledCountByDayNumber[day.dayNumber] ?? 0;

            return (
              <Card
                key={day.id}
                className="flex flex-col overflow-hidden border-border bg-card sm:flex-row"
              >
                <div className="flex items-center justify-between border-b border-dashed border-border bg-secondary/35 px-4 py-3 sm:w-36 sm:shrink-0 sm:flex-col sm:items-start sm:justify-center sm:border-b-0 sm:border-r">
                  <span className="font-mono text-xs font-semibold tracking-wider text-foreground tabular-nums">
                    DAY {String(day.dayNumber).padStart(2, "0")}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {calendarDate}
                  </span>
                </div>

                <div className="flex flex-1 items-center justify-between gap-3 bg-white px-5 py-3.5">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">
                      {day.title || `第 ${day.dayNumber} 天行程`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {day.notes || "尚未安排行程卡片"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-sm border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {itemCount} 項
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      </section>
    </main>
  );
}
