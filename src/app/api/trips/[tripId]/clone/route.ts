import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { cloneTripBlueprintSchema } from "@/lib/validations/trip";
import { cloneTripFromBlueprint } from "@/services/trips";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再複製旅程藍圖");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = cloneTripBlueprintSchema.parse(parsedJson.body);
    const result = await cloneTripFromBlueprint(session.user.id, tripId, input);
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
