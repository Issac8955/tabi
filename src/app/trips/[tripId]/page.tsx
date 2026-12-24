import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { Calendar, MapPin, Ticket } from "lucide-react";
import { TripItineraryWorkspace } from "@/components/itinerary/trip-itinerary-workspace";
import { DepartureReadinessBanner } from "@/components/packing/departure-readiness-banner";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { listTripMembers } from "@/services/collaboration";
import { AppError } from "@/services/errors";
import { getTripItinerary } from "@/services/itinerary";
import { listTripCommentCounts } from "@/services/itinerary-comments";
import { getTripPackingList } from "@/services/packing";
import { listTripPins } from "@/services/pins";
import { listTripPolls } from "@/services/trip-polls";
import { listTripTransitLegs } from "@/services/transit-legs";

export const dynamic = "force-dynamic";

interface TripDetailPageProps {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TripDetailPage({
  params,
  searchParams,
}: TripDetailPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let data;
  let pins;
  let members;
  let polls;
  let commentCounts;
  let packingOverview;
  let transitLegs;
  try {
    [data, pins, members, polls, commentCounts, packingOverview, transitLegs] =
      await Promise.all([
        getTripItinerary(session.user.id, tripId),
        listTripPins(session.user.id, tripId),
        listTripMembers(session.user.id, tripId),
        listTripPolls(session.user.id, tripId),
        listTripCommentCounts(session.user.id, tripId),
        getTripPackingList(session.user.id, tripId),
        listTripTransitLegs(session.user.id, tripId),
      ]);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const resolvedSearchParams = await searchParams;
  const { trip, days, items, role } = data;
  const isArchived = Boolean(trip.archivedAt);
  const canEdit = !isArchived && (role === "owner" || role === "editor");
  const scheduledCount = items.filter(
    (item) => item.status === "scheduled",
  ).length;
  const wishlistCount = items.length - scheduledCount;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6">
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

            <div className="shrink-0 rounded-sm border border-border bg-surface px-3 py-2 text-left sm:text-right">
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

        <div className="flex flex-wrap items-center justify-between gap-3 bg-surface px-6 py-3 font-mono text-xs text-muted-foreground tabular-nums">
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

      {packingOverview.readiness.totalTodos > 0 ? (
        <DepartureReadinessBanner
          tripId={trip.id}
          readiness={packingOverview.readiness}
          compact
        />
      ) : null}

      {/* Interactive Timeline & Wishlist Workspace */}
      <Suspense fallback={null}>
        <TripItineraryWorkspace
          trip={trip}
          days={days}
          items={items}
          initialPins={pins}
          canEdit={canEdit}
          members={members}
          currentUserId={session.user.id}
          isTripOwner={role === "owner"}
          initialPolls={polls}
          initialCommentCounts={commentCounts}
          initialTransitLegs={transitLegs}
          initialSearchParams={{
            view: resolvedSearchParams.view,
            day: resolvedSearchParams.day,
            highlightItem: resolvedSearchParams.highlightItem,
            highlightPin: resolvedSearchParams.highlightPin,
          }}
        />
      </Suspense>
    </main>
  );
}
