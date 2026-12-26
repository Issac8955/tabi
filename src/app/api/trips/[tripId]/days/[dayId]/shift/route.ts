import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { shiftTripDayScheduleSchema } from "@/lib/validations/itinerary";
import { shiftTripDaySchedule } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; dayId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再調整行程時間");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, dayId } = await context.params;
    const input = shiftTripDayScheduleSchema.parse(parsedJson.body);
    const result = await shiftTripDaySchedule(
      session.user.id,
      tripId,
      dayId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
