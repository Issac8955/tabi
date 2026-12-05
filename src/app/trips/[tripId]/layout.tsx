import { notFound } from "next/navigation";
import { TripTabsNav } from "@/components/trips/trip-tabs-nav";
import { getServerSession } from "@/lib/auth-session";
import { AppError } from "@/services/errors";
import { requireTripRole } from "@/services/permissions";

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

  let membership;
  try {
    membership = await requireTripRole(session.user.id, tripId, [
      "owner",
      "editor",
      "viewer",
    ]);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const canEdit = membership.role === "owner" || membership.role === "editor";

  return (
    <>
      <TripTabsNav tripId={tripId} canEdit={canEdit} />
      {children}
    </>
  );
}
