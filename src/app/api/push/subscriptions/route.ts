import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import {
  deletePushSubscription,
  upsertPushSubscription,
} from "@/services/notifications";
import { enforceRateLimit } from "@/services/rate-limit";

export const dynamic = "force-dynamic";

const PUSH_SUB_RATE_LIMIT = 30;
const PUSH_SUB_WINDOW_MS = 60_000;

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再啟用系統推播");
    }

    await enforceRateLimit({
      key: `push-sub:${session.user.id}`,
      limit: PUSH_SUB_RATE_LIMIT,
      windowMs: PUSH_SUB_WINDOW_MS,
    });

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const result = await upsertPushSubscription(
      session.user.id,
      parsedJson.body,
    );
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再取消系統推播訂閱");
    }

    await enforceRateLimit({
      key: `push-unsub:${session.user.id}`,
      limit: PUSH_SUB_RATE_LIMIT,
      windowMs: PUSH_SUB_WINDOW_MS,
    });

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const result = await deletePushSubscription(
      session.user.id,
      parsedJson.body,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
