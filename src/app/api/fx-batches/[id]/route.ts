import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateFxBatchSchema } from "@/lib/validations/fx-batch";
import {
  deleteUserFxBatch,
  updateUserFxBatch,
} from "@/services/fx-batches";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再編輯個人唱錢紀錄");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { id } = await context.params;
    const input = updateFxBatchSchema.parse(parsedJson.body);
    const batch = await updateUserFxBatch(session.user.id, id, input);
    return apiJson({ batch }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除個人唱錢紀錄");
    }

    const { id } = await context.params;
    const result = await deleteUserFxBatch(session.user.id, id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
