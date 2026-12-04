const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SSL_REQUIRED_MODES = new Set(["require", "verify-ca", "verify-full"]);

function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

export function resolveSslConfig(
  connectionString: string,
): { rejectUnauthorized: true } | undefined {
  const parsed = new URL(connectionString);
  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

  if (sslMode === "disable") {
    return undefined;
  }

  if (sslMode && SSL_REQUIRED_MODES.has(sslMode)) {
    return { rejectUnauthorized: true };
  }

  if (!isLocalHost(parsed.hostname)) {
    return { rejectUnauthorized: true };
  }

  return undefined;
}

export function resolveDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const isTest = env.VITEST === "true" || env.NODE_ENV === "test";

  if (isTest) {
    const testUrl = env.TEST_DATABASE_URL?.trim();
    if (!testUrl) {
      throw new Error(
        "TEST_DATABASE_URL must be configured when running tests.",
      );
    }
    return testUrl;
  }

  const dbUrl = env.DATABASE_URL?.trim();
  if (!dbUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }
  return dbUrl;
}

export function assertSafeTestDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const testUrlRaw = env.TEST_DATABASE_URL?.trim();
  if (!testUrlRaw) {
    throw new Error(
      "TEST_DATABASE_URL must be set before running destructive test database helpers.",
    );
  }

  const parsedTest = new URL(testUrlRaw);
  if (!isLocalHost(parsedTest.hostname)) {
    const prodCandidates = [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value));

    for (const candidate of prodCandidates) {
      if (candidate === testUrlRaw) {
        throw new Error(
          "Refusing to run destructive test operation: TEST_DATABASE_URL matches DATABASE_URL.",
        );
      }

      const parsedCandidate = new URL(candidate);
      if (
        parsedCandidate.hostname === parsedTest.hostname &&
        parsedCandidate.pathname === parsedTest.pathname
      ) {
        throw new Error(
          "Refusing to run destructive test operation: TEST_DATABASE_URL targets the same remote database as DATABASE_URL.",
        );
      }
    }
  }

  return testUrlRaw;
}
