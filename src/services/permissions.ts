import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tripMembers, type TripRole } from "@/db/schema";
import { AppError } from "./errors";

export async function requireTripRole(
  userId: string,
  tripId: string,
  allowedRoles: readonly TripRole[],
) {
  const db = getDb();
  const [membership] = await db
    .select()
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .limit(1);

  if (!membership) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  if (!allowedRoles.includes(membership.role)) {
    throw new AppError("FORBIDDEN", "沒有權限執行此操作");
  }

  return membership;
}
