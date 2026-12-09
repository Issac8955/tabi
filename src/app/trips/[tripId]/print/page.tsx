import { notFound, redirect } from "next/navigation";
import { TripPrintWorkspace } from "@/components/print/trip-print-workspace";
import { getServerSession } from "@/lib/auth-session";
import { parsePrintOptionsFromSearchParams } from "@/lib/print-options";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripExpensesOverview } from "@/services/expenses";
import { getTripItinerary } from "@/services/itinerary";
import { getTripPackingList } from "@/services/packing";
import { getTripTicketsOverview } from "@/services/tickets";

export const dynamic = "force-dynamic";

interface TripPrintPageProps {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TripPrintPage({
  params,
  searchParams,
}: TripPrintPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/print`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let itineraryData;
  let ticketsData;
  let packingData;
  let expensesData;

  try {
    [itineraryData, ticketsData, packingData, expensesData] = await Promise.all([
      getTripItinerary(session.user.id, tripId),
      getTripTicketsOverview(session.user.id, tripId),
      getTripPackingList(session.user.id, tripId),
      getTripExpensesOverview(session.user.id, tripId),
    ]);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const resolvedSearchParams = await searchParams;
  const initialOptions = parsePrintOptionsFromSearchParams(resolvedSearchParams);

  const sharedTickets = ticketsData.tickets.filter(
    (ticket) => ticket.visibility === "shared",
  );
  const myPrivateTickets = ticketsData.tickets.filter(
    (ticket) =>
      ticket.visibility === "private" &&
      ticket.createdByUserId === session.user.id,
  );
  const sharedPacking = packingData.items.filter(
    (item) => item.scope === "shared",
  );
  const groupExpenses = expensesData.expenses.filter(
    (expense) => !expense.isPersonal,
  );
  const myPersonalExpenses = expensesData.expenses.filter(
    (expense) =>
      expense.isPersonal && expense.createdByUserId === session.user.id,
  );

  return (
    <TripPrintWorkspace
      trip={itineraryData.trip}
      days={itineraryData.days}
      items={itineraryData.items}
      sharedTickets={sharedTickets}
      myPrivateTickets={myPrivateTickets}
      sharedPacking={sharedPacking}
      groupExpenses={groupExpenses}
      myPersonalExpenses={myPersonalExpenses}
      currencySettlements={expensesData.currencySettlements}
      settlements={expensesData.settlements}
      totalGroupBaseMinor={expensesData.totalBaseMinor}
      initialOptions={initialOptions}
    />
  );
}
