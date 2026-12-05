import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

export function buildLoginRedirectUrl(
  requestUrl: string,
  pathname: string,
  search: string,
): URL {
  const safeNext = resolveSafeNextPath(`${pathname}${search}`, "/trips");
  const loginUrl = new URL("/", requestUrl);
  loginUrl.searchParams.set("next", safeNext);
  return loginUrl;
}

export function middleware(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    return NextResponse.redirect(
      buildLoginRedirectUrl(
        request.url,
        request.nextUrl.pathname,
        request.nextUrl.search,
      ),
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/trips", "/trips/:path*"],
};
