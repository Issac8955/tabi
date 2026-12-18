import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { deleteItineraryComment } from "@/services/itinerary-comments";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; commentId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除留言");
    }

    const { tripId, commentId } = await context.params;
    const result = await deleteItineraryComment(
      session.user.id,
      tripId,
      commentId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
