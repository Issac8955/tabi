import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { updatePackingItemSchema } from "@/lib/validations/packing";
import { deletePackingItem, updatePackingItem } from "@/services/packing";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新打包項目");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, itemId } = await context.params;
    const input = updatePackingItemSchema.parse(parsedJson.body);
    const item = await updatePackingItem(
      session.user.id,
      tripId,
      itemId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson({ item }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除打包項目");
    }

    const { tripId, itemId } = await context.params;
    const result = await deletePackingItem(session.user.id, tripId, itemId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
