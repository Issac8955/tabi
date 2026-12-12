import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tripMembers, trips, type TripRole } from "@/db/schema";
import { AppError } from "./errors";

export const TRIP_ARCHIVED_REASON = "TRIP_ARCHIVED" as const;

export interface RequireTripRoleOptions {
  /**
   * Defaults to `false`. Read-only queries and explicit owner exemptions
   * (such as unarchiving or deleting a trip) pass `true`.
   */
  allowArchived?: boolean;
}

export async function requireTripRole(
  userId: string,
  tripId: string,
  allowedRoles: readonly TripRole[],
  options?: RequireTripRoleOptions,
) {
  const db = getDb();
  const [row] = await db
    .select({
      membership: tripMembers,
      archivedAt: trips.archivedAt,
    })
    .from(tripMembers)
    .innerJoin(trips, eq(tripMembers.tripId, trips.id))
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  if (!allowedRoles.includes(row.membership.role)) {
    throw new AppError("FORBIDDEN", "沒有權限執行此操作");
  }

  if (row.archivedAt !== null && options?.allowArchived !== true) {
    throw new AppError(
      "FORBIDDEN",
      "此旅程已歸檔鎖定為唯讀回憶冊，無法進行修改；請先由擁有者解除歸檔。",
      { details: { reason: TRIP_ARCHIVED_REASON } },
    );
  }

  return row.membership;
}

export const assertTripAccess = requireTripRole;
