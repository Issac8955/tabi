import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Calendar, MapPin, Ticket } from "lucide-react";
import { TodayViewPanel } from "@/components/itinerary/today-view-panel";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { computeTodayViewState } from "@/lib/today-view";
import { AppError } from "@/services/errors";
import { getTripItinerary } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface TodayViewPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TodayViewPage({ params }: TodayViewPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/today`);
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
  const todayState = computeTodayViewState({ trip, days, items });

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回行程本</span>
          </Link>
        </Button>

        <Button asChild variant="ghost" size="sm">
          <Link href="/trips">所有旅程</Link>
        </Button>
      </div>

      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · TODAY VIEW
            </span>
          </div>
          <TripRoleBadge role={role} />
        </div>

        <div className="flex flex-col gap-2 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{trip.destination}</span>
            </div>
            <h1 className="break-words text-xl font-bold tracking-tight text-foreground">
              {trip.title}
            </h1>
          </div>

          <div className="shrink-0 space-y-0.5 text-left sm:text-right">
            <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              {trip.startDate} → {trip.endDate}
            </span>
            <p className="font-mono text-[11px] text-muted-foreground">
              {trip.timezone}
            </p>
          </div>
        </div>
      </Card>

      <TripOfflineSyncBar
        userId={session.user.id}
        trip={trip}
        role={role}
        itinerary={{ days, items }}
      />

      <TodayViewPanel trip={trip} state={todayState} />
    </main>
  );
}
