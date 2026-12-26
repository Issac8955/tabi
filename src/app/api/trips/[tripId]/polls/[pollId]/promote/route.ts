import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { promoteTripPollSchema } from "@/lib/validations/polls";
import { promoteTripPollOption } from "@/services/trip-polls";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; pollId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再採用投票結果");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, pollId } = await context.params;
    const input = promoteTripPollSchema.parse(parsedJson.body);
    const result = await promoteTripPollOption(
      session.user.id,
      tripId,
      pollId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
