import {
  apiError,
  apiErrorResponse,
  apiJson,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { markAllNotificationsRead } from "@/services/notifications";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新通知狀態");
    }

    const result = await markAllNotificationsRead(session.user.id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
