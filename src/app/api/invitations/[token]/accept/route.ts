import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { extractClientIp } from "@/lib/request-ip";
import { acceptTripInvitation } from "@/services/collaboration";
import { enforceRateLimit } from "@/services/rate-limit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const INVITE_ACCEPT_MAX_ATTEMPTS = 15;
const INVITE_ACCEPT_WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再接受旅程邀請");
    }

    const ip = extractClientIp(request);
    await enforceRateLimit({
      key: `invite-accept:${session.user.id}:${ip}`,
      limit: INVITE_ACCEPT_MAX_ATTEMPTS,
      windowMs: INVITE_ACCEPT_WINDOW_MS,
    });

    const { token } = await context.params;
    const result = await acceptTripInvitation(session.user.id, token);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
