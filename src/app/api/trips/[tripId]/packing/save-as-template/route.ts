import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { saveTripPackingAsTemplateSchema } from "@/lib/validations/packing-template";
import { saveTripPackingAsTemplate } from "@/services/packing-templates";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再將打包清單另存為範本");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = saveTripPackingAsTemplateSchema.parse(parsedJson.body);
    const template = await saveTripPackingAsTemplate(
      session.user.id,
      tripId,
      input,
    );
    return apiJson({ template }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
