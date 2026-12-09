import { NextResponse } from "next/server";
import { apiErrorResponse, readJsonBody } from "@/lib/api-response";
import { hashInviteToken } from "@/lib/invite-token";
import { extractClientIp, isSecureRequest } from "@/lib/request-ip";
import { SHARE_UNLOCK_COOKIE_NAME } from "@/lib/share-auth";
import { unlockPublicShareSchema } from "@/lib/validations/share";
import { verifyPublicSharePassword } from "@/services/public-share";
import { enforceRateLimit } from "@/services/rate-limit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const SHARE_UNLOCK_MAX_ATTEMPTS = 10;
const SHARE_UNLOCK_WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: Request, context: RouteContext) {
  try {
    const { token } = await context.params;
    const ip = extractClientIp(request);
    const tokenKey = hashInviteToken(token);

    await enforceRateLimit({
      key: `share-unlock:${tokenKey}:${ip}`,
      limit: SHARE_UNLOCK_MAX_ATTEMPTS,
      windowMs: SHARE_UNLOCK_WINDOW_MS,
    });

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      parsedJson.response.headers.set("Referrer-Policy", "no-referrer");
      parsedJson.response.headers.set("X-Robots-Tag", "noindex, nofollow");
      return parsedJson.response;
    }

    const input = unlockPublicShareSchema.parse(parsedJson.body);
    const { unlockCookieValue } = await verifyPublicSharePassword(
      token,
      input.password,
    );

    const response = NextResponse.json(
      { ok: true as const, data: { unlocked: true } },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );

    if (unlockCookieValue) {
      response.cookies.set({
        name: SHARE_UNLOCK_COOKIE_NAME,
        value: unlockCookieValue,
        httpOnly: true,
        sameSite: "lax",
        secure: isSecureRequest(request),
        path: `/share/${token}`,
        maxAge: 7 * 24 * 60 * 60,
      });
    }

    return response;
  } catch (error) {
    const response = apiErrorResponse(error);
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
}
