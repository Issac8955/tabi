import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getTripFxRates } from "@/services/fx";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查詢參考匯率");
    }

    const { tripId } = await context.params;
    const fx = await getTripFxRates(session.user.id, tripId);
    return apiJson(fx, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
