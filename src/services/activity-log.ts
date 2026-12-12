import { and, desc, eq, lt, or } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  tripActivityLogs,
  user,
  type ActivityEntityType,
} from "@/db/schema";
import { requireTripRole } from "./permissions";

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

export interface RecordTripActivityInput {
  tripId: string;
  actorUserId: string | null;
  actionType: string;
  entityType: ActivityEntityType;
  entitySummary: string;
  /**
   * Hard privacy guard: private tickets, personal packing/shopping items,
   * and `is_personal` expenses MUST pass `isPrivate: true` and are never logged.
   */
  isPrivate?: boolean;
}

export interface TripActivityLogItem {
  id: string;
  tripId: string;
  actorUserId: string | null;
  actorName: string | null;
  actionType: string;
  entityType: ActivityEntityType;
  entitySummary: string;
  createdAt: Date;
}

function sanitizeSummary(raw: string): string {
  const collapsed = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) {
    return "更新旅程內容";
  }
  return collapsed.slice(0, 200);
}

/**
 * Appends an activity log entry inside an existing transaction.
 * Strict allowlist guard: never records private or personal entities.
 */
export async function recordTripActivity(
  tx: DbExecutor,
  input: RecordTripActivityInput,
): Promise<void> {
  if (input.isPrivate) {
    return;
  }

  await tx.insert(tripActivityLogs).values({
    tripId: input.tripId,
    actorUserId: input.actorUserId,
    actionType: input.actionType,
    entityType: input.entityType,
    entitySummary: sanitizeSummary(input.entitySummary),
  });
}

export async function listTripActivityLogs(
  userId: string,
  tripId: string,
  options?: {
    limit?: number;
    beforeId?: string;
    beforeCreatedAt?: Date;
  },
): Promise<{ logs: TripActivityLogItem[] }> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const rawLimit = options?.limit ?? 50;
  const clampedLimit = Math.max(1, Math.min(100, Math.floor(rawLimit)));

  const cursorFilter =
    options?.beforeCreatedAt && options?.beforeId
      ? or(
          lt(tripActivityLogs.createdAt, options.beforeCreatedAt),
          and(
            eq(tripActivityLogs.createdAt, options.beforeCreatedAt),
            lt(tripActivityLogs.id, options.beforeId),
          ),
        )
      : undefined;

  const whereClause = cursorFilter
    ? and(eq(tripActivityLogs.tripId, tripId), cursorFilter)
    : eq(tripActivityLogs.tripId, tripId);

  const rows = await db
    .select({
      id: tripActivityLogs.id,
      tripId: tripActivityLogs.tripId,
      actorUserId: tripActivityLogs.actorUserId,
      actorName: user.name,
      actionType: tripActivityLogs.actionType,
      entityType: tripActivityLogs.entityType,
      entitySummary: tripActivityLogs.entitySummary,
      createdAt: tripActivityLogs.createdAt,
    })
    .from(tripActivityLogs)
    .leftJoin(user, eq(tripActivityLogs.actorUserId, user.id))
    .where(whereClause)
    .orderBy(desc(tripActivityLogs.createdAt), desc(tripActivityLogs.id))
    .limit(clampedLimit);

  return {
    logs: rows.map((row) => ({
      ...row,
      actorName: row.actorName ?? null,
    })),
  };
}
