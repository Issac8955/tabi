import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import {
  getUserNotificationPreferences,
  updateUserNotificationPreferences,
} from "@/services/notifications";
import { getVapidConfig } from "@/services/push";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視通知偏好設定");
    }

    const { preferences } = await getUserNotificationPreferences(
      session.user.id,
    );
    const vapid = getVapidConfig();
    return apiJson(
      {
        preferences,
        pushConfigured: vapid.configured,
        vapidPublicKey: vapid.publicKey,
      },
      200,
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再儲存通知偏好設定");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { preferences } = await updateUserNotificationPreferences(
      session.user.id,
      parsedJson.body,
    );
    const vapid = getVapidConfig();
    return apiJson(
      {
        preferences,
        pushConfigured: vapid.configured,
        vapidPublicKey: vapid.publicKey,
      },
      200,
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
