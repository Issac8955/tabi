import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { applyBackupTransitLegSchema } from "@/lib/validations/transit-legs";
import { applyBackupTransitLeg } from "@/services/transit-legs";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; legId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再執行改搭下一班");
    }

    let rawBody: unknown = {};
    const text = await request.text();
    if (text.trim().length > 0) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return apiError(
          "VALIDATION_ERROR",
          "請求內容須為有效的 JSON 格式",
          400,
        );
      }
    }

    const { tripId, legId } = await context.params;
    const input = applyBackupTransitLegSchema.parse(rawBody);
    const result = await applyBackupTransitLeg(
      session.user.id,
      tripId,
      legId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
