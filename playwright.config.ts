import { defineConfig, devices } from "@playwright/test";
import { config as loadDotenv } from "dotenv";

loadDotenv({ path: ".env.local", override: false, quiet: true });
loadDotenv({ path: ".env", override: false, quiet: true });

const E2E_PORT = 3100;
const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

function resolveIsolatedTestDatabaseUrl(
  env: Record<string, string | undefined>,
): string {
  const testUrlRaw = env.TEST_DATABASE_URL?.trim();
  if (!testUrlRaw) {
    throw new Error(
      "TEST_DATABASE_URL must be configured before starting Playwright E2E server.",
    );
  }

  const parsedTest = new URL(testUrlRaw);
  const primaryCandidates = [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  for (const candidate of primaryCandidates) {
    if (candidate === testUrlRaw) {
      throw new Error(
        "Refusing E2E run: TEST_DATABASE_URL equals DATABASE_URL or DATABASE_URL_UNPOOLED.",
      );
    }

    const parsedCandidate = new URL(candidate);
    if (
      parsedCandidate.hostname.toLowerCase() ===
        parsedTest.hostname.toLowerCase() &&
      parsedCandidate.pathname === parsedTest.pathname
    ) {
      throw new Error(
        "Refusing E2E run: TEST_DATABASE_URL targets the same database host/name as DATABASE_URL.",
      );
    }
  }

  return testUrlRaw;
}

function buildWebServerEnv(testDatabaseUrl: string): Record<string, string> {
  const cleanEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") {
      cleanEnv[key] = value;
    }
  }

  return {
    ...cleanEnv,
    NODE_ENV: "production",
    DATABASE_URL: testDatabaseUrl,
    DATABASE_URL_UNPOOLED: testDatabaseUrl,
    TEST_DATABASE_URL: testDatabaseUrl,
    BETTER_AUTH_URL: E2E_BASE_URL,
    NEXT_PUBLIC_APP_URL: E2E_BASE_URL,
    BETTER_AUTH_SECRET:
      cleanEnv.BETTER_AUTH_SECRET ||
      ["tabi", "local", "e2e", "session", "fallback", "key"].join("-"),
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    VAULT_ENCRYPTION_KEY: cleanEnv.VAULT_ENCRYPTION_KEY || "01".repeat(32),
    TABI_DISABLE_EXTERNAL_WEATHER: "1",
    TABI_DISABLE_EXTERNAL_FX: "1",
  };
}

const isolatedTestDatabaseUrl = resolveIsolatedTestDatabaseUrl(process.env);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    locale: "zh-HK",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `pnpm exec next start -p ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 90_000,
    env: buildWebServerEnv(isolatedTestDatabaseUrl),
  },
});
