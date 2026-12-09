import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { searchTripContent } from "@/services/search";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再搜尋旅程內容");
    }

    const { tripId } = await context.params;
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? "";

    const result = await searchTripContent(session.user.id, tripId, q);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
