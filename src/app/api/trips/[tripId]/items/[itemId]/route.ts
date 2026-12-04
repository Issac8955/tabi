import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateItineraryItemSchema } from "@/lib/validations/itinerary";
import {
  deleteItineraryItem,
  updateItineraryItem,
} from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再修改行程項目");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, itemId } = await context.params;
    const input = updateItineraryItemSchema.parse(parsedJson.body);
    const item = await updateItineraryItem(
      session.user.id,
      tripId,
      itemId,
      input,
    );
    return apiJson({ item }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除行程項目");
    }

    const { tripId, itemId } = await context.params;
    const result = await deleteItineraryItem(session.user.id, tripId, itemId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
