import { z } from "zod";
import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTripSchema } from "@/lib/validations/trip";
import { deleteTrip, getTripWithDays, updateTrip } from "@/services/trips";

export const dynamic = "force-dynamic";

const deleteBodySchema = z.object({
  confirmTitle: z.string().trim().optional(),
});

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看旅程");
    }

    const { tripId } = await context.params;
    const result = await getTripWithDays(session.user.id, tripId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新旅程");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = updateTripSchema.parse(parsedJson.body);
    const result = await updateTrip(session.user.id, tripId, input);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除旅程");
    }

    const { tripId } = await context.params;
    let confirmTitle: string | undefined;

    const rawText = await request.text();
    if (rawText.trim().length > 0) {
      let parsedBody: unknown;
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        return apiError("VALIDATION_ERROR", "請求內容須為有效的 JSON 格式", 400);
      }
      const parsed = deleteBodySchema.parse(parsedBody);
      confirmTitle = parsed.confirmTitle;
    }

    const result = await deleteTrip(session.user.id, tripId, {
      ...(confirmTitle !== undefined ? { confirmTitle } : {}),
    });
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
