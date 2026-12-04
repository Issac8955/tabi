import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { toggleWishlistVote } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再進行靈感投票");
    }

    const { tripId, itemId } = await context.params;
    const result = await toggleWishlistVote(session.user.id, tripId, itemId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
