import path from "node:path";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

config({ path: ".env.local", override: false, quiet: true });
config({ path: ".env", override: false, quiet: true });

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SSL_REQUIRED_MODES = new Set(["require", "verify-ca", "verify-full"]);

function resolveSslConfig(connectionString) {
  const parsed = new URL(connectionString);
  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

  if (sslMode === "disable") {
    return undefined;
  }

  if (sslMode && SSL_REQUIRED_MODES.has(sslMode)) {
    return { rejectUnauthorized: true };
  }

  if (!LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
    return { rejectUnauthorized: true };
  }

  return undefined;
}

const isTestTarget = process.argv.includes("--target=test");
const connectionString = isTestTarget
  ? process.env.TEST_DATABASE_URL?.trim()
  : (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL)?.trim();

if (!connectionString) {
  const missingVar = isTestTarget
    ? "TEST_DATABASE_URL"
    : "DATABASE_URL_UNPOOLED or DATABASE_URL";
  console.error(`[db:migrate] Missing ${missingVar}.`);
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString,
  ssl: resolveSslConfig(connectionString),
  max: 1,
});

try {
  const db = drizzle(pool);
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  await migrate(db, { migrationsFolder });
  console.log(
    `[db:migrate] Applied Drizzle migrations cleanly (${isTestTarget ? "test" : "primary"}).`,
  );
} finally {
  await pool.end();
}
