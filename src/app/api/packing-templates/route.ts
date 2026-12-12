import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createPackingTemplateSchema } from "@/lib/validations/packing-template";
import {
  createPackingTemplate,
  listUserPackingTemplates,
} from "@/services/packing-templates";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視打包範本庫");
    }

    const templates = await listUserPackingTemplates(session.user.id);
    return apiJson({ templates }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立打包範本");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const input = createPackingTemplateSchema.parse(parsedJson.body);
    const template = await createPackingTemplate(session.user.id, input);
    return apiJson({ template }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
