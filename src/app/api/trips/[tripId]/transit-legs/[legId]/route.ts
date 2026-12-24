import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { deleteTripTransitLeg } from "@/services/transit-legs";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; legId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除交通銜接資訊");
    }

    const { tripId, legId } = await context.params;
    const result = await deleteTripTransitLeg(session.user.id, tripId, legId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
