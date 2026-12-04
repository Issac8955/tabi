import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { resolveDatabaseUrl, resolveSslConfig } from "./config";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

interface DbGlobalCache {
  pool?: Pool;
  db?: Database;
  connectionString?: string;
}

const globalForDb = globalThis as typeof globalThis & {
  __tabiDbCache?: DbGlobalCache;
};

function getCache(): DbGlobalCache {
  if (!globalForDb.__tabiDbCache) {
    globalForDb.__tabiDbCache = {};
  }
  return globalForDb.__tabiDbCache;
}

export function getPool(): Pool {
  const connectionString = resolveDatabaseUrl();
  const cache = getCache();

  if (cache.pool && cache.connectionString === connectionString) {
    return cache.pool;
  }

  if (cache.pool && cache.connectionString !== connectionString) {
    void cache.pool.end().catch(() => undefined);
    cache.pool = undefined;
    cache.db = undefined;
  }

  const pool = new Pool({
    connectionString,
    ssl: resolveSslConfig(connectionString),
    max: 10,
  });

  cache.pool = pool;
  cache.connectionString = connectionString;
  return pool;
}

export function getDb(): Database {
  const connectionString = resolveDatabaseUrl();
  const cache = getCache();

  if (cache.db && cache.connectionString === connectionString) {
    return cache.db;
  }

  const pool = getPool();
  const instance = drizzle(pool, { schema });
  cache.db = instance;
  return instance;
}

export async function closeDb(): Promise<void> {
  const cache = getCache();
  if (cache.pool) {
    await cache.pool.end();
    cache.pool = undefined;
    cache.db = undefined;
    cache.connectionString = undefined;
  }
}

export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    if (typeof value === "function") {
      return value.bind(instance);
    }
    return value;
  },
});
