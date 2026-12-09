import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { AppError } from "./errors";

export interface RateLimitCheckParams {
  key: string;
  limit: number;
  windowMs: number;
  now?: Date;
  cleanupProbability?: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  windowResetAt: Date;
  retryAfterSeconds: number;
}

/**
 * Atomic PostgreSQL fixed-window rate limiter using a single `INSERT ... ON CONFLICT DO UPDATE`.
 * Never uses read-then-write. Includes probabilistic best-effort expired-row cleanup (~5%).
 */
export async function consumeRateLimit(
  params: RateLimitCheckParams,
): Promise<RateLimitCheckResult> {
  const db = getDb();
  const now = params.now ?? new Date();
  const safeWindowMs = Math.max(1000, params.windowMs);
  const safeLimit = Math.max(1, Math.floor(params.limit));
  const nowIso = now.toISOString();
  const nextResetIso = new Date(now.getTime() + safeWindowMs).toISOString();

  const result = await db.execute<{
    count: number | string;
    window_reset_at: Date | string;
  }>(sql`
    INSERT INTO rate_limit_entries ("key", "count", "window_reset_at")
    VALUES (${params.key}, 1, ${nextResetIso}::timestamptz)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN rate_limit_entries."window_reset_at" <= ${nowIso}::timestamptz THEN 1
        ELSE rate_limit_entries."count" + 1
      END,
      "window_reset_at" = CASE
        WHEN rate_limit_entries."window_reset_at" <= ${nowIso}::timestamptz THEN ${nextResetIso}::timestamptz
        ELSE rate_limit_entries."window_reset_at"
      END
    RETURNING "count", "window_reset_at"
  `);

  const row = result.rows[0];
  const count = row ? Number(row.count) : 1;
  const resetAt = row
    ? row.window_reset_at instanceof Date
      ? row.window_reset_at
      : new Date(row.window_reset_at)
    : new Date(now.getTime() + safeWindowMs);

  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((resetAt.getTime() - now.getTime()) / 1000),
  );
  const allowed = count <= safeLimit;

  const cleanupProb = params.cleanupProbability ?? 0.05;
  if (cleanupProb > 0 && Math.random() < cleanupProb) {
    try {
      await db.execute(sql`
        DELETE FROM rate_limit_entries
        WHERE "window_reset_at" <= ${nowIso}::timestamptz
      `);
    } catch {
      // Best-effort opportunistic cleanup; never fail the primary request.
    }
  }

  return {
    allowed,
    count,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - count),
    windowResetAt: resetAt,
    retryAfterSeconds,
  };
}

export async function enforceRateLimit(
  params: RateLimitCheckParams,
): Promise<RateLimitCheckResult> {
  const result = await consumeRateLimit(params);
  if (!result.allowed) {
    throw new AppError(
      "TOO_MANY_REQUESTS",
      "請求次數過於頻繁，請稍後再試",
      { retryAfterSeconds: result.retryAfterSeconds },
    );
  }
  return result;
}
