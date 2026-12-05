import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "dotenv";

config({ path: ".env.local", override: false, quiet: true });
config({ path: ".env", override: false, quiet: true });

function assertSafeE2eDatabaseUrl(env) {
  const testUrlRaw = env.TEST_DATABASE_URL?.trim();
  if (!testUrlRaw) {
    throw new Error(
      "[test:e2e] TEST_DATABASE_URL must be configured before running E2E tests.",
    );
  }

  const parsedTest = new URL(testUrlRaw);
  const prodCandidates = [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED]
    .map((value) => value?.trim())
    .filter((value) => Boolean(value));

  for (const candidate of prodCandidates) {
    if (candidate === testUrlRaw) {
      throw new Error(
        "[test:e2e] Refusing to run: TEST_DATABASE_URL equals DATABASE_URL or DATABASE_URL_UNPOOLED.",
      );
    }

    const parsedCandidate = new URL(candidate);
    if (
      parsedCandidate.hostname.toLowerCase() ===
        parsedTest.hostname.toLowerCase() &&
      parsedCandidate.pathname === parsedTest.pathname
    ) {
      throw new Error(
        "[test:e2e] Refusing to run: TEST_DATABASE_URL targets the same database host/name as DATABASE_URL.",
      );
    }
  }
}

assertSafeE2eDatabaseUrl(process.env);

const buildIdPath = path.resolve(process.cwd(), ".next", "BUILD_ID");
if (!fs.existsSync(buildIdPath)) {
  console.error(
    "[test:e2e] Missing production build (.next/BUILD_ID). Run `pnpm build` before `pnpm test:e2e`.",
  );
  process.exit(1);
}

const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const extraArgs = process.argv.slice(2);

const steps = [
  ["db:migrate:test"],
  ["exec", "playwright", "test", ...extraArgs],
];

for (const args of steps) {
  const result = spawnSync(pnpmCmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });

  if (result.error) {
    console.error(
      `[test:e2e] Failed to run ${pnpmCmd} ${args.join(" ")}:`,
      result.error.message,
    );
    process.exit(1);
  }

  if (typeof result.status === "number" && result.status !== 0) {
    process.exit(result.status);
  }
}
