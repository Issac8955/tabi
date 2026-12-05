import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Compass,
  Download,
  MapPin,
  Printer,
  Receipt,
  Settings,
  Ticket,
} from "lucide-react";
import { TripItineraryWorkspace } from "@/components/itinerary/trip-itinerary-workspace";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripItinerary } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface TripDetailPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripDetailPage({ params }: TripDetailPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let data;
  try {
    data = await getTripItinerary(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, days, items, role } = data;
  const canEdit = role === "owner" || role === "editor";
  const scheduledCount = items.filter(
    (item) => item.status === "scheduled",
  ).length;
  const wishlistCount = items.length - scheduledCount;

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl space-y-6 px-4 py-8">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href="/trips">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回我的旅程</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link href={`/trips/${trip.id}/today`}>
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>今日視圖</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/tickets`}>
              <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              <span>票證庫</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/expenses`}>
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記帳分帳</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/print`}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>列印行程</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <a href={`/api/trips/${trip.id}/export/ics`}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>匯出 .ics</span>
            </a>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/settings`}>
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{canEdit ? "旅程設定" : "旅程資訊"}</span>
            </Link>
          </Button>
        </div>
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
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{trip.destination}</span>
              </div>
              <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
            </div>

            <div className="shrink-0 rounded-sm border border-border bg-white px-3 py-2 text-left sm:text-right">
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
              <Calendar
                className="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              {trip.startDate} → {trip.endDate}
            </span>
            <span className="font-mono tabular-nums">{trip.timezone}</span>
            <span className="font-mono tabular-nums">{trip.baseCurrency}</span>
          </div>
        </div>

        <div className="boarding-perforation" />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-6 py-3 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            已排程 {scheduledCount} 項 · 靈感清單 {wishlistCount} 項
          </span>
          <span>支援 OpenStreetMap 路線地圖、Google Maps 導航與當地地址放大卡</span>
        </div>
      </Card>

      <TripOfflineSyncBar
        userId={session.user.id}
        trip={trip}
        role={role}
        itinerary={{ days, items }}
      />

      {/* Interactive Timeline & Wishlist Workspace */}
      <TripItineraryWorkspace
        trip={trip}
        days={days}
        items={items}
        canEdit={canEdit}
      />
    </main>
  );
}
