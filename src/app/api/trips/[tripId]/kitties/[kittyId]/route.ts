import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateCashKittySchema } from "@/lib/validations/cash-kitty";
import {
  deleteCashKitty,
  updateCashKitty,
} from "@/services/cash-kitties";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; kittyId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再編輯公數現金袋");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, kittyId } = await context.params;
    const input = updateCashKittySchema.parse(parsedJson.body);
    const kitty = await updateCashKitty(session.user.id, tripId, kittyId, input);
    return apiJson({ kitty }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除公數現金袋");
    }

    const { tripId, kittyId } = await context.params;
    const result = await deleteCashKitty(session.user.id, tripId, kittyId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
