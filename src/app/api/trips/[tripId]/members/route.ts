import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { listTripMembers } from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看旅程成員");
    }

    const { tripId } = await context.params;
    const members = await listTripMembers(session.user.id, tripId);
    return apiJson({ members }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
