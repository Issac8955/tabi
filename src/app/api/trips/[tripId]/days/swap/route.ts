import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { swapTripDaysSchema } from "@/lib/validations/itinerary";
import { swapTripDays } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再執行整日對調");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = swapTripDaysSchema.parse(parsedJson.body);
    const result = await swapTripDays(session.user.id, tripId, input);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
