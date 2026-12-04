import { describe, expect, it } from "vitest";
import { resolveAuthBaseURL, resolveTrustedOrigins } from "@/lib/auth-url";

describe("auth URL & trusted origins resolution", () => {
  it("uses https://VERCEL_URL on Vercel preview even when BETTER_AUTH_URL is set to production", () => {
    const env = {
      VERCEL_ENV: "preview",
      VERCEL_URL: "tabi-git-feat-pr-2-db-auth-team.vercel.app",
      VERCEL_BRANCH_URL: "tabi-git-feat-pr-2-db-auth.vercel.app",
      BETTER_AUTH_URL: "https://tabi.vercel.app",
      NEXT_PUBLIC_APP_URL: "https://tabi.vercel.app",
    };

    expect(resolveAuthBaseURL(env)).toBe(
      "https://tabi-git-feat-pr-2-db-auth-team.vercel.app",
    );

    const trustedOrigins = resolveTrustedOrigins(env);
    expect(trustedOrigins).toContain(
      "https://tabi-git-feat-pr-2-db-auth-team.vercel.app",
    );
    expect(trustedOrigins).toContain(
      "https://tabi-git-feat-pr-2-db-auth.vercel.app",
    );
  });

  it("uses BETTER_AUTH_URL on Vercel production", () => {
    const env = {
      VERCEL_ENV: "production",
      VERCEL_URL: "tabi-deployment-hash.vercel.app",
      BETTER_AUTH_URL: "https://tabi.vercel.app",
    };

    expect(resolveAuthBaseURL(env)).toBe("https://tabi.vercel.app");
    expect(resolveTrustedOrigins(env)).toContain("https://tabi.vercel.app");
  });

  it("falls back to http://localhost:3000 in local development", () => {
    expect(resolveAuthBaseURL({})).toBe("http://localhost:3000");
    expect(resolveTrustedOrigins({})).toEqual(["http://localhost:3000"]);
  });
});
