import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { importPackingTemplateToTripSchema } from "@/lib/validations/packing-template";
import { importPackingTemplateToTrip } from "@/services/packing-templates";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再匯入打包範本");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = importPackingTemplateToTripSchema.parse(parsedJson.body);
    const result = await importPackingTemplateToTrip(
      session.user.id,
      tripId,
      input,
    );
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
