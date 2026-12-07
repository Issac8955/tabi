import { apiError, apiErrorResponse } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { CATEGORY_META } from "@/lib/constants";
import {
  buildSafeIcsContentDisposition,
  buildTripIcsCalendar,
} from "@/lib/ics";
import { getTripItinerary } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再匯出行事曆");
    }

    const { tripId } = await context.params;
    const { searchParams } = new URL(request.url);
    const includeNotes = searchParams.get("includeNotes") !== "0";

    const data = await getTripItinerary(session.user.id, tripId);
    const dayNumberById = new Map(
      data.days.map((day) => [day.id, day.dayNumber]),
    );

    const scheduledItems = data.items
      .filter(
        (item) =>
          item.status === "scheduled" && item.tripDayId && !item.isPlanB,
      )
      .map((item) => {
        const dayNumber = dayNumberById.get(item.tripDayId!) ?? 1;
        const spanEndDayNumber = item.spanEndDayId
          ? (dayNumberById.get(item.spanEndDayId) ?? null)
          : null;
        return {
          uid: `trip-${item.id}`,
          dayNumber,
          spanEndDayNumber:
            spanEndDayNumber && spanEndDayNumber > dayNumber
              ? spanEndDayNumber
              : null,
          title: item.title,
          categoryLabel: CATEGORY_META[item.category].label,
          startTime: item.startTime,
          endTime: item.endTime,
          locationName: item.locationName,
          address: item.address,
          localAddress: item.localAddress,
          mapUrl: item.mapUrl,
          lat: item.lat,
          lng: item.lng,
          notes: includeNotes ? item.notes : null,
        };
      })
      .sort((a, b) => a.dayNumber - b.dayNumber);

    const icsContent = buildTripIcsCalendar({
      calendarName: data.trip.title,
      timezone: data.trip.timezone,
      startDate: data.trip.startDate,
      includeNotes,
      items: scheduledItems,
    });

    return new Response(icsContent, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": buildSafeIcsContentDisposition(data.trip.title),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
