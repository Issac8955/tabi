import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { reorderOrMoveItineraryItemSchema } from "@/lib/validations/itinerary";
import {
  moveAndReorderItineraryItem,
  reorderItineraryItem,
} from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再調整行程順序");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = reorderOrMoveItineraryItemSchema.parse(parsedJson.body);
    const items =
      "direction" in input
        ? await reorderItineraryItem(session.user.id, tripId, input)
        : await moveAndReorderItineraryItem(session.user.id, tripId, input);
    return apiJson({ items }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
