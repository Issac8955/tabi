import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { enforceRateLimit } from "@/services/rate-limit";
import { getTripWeather } from "@/services/weather";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

const WEATHER_FORCE_REFRESH_PER_MIN = 10;

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看天氣預報");
    }

    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";

    if (forceRefresh) {
      await enforceRateLimit({
        key: `refresh-weather:${session.user.id}`,
        limit: WEATHER_FORCE_REFRESH_PER_MIN,
        windowMs: 60 * 1000,
      });
    }

    const { tripId } = await context.params;
    const weather = await getTripWeather(
      session.user.id,
      tripId,
      forceRefresh ? { forceRefresh: true } : undefined,
    );
    return apiJson(weather, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
