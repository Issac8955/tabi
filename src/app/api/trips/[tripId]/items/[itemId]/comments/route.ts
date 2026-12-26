import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { createItineraryCommentSchema } from "@/lib/validations/comments";
import {
  createItineraryComment,
  listItemComments,
} from "@/services/itinerary-comments";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視討論留言");
    }

    const { tripId, itemId } = await context.params;
    const comments = await listItemComments(session.user.id, tripId, itemId);
    return apiJson({ comments }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再發表討論留言");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, itemId } = await context.params;
    const input = createItineraryCommentSchema.parse(parsedJson.body);
    const comment = await createItineraryComment(
      session.user.id,
      tripId,
      itemId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson({ comment }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
