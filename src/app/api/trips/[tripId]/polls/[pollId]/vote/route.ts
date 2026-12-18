import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { voteTripPollSchema } from "@/lib/validations/polls";
import { voteTripPoll } from "@/services/trip-polls";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; pollId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再進行投票");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, pollId } = await context.params;
    const input = voteTripPollSchema.parse(parsedJson.body);
    const poll = await voteTripPoll(session.user.id, tripId, pollId, input);
    return apiJson({ poll }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
