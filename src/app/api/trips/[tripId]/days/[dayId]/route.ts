import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTripDaySchema } from "@/lib/validations/itinerary";
import { updateTripDay } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; dayId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新當日資訊");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, dayId } = await context.params;
    const input = updateTripDaySchema.parse(parsedJson.body);
    const day = await updateTripDay(session.user.id, tripId, dayId, input);
    return apiJson({ day }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
