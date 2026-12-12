import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createSplitPresetSchema } from "@/lib/validations/split-preset";
import {
  createTripSplitPreset,
  listTripSplitPresets,
} from "@/services/split-presets";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視常用分帳模板");
    }

    const { tripId } = await context.params;
    const presets = await listTripSplitPresets(session.user.id, tripId);
    return apiJson({ presets }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立分帳模板");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createSplitPresetSchema.parse(parsedJson.body);
    const preset = await createTripSplitPreset(session.user.id, tripId, input);
    return apiJson({ preset }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
