import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTripPollSchema } from "@/lib/validations/polls";
import { deleteTripPoll, updateTripPoll } from "@/services/trip-polls";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; pollId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新決策投票");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, pollId } = await context.params;
    const input = updateTripPollSchema.parse(parsedJson.body);
    const poll = await updateTripPoll(session.user.id, tripId, pollId, input);
    return apiJson({ poll }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除決策投票");
    }

    const { tripId, pollId } = await context.params;
    const result = await deleteTripPoll(session.user.id, tripId, pollId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
