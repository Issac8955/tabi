import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { createCashKittyContributionSchema } from "@/lib/validations/cash-kitty";
import { createCashKittyContribution } from "@/services/cash-kitties";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; kittyId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再注資公數現金袋");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, kittyId } = await context.params;
    const input = createCashKittyContributionSchema.parse(parsedJson.body);
    const contribution = await createCashKittyContribution(
      session.user.id,
      tripId,
      kittyId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson({ contribution }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
