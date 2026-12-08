import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTripPinSchema } from "@/lib/validations/pin";
import { deleteTripPin, updateTripPin } from "@/services/pins";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; pinId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新常駐地標");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, pinId } = await context.params;
    const input = updateTripPinSchema.parse(parsedJson.body);
    const pin = await updateTripPin(session.user.id, tripId, pinId, input);
    return apiJson({ pin }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除常駐地標");
    }

    const { tripId, pinId } = await context.params;
    const result = await deleteTripPin(session.user.id, tripId, pinId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
