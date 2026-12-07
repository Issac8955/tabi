import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { planBSwapRequestSchema } from "@/lib/validations/itinerary";
import {
  demoteToPlanBItem,
  promotePlanBItem,
  swapWithPlanBItem,
} from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再調整 Plan B 備案");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, itemId } = await context.params;
    const input = planBSwapRequestSchema.parse(parsedJson.body);

    if (input.action === "promote") {
      const result = await promotePlanBItem(session.user.id, tripId, itemId);
      return apiJson(result, 200);
    }

    if (input.action === "demote") {
      const result = await demoteToPlanBItem(session.user.id, tripId, itemId);
      return apiJson(result, 200);
    }

    const result = await swapWithPlanBItem(
      session.user.id,
      tripId,
      itemId,
      input.targetMainItemId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
