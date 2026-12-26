import {
  apiError,
  apiErrorResponse,
  apiJson,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { listUserNotifications } from "@/services/notifications";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視通知中心");
    }

    const { searchParams } = new URL(request.url);
    const query: Record<string, string> = {};
    const limit = searchParams.get("limit");
    const offset = searchParams.get("offset");
    const cursor = searchParams.get("cursor");
    const unreadOnly = searchParams.get("unreadOnly");

    if (limit !== null) query.limit = limit;
    if (offset !== null) query.offset = offset;
    if (cursor !== null) query.cursor = cursor;
    if (unreadOnly !== null) query.unreadOnly = unreadOnly;

    const result = await listUserNotifications(session.user.id, query);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
