import {
  apiError,
  apiErrorResponse,
  apiJson,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { markNotificationRead } from "@/services/notifications";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新通知狀態");
    }

    const { id } = await context.params;
    const result = await markNotificationRead(session.user.id, id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
