import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { buildLoginRedirectUrl, middleware } from "@/middleware";

describe("auth middleware and ?next= redirect preservation", () => {
  it("redirects unauthenticated /trips to /?next=%2Ftrips", () => {
    const request = new NextRequest("https://tabi.example.com/trips");
    const response = middleware(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://tabi.example.com/?next=%2Ftrips",
    );
  });

  it("preserves deep link pathname and query string when redirecting unauthenticated user", () => {
    const request = new NextRequest(
      "https://tabi.example.com/trips/abc123/tickets?tab=shared&highlight=pnr",
    );
    const response = middleware(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://tabi.example.com/?next=%2Ftrips%2Fabc123%2Ftickets%3Ftab%3Dshared%26highlight%3Dpnr",
    );
  });

  it("allows requests with standard or __Secure- Better Auth session cookie", () => {
    const standardReq = new NextRequest("https://tabi.example.com/trips/abc", {
      headers: { cookie: "better-auth.session_token=opaque-token" },
    });
    const secureReq = new NextRequest(
      "https://tabi.example.com/trips/abc/today",
      {
        headers: { cookie: "__Secure-better-auth.session_token=opaque-token" },
      },
    );

    const standardRes = middleware(standardReq);
    const secureRes = middleware(secureReq);

    expect(standardRes.headers.get("location")).toBeNull();
    expect(standardRes.headers.get("x-middleware-next")).toBe("1");
    expect(secureRes.headers.get("location")).toBeNull();
    expect(secureRes.headers.get("x-middleware-next")).toBe("1");
  });

  it("blocks open-redirect vectors in buildLoginRedirectUrl", () => {
    const vectors = [
      ["//evil.com", "?steal=1"],
      ["https://evil.com/phish", ""],
      ["/\\evil.com", ""],
      ["/trips/ok\nLocation:https://evil.com", ""],
    ] as const;

    for (const [pathname, search] of vectors) {
      const redirected = buildLoginRedirectUrl(
        "https://tabi.example.com/trips",
        pathname,
        search,
      );
      expect(redirected.origin).toBe("https://tabi.example.com");
      expect(redirected.pathname).toBe("/");
      expect(redirected.searchParams.get("next")).toBe("/trips");
    }
  });
});
