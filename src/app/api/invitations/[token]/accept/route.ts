import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { acceptTripInvitation } from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再接受旅程邀請");
    }

    const { token } = await context.params;
    const result = await acceptTripInvitation(session.user.id, token);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
