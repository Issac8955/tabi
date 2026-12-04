import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { account, session, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  closeTestDb,
  ensureTestDbMigrated,
  truncateAllTables,
} from "../helpers/db";

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

describe("Better Auth email/password flow (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  beforeEach(async () => {
    await truncateAllTables();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it("supports sign-up, duplicate rejection, sign-in, session lookup, wrong-password rejection, and sign-out", async () => {
    const email = "traveler@example.com";
    const password = "TabiTestPassword123!";
    const name = "測試旅人";

    // 1. Sign up
    const signUpRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email, password, name }),
      }),
    );

    expect(signUpRes.status).toBe(200);
    const signUpCookie = extractCookieHeader(signUpRes);
    expect(signUpCookie.length).toBeGreaterThan(0);

    const db = getDb();
    const [dbUser] = await db
      .select()
      .from(user)
      .where(eq(user.email, email));
    expect(dbUser).toBeDefined();
    expect(dbUser!.name).toBe(name);
    expect(dbUser!.id.length).toBeGreaterThanOrEqual(20);
    expect(/^\d+$/.test(dbUser!.id)).toBe(false);

    const [dbAccount] = await db
      .select()
      .from(account)
      .where(eq(account.userId, dbUser!.id));
    expect(dbAccount?.providerId).toBe("credential");

    // 2. Duplicate sign-up rejected
    const duplicateRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email, password, name }),
      }),
    );
    expect(duplicateRes.status).toBeGreaterThanOrEqual(400);
    expect(duplicateRes.status).toBeLessThan(500);

    // 3. Wrong password rejected
    const badLoginRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email, password: "WrongPassword999!" }),
      }),
    );
    expect(badLoginRes.status).toBe(401);

    // 4. Valid sign-in succeeds and returns a valid session cookie
    const signInRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email, password }),
      }),
    );
    expect(signInRes.status).toBe(200);

    const signInCookie = extractCookieHeader(signInRes);
    expect(signInCookie.length).toBeGreaterThan(0);

    const activeSession = await auth.api.getSession({
      headers: new Headers({ cookie: signInCookie }),
    });
    expect(activeSession?.user.email).toBe(email);
    expect(activeSession?.user.id).toBe(dbUser!.id);
    expect(activeSession?.session.userId).toBe(dbUser!.id);

    // 5. Sign-out revokes session
    const signOutRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: {
          cookie: signInCookie,
          origin: "http://localhost:3000",
        },
      }),
    );
    expect(signOutRes.status).toBe(200);

    const revokedSession = await auth.api.getSession({
      headers: new Headers({ cookie: signInCookie }),
    });
    expect(revokedSession).toBeNull();

    const remainingSessions = await db
      .select()
      .from(session)
      .where(eq(session.token, activeSession!.session.token));
    expect(remainingSessions).toHaveLength(0);
  });
});
