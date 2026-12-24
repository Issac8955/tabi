import { notFound, redirect } from "next/navigation";
import { Archive, Calendar, MapPin, Ticket } from "lucide-react";
import { TodayViewPanel } from "@/components/itinerary/today-view-panel";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { extractImmigrationCardData } from "@/lib/immigration-card";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { computeTodayViewState } from "@/lib/today-view";
import { AppError } from "@/services/errors";
import { getTripItinerary } from "@/services/itinerary";
import { listTripVisibleItineraryNotes } from "@/services/itinerary-notes";
import { getTripTicketsOverview } from "@/services/tickets";
import { listTripTransitLegs } from "@/services/transit-legs";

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
  let notes;
  let ticketsOverview;
  let transitLegs;
  try {
    [data, notes, ticketsOverview, transitLegs] = await Promise.all([
      getTripItinerary(session.user.id, tripId),
      listTripVisibleItineraryNotes(session.user.id, tripId),
      getTripTicketsOverview(session.user.id, tripId),
      listTripTransitLegs(session.user.id, tripId),
    ]);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, days, items, role } = data;
  const isArchived = Boolean(trip.archivedAt);
  const todayState = computeTodayViewState({ trip, days, items });
  const immigrationCardData = extractImmigrationCardData({
    trip,
    days,
    items,
    tickets: ticketsOverview.tickets,
  });

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · TODAY VIEW
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isArchived ? (
              <span
                data-testid="today-archived-badge"
                style={{
                  color: "var(--stamp-lodging)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-lodging) 50%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
                }}
                className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase"
              >
                <Archive className="h-3 w-3" aria-hidden="true" />
                <span>ARCHIVED · 唯讀回憶冊</span>
              </span>
            ) : null}
            <TripRoleBadge role={role} />
          </div>
        </div>

        <div className="flex flex-col gap-2 bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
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

      <TodayViewPanel
        trip={trip}
        state={todayState}
        role={role}
        currentUserId={session.user.id}
        initialNotes={notes}
        initialTransitLegs={transitLegs}
        immigrationCardData={immigrationCardData}
        isArchived={isArchived}
      />
    </main>
  );
}
