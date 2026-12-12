import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateSplitPresetSchema } from "@/lib/validations/split-preset";
import {
  deleteTripSplitPreset,
  updateTripSplitPreset,
} from "@/services/split-presets";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; presetId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再編輯分帳模板");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, presetId } = await context.params;
    const input = updateSplitPresetSchema.parse(parsedJson.body);
    const preset = await updateTripSplitPreset(
      session.user.id,
      tripId,
      presetId,
      input,
    );
    return apiJson({ preset }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除分帳模板");
    }

    const { tripId, presetId } = await context.params;
    const result = await deleteTripSplitPreset(
      session.user.id,
      tripId,
      presetId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
