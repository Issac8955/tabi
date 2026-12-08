import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTripEmergencyAndLinksSchema } from "@/lib/validations/trip";
import {
  getTripHeaderQuickInfo,
  updateTripEmergencyAndLinks,
} from "@/services/trips";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看緊急資訊與常用連結");
    }

    const { tripId } = await context.params;
    const info = await getTripHeaderQuickInfo(session.user.id, tripId);
    return apiJson(info, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新緊急資訊與常用連結");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = updateTripEmergencyAndLinksSchema.parse(parsedJson.body);
    const trip = await updateTripEmergencyAndLinks(
      session.user.id,
      tripId,
      input,
    );
    return apiJson({ trip }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
