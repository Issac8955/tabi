import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getTripWeather } from "@/services/weather";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看天氣預報");
    }

    const { tripId } = await context.params;
    const weather = await getTripWeather(session.user.id, tripId);
    return apiJson(weather, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
