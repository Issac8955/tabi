import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { createTripPollSchema } from "@/lib/validations/polls";
import { createTripPoll, listTripPolls } from "@/services/trip-polls";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視決策投票");
    }

    const { tripId } = await context.params;
    const polls = await listTripPolls(session.user.id, tripId);
    return apiJson({ polls }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再發起決策投票");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createTripPollSchema.parse(parsedJson.body);
    const poll = await createTripPoll(session.user.id, tripId, input, {
      onPendingPush: scheduleWebPushDispatch,
    });
    return apiJson({ poll }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
