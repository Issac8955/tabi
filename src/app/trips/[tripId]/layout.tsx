import { notFound } from "next/navigation";
import { TripArchivedBanner } from "@/components/trips/trip-archived-banner";
import { TripTabsNav } from "@/components/trips/trip-tabs-nav";
import { getServerSession } from "@/lib/auth-session";
import { AppError } from "@/services/errors";
import { getTripHeaderQuickInfo } from "@/services/trips";

export const dynamic = "force-dynamic";

interface TripDetailLayoutProps {
  children: React.ReactNode;
  params: Promise<{ tripId: string }>;
}

export default async function TripDetailLayout({
  children,
  params,
}: TripDetailLayoutProps) {
  const { tripId } = await params;
  const session = await getServerSession();

  // Unauthenticated deep-link visitors are redirected by each subpage with its exact ?next= path.
  if (!session) {
    return <>{children}</>;
  }

  let quickInfo;
  try {
    quickInfo = await getTripHeaderQuickInfo(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const isArchived = Boolean(quickInfo.archivedAt);
  const canEdit =
    !isArchived &&
    (quickInfo.role === "owner" || quickInfo.role === "editor");

  return (
    <>
      <TripTabsNav
        tripId={tripId}
        tripTitle={quickInfo.tripTitle}
        destination={quickInfo.destination}
        canEdit={canEdit}
        emergencyInfo={quickInfo.emergencyInfo}
        quickLinks={quickInfo.quickLinks}
      />
      {isArchived ? (
        <TripArchivedBanner
          tripId={tripId}
          isOwner={quickInfo.role === "owner"}
        />
      ) : null}
      {children}
    </>
  );
}
