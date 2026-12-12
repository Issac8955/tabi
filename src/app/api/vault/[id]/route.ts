import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateVaultItemSchema } from "@/lib/validations/vault";
import { deleteVaultItem, updateVaultItem } from "@/services/vault";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新個人常備匣項目");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { id } = await context.params;
    const input = updateVaultItemSchema.parse(parsedJson.body);
    const item = await updateVaultItem(session.user.id, id, input);
    return apiJson({ item }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除個人常備匣項目");
    }

    const { id } = await context.params;
    const result = await deleteVaultItem(session.user.id, id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
