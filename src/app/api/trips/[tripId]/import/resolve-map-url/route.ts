import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { resolveMapUrlSchema } from "@/lib/validations/itinerary";
import { resolveTripGoogleMapsUrl } from "@/services/import";
import { enforceRateLimit } from "@/services/rate-limit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

const RESOLVE_MAP_URL_MAX_PER_MIN = 15;

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再解析地圖連結");
    }

    await enforceRateLimit({
      key: `resolve-map:${session.user.id}`,
      limit: RESOLVE_MAP_URL_MAX_PER_MIN,
      windowMs: 60 * 1000,
    });

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = resolveMapUrlSchema.parse(parsedJson.body);
    const result = await resolveTripGoogleMapsUrl(
      session.user.id,
      tripId,
      input.url,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
