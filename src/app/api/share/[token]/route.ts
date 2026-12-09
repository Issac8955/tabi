import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { ShareViewMode } from "@/db/schema";
import { apiErrorResponse } from "@/lib/api-response";
import {
  extractCookieFromHeader,
  SHARE_UNLOCK_COOKIE_NAME,
} from "@/lib/share-auth";
import { getPublicSharedTripByToken } from "@/services/public-share";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const { token } = await context.params;
    const cookieFromHeader = extractCookieFromHeader(
      request.headers.get("cookie"),
      SHARE_UNLOCK_COOKIE_NAME,
    );
    const unlockCookieValue =
      cookieFromHeader ??
      (await cookies()).get(SHARE_UNLOCK_COOKIE_NAME)?.value ??
      null;

    const { searchParams } = new URL(request.url);
    const modeParam = searchParams.get("mode");
    const viewMode: ShareViewMode | undefined =
      modeParam === "standard" || modeParam === "companion"
        ? modeParam
        : undefined;

    const data = await getPublicSharedTripByToken(token, {
      unlockCookieValue,
      viewMode,
    });
    return NextResponse.json(
      { ok: true as const, data },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  } catch (error) {
    const response = apiErrorResponse(error);
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
}
