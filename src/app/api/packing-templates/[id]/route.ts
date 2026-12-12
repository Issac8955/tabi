import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updatePackingTemplateSchema } from "@/lib/validations/packing-template";
import {
  deletePackingTemplate,
  getUserPackingTemplate,
  updatePackingTemplate,
} from "@/services/packing-templates";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視打包範本");
    }

    const { id } = await context.params;
    const template = await getUserPackingTemplate(session.user.id, id);
    return apiJson({ template }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新打包範本");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { id } = await context.params;
    const input = updatePackingTemplateSchema.parse(parsedJson.body);
    const template = await updatePackingTemplate(session.user.id, id, input);
    return apiJson({ template }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除打包範本");
    }

    const { id } = await context.params;
    const result = await deletePackingTemplate(session.user.id, id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
