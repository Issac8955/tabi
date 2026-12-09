import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getTripFxRates } from "@/services/fx";
import { enforceRateLimit } from "@/services/rate-limit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

const FX_FORCE_REFRESH_PER_MIN = 10;

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查詢參考匯率");
    }

    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";

    if (forceRefresh) {
      await enforceRateLimit({
        key: `refresh-fx:${session.user.id}`,
        limit: FX_FORCE_REFRESH_PER_MIN,
        windowMs: 60 * 1000,
      });
    }

    const { tripId } = await context.params;
    const fx = await getTripFxRates(
      session.user.id,
      tripId,
      forceRefresh ? { forceRefresh: true } : undefined,
    );
    return apiJson(fx, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
