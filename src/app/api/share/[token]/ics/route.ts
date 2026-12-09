import { cookies } from "next/headers";
import { apiError, apiErrorResponse } from "@/lib/api-response";
import { CATEGORY_META } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/date";
import {
  buildSafeIcsContentDisposition,
  buildTripIcsCalendar,
} from "@/lib/ics";
import {
  extractCookieFromHeader,
  SHARE_UNLOCK_COOKIE_NAME,
} from "@/lib/share-auth";
import { getZonedDateAndTime } from "@/lib/today-view";
import { getPublicSharedTripByToken } from "@/services/public-share";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const { token } = await context.params;
    const { searchParams } = new URL(request.url);
    const rawStartDate = searchParams.get("startDate")?.trim();

    if (rawStartDate && !isValidIsoDate(rawStartDate)) {
      return apiError(
        "VALIDATION_ERROR",
        "出發日期格式無效（須為 YYYY-MM-DD）",
      );
    }

    const cookieFromHeader = extractCookieFromHeader(
      request.headers.get("cookie"),
      SHARE_UNLOCK_COOKIE_NAME,
    );
    const unlockCookieValue =
      cookieFromHeader ??
      (await cookies()).get(SHARE_UNLOCK_COOKIE_NAME)?.value ??
      null;

    const data = await getPublicSharedTripByToken(token, { unlockCookieValue });
    const effectiveStartDate =
      rawStartDate && rawStartDate.length > 0
        ? rawStartDate
        : getZonedDateAndTime(data.trip.timezone).date;

    const icsContent = buildTripIcsCalendar({
      calendarName: data.trip.title,
      timezone: data.trip.timezone,
      startDate: effectiveStartDate,
      includeNotes: false,
      items: data.items
        .filter((item) => !item.isPlanB)
        .map((item, idx) => ({
          uid: `public-d${item.dayNumber}-s${item.sortOrder}-${idx}`,
          dayNumber: item.dayNumber,
          spanEndDayNumber: item.spanEndDayNumber,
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
          notes: null,
        })),
    });

    return new Response(icsContent, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": buildSafeIcsContentDisposition(data.trip.title),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    const response = apiErrorResponse(error);
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
}
