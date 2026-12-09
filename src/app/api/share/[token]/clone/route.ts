import { cookies } from "next/headers";
import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import {
  extractCookieFromHeader,
  SHARE_UNLOCK_COOKIE_NAME,
} from "@/lib/share-auth";
import { cloneSharedTripSchema } from "@/lib/validations/share";
import { clonePublicSharedTrip } from "@/services/public-share";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再複製行程範本");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { token } = await context.params;
    const cookieFromHeader = extractCookieFromHeader(
      request.headers.get("cookie"),
      SHARE_UNLOCK_COOKIE_NAME,
    );
    const unlockCookieValue =
      cookieFromHeader ??
      (await cookies()).get(SHARE_UNLOCK_COOKIE_NAME)?.value ??
      null;

    const input = cloneSharedTripSchema.parse(parsedJson.body);
    const result = await clonePublicSharedTrip(session.user.id, token, input, {
      unlockCookieValue,
    });
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
